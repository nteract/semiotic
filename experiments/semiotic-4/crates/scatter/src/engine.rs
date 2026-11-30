//! Revisioned, bounded scatterplot records. Retention owns identity order,
//! capacity, selection and revisions; the engine owns normalized row values.

use crate::{prepare_normalized, Error, Plot, Row, Scene, SemanticRow};
use semiotic_retention::{
    Command as IdentityCommand, EditRejection, Rejection as IdentityRejection, Retention,
};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug)]
pub enum Command {
    Append(Row),
    AppendBatch(Vec<Row>),
    Replace(Vec<Row>),
    Update(Row),
    Remove(u32),
    Clear,
    RetainSelected,
    SetCapacity(u32),
    Select(Option<u32>),
    ResizeViewport(Plot),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rejection {
    InvalidCapacity,
    StaleRevision,
    DuplicateId(u32),
    MissingId(u32),
    InvalidCoordinate { id: u32, field: &'static str },
    InvalidPlot,
    RevisionOverflow,
}

impl From<Error> for Rejection {
    fn from(error: Error) -> Self {
        match error {
            Error::InvalidPlot => Self::InvalidPlot,
            Error::DuplicateId(id) => Self::DuplicateId(id),
            Error::InvalidCoordinate { id, field } => Self::InvalidCoordinate { id, field },
        }
    }
}

impl From<EditRejection> for Rejection {
    fn from(error: EditRejection) -> Self {
        match error {
            EditRejection::StaleRevision => Self::StaleRevision,
            EditRejection::DuplicateId(id) => Self::DuplicateId(id),
            EditRejection::RevisionOverflow => Self::RevisionOverflow,
        }
    }
}

#[derive(Debug)]
pub struct Engine {
    retention: Retention,
    rows: BTreeMap<u32, SemanticRow>,
    plot: Plot,
}

impl Engine {
    pub fn new(capacity: u32, plot: Plot) -> Result<Self, Rejection> {
        let retention = Retention::new(capacity).map_err(|_| Rejection::InvalidCapacity)?;
        plot.validate()?;
        Ok(Self {
            retention,
            rows: BTreeMap::new(),
            plot,
        })
    }

    pub fn revision(&self) -> u32 {
        self.retention.revision()
    }

    pub fn capacity(&self) -> u32 {
        self.retention.capacity()
    }

    pub fn selected(&self) -> Option<u32> {
        self.retention.selected()
    }

    pub fn ids(&self) -> &[u32] {
        self.retention.ids()
    }

    pub fn snapshot(&self) -> Scene {
        let rows = self.ids().iter().map(|id| self.rows[id].clone()).collect();
        prepare_normalized(rows, self.plot, self.revision())
    }

    /// Every accepted operation consumes one revision, including an empty batch
    /// or a same-value edit. All fallible validation precedes payload mutation.
    pub fn apply(&mut self, expected: u32, command: Command) -> Result<u32, Rejection> {
        if self.revision() != expected {
            return Err(Rejection::StaleRevision);
        }
        match command {
            Command::Append(row) => {
                if self.rows.contains_key(&row.id) {
                    return Err(Rejection::DuplicateId(row.id));
                }
                let row = row.normalize()?;
                let evicted = if self.ids().len() == self.capacity() as usize {
                    self.ids().first().copied()
                } else {
                    None
                };
                let revision = self.identity_step(expected, IdentityCommand::Append(row.id))?;
                if let Some(id) = evicted {
                    self.rows.remove(&id);
                }
                self.rows.insert(row.id, row);
                Ok(revision)
            }
            Command::AppendBatch(rows) => self.apply_rows(expected, rows, true),
            Command::Replace(rows) => self.apply_rows(expected, rows, false),
            Command::Update(row) => {
                if !self.rows.contains_key(&row.id) {
                    return Err(Rejection::MissingId(row.id));
                }
                let row = row.normalize()?;
                let revision = self.retention.acknowledge(expected)?;
                self.rows.insert(row.id, row);
                Ok(revision)
            }
            Command::Remove(id) => {
                if !self.rows.contains_key(&id) {
                    return Err(Rejection::MissingId(id));
                }
                let ids = self
                    .ids()
                    .iter()
                    .copied()
                    .filter(|other| *other != id)
                    .collect();
                let revision = self.retention.replace_order(expected, ids)?;
                self.rows.remove(&id);
                Ok(revision)
            }
            Command::Clear => {
                let revision = self.retention.replace_order(expected, Vec::new())?;
                self.rows.clear();
                Ok(revision)
            }
            Command::RetainSelected => {
                let revision =
                    self.retention
                        .retain_selected(expected)
                        .map_err(|error| match error {
                            IdentityRejection::StaleRevision => Rejection::StaleRevision,
                            IdentityRejection::RevisionOverflow => Rejection::RevisionOverflow,
                            _ => unreachable!("retain_selected only checks revisions"),
                        })?;
                let selected = self.retention.selected();
                self.rows.retain(|id, _| Some(*id) == selected);
                Ok(revision)
            }
            Command::SetCapacity(capacity) => {
                if capacity == 0 {
                    return Err(Rejection::InvalidCapacity);
                }
                let excess = self.ids().len().saturating_sub(capacity as usize);
                let evicted = self.ids()[..excess].to_vec();
                let revision = self.identity_step(expected, IdentityCommand::Resize(capacity))?;
                for id in evicted {
                    self.rows.remove(&id);
                }
                Ok(revision)
            }
            Command::Select(id) => self.identity_step(expected, IdentityCommand::Select(id)),
            Command::ResizeViewport(plot) => {
                plot.validate()?;
                let revision = self.retention.acknowledge(expected)?;
                self.plot = plot;
                Ok(revision)
            }
        }
    }

    fn apply_rows(
        &mut self,
        expected: u32,
        input: Vec<Row>,
        append: bool,
    ) -> Result<u32, Rejection> {
        let capacity = self.capacity() as usize;
        let old_count = if append {
            capacity.saturating_sub(input.len()).min(self.ids().len())
        } else {
            0
        };
        let old_suffix = &self.ids()[self.ids().len() - old_count..];
        let mut ids = old_suffix.to_vec();
        let mut next_rows: BTreeMap<_, _> = old_suffix
            .iter()
            .map(|id| (*id, self.rows[id].clone()))
            .collect();

        let skip = input.len().saturating_sub(capacity);
        let mut seen = BTreeSet::new();
        for (index, row) in input.into_iter().enumerate() {
            if (append && self.rows.contains_key(&row.id)) || !seen.insert(row.id) {
                return Err(Rejection::DuplicateId(row.id));
            }
            let row = row.normalize()?;
            if index >= skip {
                ids.push(row.id);
                next_rows.insert(row.id, row);
            }
        }
        let revision = self.retention.replace_order(expected, ids)?;
        self.rows = next_rows;
        Ok(revision)
    }

    fn identity_step(&mut self, expected: u32, command: IdentityCommand) -> Result<u32, Rejection> {
        self.retention
            .step(expected, command)
            .map_err(|error| match (error, command) {
                (IdentityRejection::StaleRevision, _) => Rejection::StaleRevision,
                (IdentityRejection::InvalidCapacity, _) => Rejection::InvalidCapacity,
                (IdentityRejection::RevisionOverflow, _) => Rejection::RevisionOverflow,
                (IdentityRejection::DuplicateId, IdentityCommand::Append(id)) => {
                    Rejection::DuplicateId(id)
                }
                (IdentityRejection::MissingId, IdentityCommand::Select(Some(id))) => {
                    Rejection::MissingId(id)
                }
                _ => unreachable!("retention rejection inconsistent with command"),
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Coordinate;

    const PLOT: Plot = Plot {
        width: 20.0,
        height: 10.0,
    };

    fn row(id: u32) -> Row {
        Row {
            id,
            x: Coordinate::Number(id as f64),
            y: Coordinate::Number(id as f64),
        }
    }

    #[test]
    fn bulk_rejection_rolls_back_the_rows_window_selection_and_revision() {
        let mut e = Engine::new(2, PLOT).unwrap();
        e.apply(0, Command::AppendBatch(vec![row(1), row(2)]))
            .unwrap();
        e.apply(1, Command::Select(Some(1))).unwrap();
        let before = e.snapshot();
        let bad = Row {
            id: 5,
            x: Coordinate::Number(f64::NAN),
            y: Coordinate::Invalid,
        };
        for (expected, cmd, error) in [
            (1, Command::Replace(vec![bad]), Rejection::StaleRevision),
            (
                2,
                Command::AppendBatch(vec![row(3), row(4), row(1)]),
                Rejection::DuplicateId(1),
            ),
            (
                2,
                Command::Replace(vec![row(3), row(3), row(4)]),
                Rejection::DuplicateId(3),
            ),
            (
                2,
                Command::Replace(vec![bad, row(6), row(7)]),
                Rejection::InvalidCoordinate { id: 5, field: "x" },
            ),
            (
                2,
                Command::AppendBatch(vec![row(3), bad]),
                Rejection::InvalidCoordinate { id: 5, field: "x" },
            ),
            (2, Command::Update(bad), Rejection::MissingId(5)),
            (2, Command::Remove(5), Rejection::MissingId(5)),
            (
                2,
                Command::ResizeViewport(Plot {
                    width: -1.0,
                    ..PLOT
                }),
                Rejection::InvalidPlot,
            ),
            (2, Command::SetCapacity(0), Rejection::InvalidCapacity),
        ] {
            assert_eq!(e.apply(expected, cmd), Err(error));
            assert_eq!(e.ids(), &[1, 2]);
            assert_eq!(e.selected(), Some(1));
            assert_eq!(e.capacity(), 2);
            assert_eq!(e.revision(), 2);
            assert_eq!(e.snapshot(), before);
        }
    }

    #[test]
    fn replacement_update_and_viewport_share_a_coherent_scene_revision() {
        let mut e = Engine::new(2, PLOT).unwrap();
        e.apply(0, Command::Append(row(9))).unwrap();
        e.apply(1, Command::Select(Some(9))).unwrap();
        assert_eq!(
            e.apply(2, Command::Replace(vec![row(6), row(9), row(8)])),
            Ok(3)
        );
        assert_eq!(e.ids(), &[9, 8]);
        assert_eq!(e.selected(), Some(9));
        let earlier = e.snapshot();
        assert_eq!(earlier.marks, vec![(9, 20.0, 0.0), (8, 0.0, 10.0)]);
        let larger = Plot {
            width: 60.0,
            height: 30.0,
        };
        e.apply(3, Command::ResizeViewport(larger)).unwrap();
        assert_eq!(e.snapshot().marks, vec![(9, 60.0, 0.0), (8, 0.0, 30.0)]);
        e.apply(
            4,
            Command::Update(Row {
                x: Coordinate::Missing,
                ..row(9)
            }),
        )
        .unwrap();
        let now = e.snapshot();
        assert_eq!(
            (now.source_revision, now.plot, now.marks.as_slice()),
            (5, larger, [(8, 30.0, 15.0)].as_slice())
        );
        assert_eq!(now.omissions, vec![(9, vec!["x"])]);
        assert_eq!(
            now.rows[0],
            SemanticRow {
                id: 9,
                x: None,
                y: Some(9.0)
            }
        );
        assert_eq!(e.selected(), Some(9));
        assert_eq!(earlier.rows[0].x, Some(9.0));
        assert_eq!(earlier.source_revision, 3);
        e.apply(5, Command::Replace(vec![row(9), row(3), row(4)]))
            .unwrap();
        assert_eq!(e.ids(), &[3, 4]);
        assert_eq!(e.selected(), None);
        assert_eq!(e.rows.len(), e.ids().len());
    }

    #[test]
    fn evicted_payloads_leave_and_empty_operations_each_commit_once() {
        let mut e = Engine::new(u32::MAX, PLOT).unwrap();
        e.apply(0, Command::AppendBatch(vec![row(1), row(2), row(3)]))
            .unwrap();
        e.apply(1, Command::Select(Some(2))).unwrap();
        e.apply(2, Command::SetCapacity(2)).unwrap();
        assert_eq!(e.selected(), Some(2));
        assert_eq!(e.rows.len(), 2);
        e.apply(3, Command::Append(row(4))).unwrap();
        assert_eq!(e.selected(), None);
        assert_eq!(e.rows.len(), 2);
        e.apply(4, Command::AppendBatch(vec![row(5), row(6), row(2)]))
            .unwrap();
        assert_eq!(e.ids(), &[6, 2]);
        e.apply(5, Command::Select(Some(6))).unwrap();
        e.apply(6, Command::Remove(6)).unwrap();
        assert_eq!(e.ids(), &[2]);
        assert_eq!(e.selected(), None);
        for (index, cmd) in [
            Command::AppendBatch(vec![]),
            Command::SetCapacity(2),
            Command::ResizeViewport(PLOT),
            Command::Update(row(2)),
            Command::Clear,
            Command::Clear,
            Command::Replace(vec![]),
            Command::Select(None),
        ]
        .into_iter()
        .enumerate()
        {
            let revision = 7 + index as u32;
            assert_eq!(e.apply(revision, cmd), Ok(revision + 1));
            assert_eq!(e.snapshot().source_revision, revision + 1);
            assert_eq!(e.rows.len(), e.ids().len());
        }
        assert!(e.snapshot().rows.is_empty());
    }
}
