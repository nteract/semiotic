#![forbid(unsafe_code)]

/// Admitted commands on normalized record identities. Resize changes retention capacity.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Command {
    Append(u32),
    Resize(u32),
    Select(Option<u32>),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rejection {
    InvalidCapacity,
    StaleRevision,
    DuplicateId,
    MissingId,
    RevisionOverflow,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Retention {
    capacity: u32,
    revision: u32,
    ids: Vec<u32>,
    selected: Option<u32>,
}

impl Retention {
    pub fn new(capacity: u32) -> Result<Self, Rejection> {
        if capacity == 0 {
            return Err(Rejection::InvalidCapacity);
        }
        Ok(Self {
            capacity,
            revision: 0,
            ids: Vec::new(),
            selected: None,
        })
    }

    pub fn capacity(&self) -> u32 {
        self.capacity
    }

    pub fn revision(&self) -> u32 {
        self.revision
    }

    pub fn ids(&self) -> &[u32] {
        &self.ids
    }

    pub fn selected(&self) -> Option<u32> {
        self.selected
    }

    /// Keep only the selected record. Without a selection the window becomes empty.
    pub fn retain_selected(&mut self, expected: u32) -> Result<u32, Rejection> {
        if expected != self.revision {
            return Err(Rejection::StaleRevision);
        }
        let next = self
            .revision
            .checked_add(1)
            .ok_or(Rejection::RevisionOverflow)?;
        self.ids.resize(0, 0);
        if let Some(id) = self.selected {
            self.ids.push(id);
        }
        self.revision = next;
        Ok(next)
    }

    /// Returns the committed revision. All rejection checks precede mutation.
    pub fn step(&mut self, expected_revision: u32, command: Command) -> Result<u32, Rejection> {
        if expected_revision != self.revision {
            return Err(Rejection::StaleRevision);
        }
        match command {
            Command::Resize(0) => return Err(Rejection::InvalidCapacity),
            Command::Append(id) if self.ids.contains(&id) => return Err(Rejection::DuplicateId),
            Command::Select(Some(id)) if !self.ids.contains(&id) => {
                return Err(Rejection::MissingId)
            }
            _ => {}
        }
        let next = self
            .revision
            .checked_add(1)
            .ok_or(Rejection::RevisionOverflow)?;
        match command {
            Command::Append(id) => {
                if self.ids.len() == self.capacity as usize {
                    self.evict_oldest(1);
                }
                self.ids.push(id);
            }
            Command::Resize(capacity) => {
                let excess = self.ids.len().saturating_sub(capacity as usize);
                self.evict_oldest(excess);
                self.capacity = capacity;
            }
            Command::Select(id) => self.selected = id,
        }
        self.revision = next;
        Ok(next)
    }

    fn evict_oldest(&mut self, count: usize) {
        if count == 0 {
            return;
        }
        if let Some(id) = self.selected {
            if self.ids[..count].contains(&id) {
                self.selected = None;
            }
        }
        // Aeneas models indexing and Vec::resize. Move survivors in place so the
        // extracted code includes the eviction operation and reuses the allocation.
        let retained = self.ids.len() - count;
        let mut dest = 0;
        while dest < retained {
            self.ids[dest] = self.ids[dest + count];
            dest += 1;
        }
        self.ids.resize(retained, 0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initialization_rejects_zero() {
        assert_eq!(Retention::new(0), Err(Rejection::InvalidCapacity));
    }

    #[test]
    fn reaching_max_revision_preserves_rejection_priority_and_state() {
        let mut state = Retention::new(2).unwrap();
        state.revision = u32::MAX - 1;
        assert_eq!(state.step(u32::MAX - 1, Command::Append(1)), Ok(u32::MAX));
        for (expected, command, error) in [
            (0, Command::Resize(0), Rejection::StaleRevision),
            (u32::MAX, Command::Resize(0), Rejection::InvalidCapacity),
            (u32::MAX, Command::Append(1), Rejection::DuplicateId),
            (u32::MAX, Command::Select(Some(2)), Rejection::MissingId),
            (u32::MAX, Command::Append(2), Rejection::RevisionOverflow),
            (u32::MAX, Command::Resize(1), Rejection::RevisionOverflow),
            (
                u32::MAX,
                Command::Select(Some(1)),
                Rejection::RevisionOverflow,
            ),
        ] {
            assert_eq!(state.step(expected, command), Err(error));
            assert_eq!(state.revision(), u32::MAX);
            assert_eq!(state.ids(), &[1]);
            assert_eq!(state.selected(), None);
            assert_eq!(state.capacity(), 2);
        }
    }
}

/// Rejections for installing an entire ordered identity window in one commit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EditRejection {
    StaleRevision,
    DuplicateId(u32),
    RevisionOverflow,
}

impl Retention {
    /// Commit an owner change (for example, new coordinates) with the same identities.
    pub fn acknowledge(&mut self, expected: u32) -> Result<u32, EditRejection> {
        if expected != self.revision {
            return Err(EditRejection::StaleRevision);
        }
        self.revision = self
            .revision
            .checked_add(1)
            .ok_or(EditRejection::RevisionOverflow)?;
        Ok(self.revision)
    }

    /// Commit one replacement, retaining the newest IDs and reconciling selection.
    /// Duplicate IDs invalidate the whole input, including its evicted prefix.
    pub fn replace_order(&mut self, expected: u32, ids: Vec<u32>) -> Result<u32, EditRejection> {
        if expected != self.revision {
            return Err(EditRejection::StaleRevision);
        }
        let mut seen = std::collections::BTreeSet::new();
        for &id in &ids {
            if !seen.insert(id) {
                return Err(EditRejection::DuplicateId(id));
            }
        }
        self.commit_order(expected, ids)
    }

    /// Install a validated order. Recompute membership of the old selection
    /// against the new suffix after eviction, including when it was removed.
    fn commit_order(&mut self, expected: u32, ids: Vec<u32>) -> Result<u32, EditRejection> {
        let revision = self.acknowledge(expected)?;
        let excess = ids.len().saturating_sub(self.capacity as usize);
        let selected = self.selected;
        self.selected = None;
        self.ids = ids;
        self.evict_oldest(excess);
        if let Some(id) = selected {
            if self.ids.contains(&id) {
                self.selected = Some(id);
            }
        }
        Ok(revision)
    }
}

#[cfg(test)]
mod edit_tests {
    use super::*;

    #[test]
    fn replacement_rejection_priority_preserves_the_exhausted_window() {
        let mut s = Retention::new(1).unwrap();
        s.step(0, Command::Append(8)).unwrap();
        s.step(1, Command::Select(Some(8))).unwrap();
        s.revision = u32::MAX;
        assert_eq!(
            s.replace_order(2, vec![1, 1]),
            Err(EditRejection::StaleRevision)
        );
        assert_eq!(
            s.replace_order(u32::MAX, vec![1, 1, 2]),
            Err(EditRejection::DuplicateId(1))
        );
        assert_eq!(
            s.replace_order(u32::MAX, vec![1, 2]),
            Err(EditRejection::RevisionOverflow)
        );
        assert_eq!(
            s.acknowledge(u32::MAX),
            Err(EditRejection::RevisionOverflow)
        );
        assert_eq!(
            (s.revision(), s.ids(), s.selected()),
            (u32::MAX, [8].as_slice(), Some(8))
        );
    }
}
