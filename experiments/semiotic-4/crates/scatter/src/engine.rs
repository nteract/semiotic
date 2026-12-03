//! Revisioned, bounded scatterplot records. Retention owns identity order,
//! capacity, selection and revisions; the engine owns normalized row values.

use crate::{domains::Domains, project_rows, Error, Plot, Row, Scene, SemanticRow};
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
    domains: Domains,
    last_patch: Option<PatchShape>,
}

#[derive(Debug, Clone, Copy)]
pub struct PatchShape {
    pub base_revision: u32,
    pub drop_rows: usize,
    pub drop_marks: usize,
    pub appended: usize,
    pub geometry_changed: bool,
}

impl Engine {
    pub fn new(capacity: u32, plot: Plot) -> Result<Self, Rejection> {
        let retention = Retention::new(capacity).map_err(|_| Rejection::InvalidCapacity)?;
        plot.validate()?;
        Ok(Self {
            retention,
            rows: BTreeMap::new(),
            plot,
            domains: Domains::default(),
            last_patch: None,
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

    pub fn contains(&self, id: u32) -> bool {
        self.rows.contains_key(&id)
    }

    pub fn ids(&self) -> &[u32] {
        self.retention.ids()
    }

    pub fn snapshot(&self) -> Scene {
        self.suffix_scene(self.ids().len())
    }

    pub fn suffix_scene(&self, count: usize) -> Scene {
        let ids = self.ids();
        let rows = ids[ids.len().saturating_sub(count)..]
            .iter()
            .map(|id| self.rows[id].clone())
            .collect();
        let (x, y) = self.domains.bounds();
        project_rows(rows, self.plot, self.revision(), x, y)
    }

    pub fn drawn(&self) -> usize {
        self.domains.drawn
    }

    pub fn patch_since(&self, revision: u32) -> Option<PatchShape> {
        self.last_patch.filter(|p| p.base_revision == revision)
    }

    fn insert(&mut self, row: SemanticRow) {
        self.domains.insert(&row);
        if let Some(old) = self.rows.insert(row.id, row) {
            self.domains.remove(&old);
        }
    }

    fn remove(&mut self, id: u32) {
        let row = self.rows.remove(&id).expect("retained row");
        self.domains.remove(&row);
    }

    fn patch_shape(&self, drop_rows: usize, appended: usize) -> PatchShape {
        let drop_marks = if drop_rows == self.ids().len() {
            self.drawn()
        } else {
            self.ids()[..drop_rows]
                .iter()
                .filter(|id| {
                    let row = &self.rows[id];
                    row.x.is_some() && row.y.is_some()
                })
                .count()
        };
        PatchShape {
            base_revision: self.revision(),
            drop_rows,
            drop_marks,
            appended,
            geometry_changed: false,
        }
    }

    /// IDs are unique. The new first ID identifies the only possible
    /// nonempty old suffix. Reuse it only when every normalized payload agrees.
    fn replacement_patch(&self, incoming: &[SemanticRow]) -> Option<PatchShape> {
        if incoming.is_empty() || self.ids().is_empty() {
            return Some(self.patch_shape(self.ids().len(), incoming.len()));
        }
        let start = self.ids().iter().position(|id| *id == incoming[0].id)?;
        let suffix = &self.ids()[start..];
        let prefix = incoming.get(..suffix.len())?;
        if suffix
            .iter()
            .zip(prefix)
            .all(|(id, row)| *id == row.id && &self.rows[id] == row)
        {
            Some(self.patch_shape(start, incoming.len() - suffix.len()))
        } else {
            None
        }
    }

    /// Every accepted operation consumes one revision, including an empty batch
    /// or a same-value edit. All fallible validation precedes payload mutation.
    pub fn apply(&mut self, expected: u32, command: Command) -> Result<u32, Rejection> {
        if self.revision() != expected {
            return Err(Rejection::StaleRevision);
        }
        let before = self.domains.bounds();
        let appended = match &command {
            Command::Append(_) => Some(1),
            Command::AppendBatch(rows) => Some(rows.len().min(self.capacity() as usize)),
            Command::Select(_) => Some(0),
            _ => None,
        };
        let mut patch = appended.map(|appended| {
            let drop_rows = self
                .ids()
                .len()
                .saturating_sub(self.capacity() as usize - appended);
            self.patch_shape(drop_rows, appended)
        });
        let revision = self.commit(expected, command, &mut patch)?;
        self.last_patch = patch.map(|mut p| {
            p.geometry_changed = before != self.domains.bounds();
            p
        });
        Ok(revision)
    }

    fn commit(
        &mut self,
        expected: u32,
        command: Command,
        patch: &mut Option<PatchShape>,
    ) -> Result<u32, Rejection> {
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
                    self.remove(id);
                }
                self.insert(row);
                Ok(revision)
            }
            Command::AppendBatch(mut rows) if rows.len() == 1 => {
                self.commit(expected, Command::Append(rows.pop().unwrap()), patch)
            }
            Command::AppendBatch(rows) if rows.is_empty() => {
                Ok(self.retention.acknowledge(expected)?)
            }
            Command::AppendBatch(rows) => self.apply_rows(expected, rows, true, patch),
            Command::Replace(rows) => self.apply_rows(expected, rows, false, patch),
            Command::Update(row) => {
                if !self.rows.contains_key(&row.id) {
                    return Err(Rejection::MissingId(row.id));
                }
                let row = row.normalize()?;
                let revision = self.retention.acknowledge(expected)?;
                self.insert(row);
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
                self.remove(id);
                Ok(revision)
            }
            Command::Clear => {
                let revision = self.retention.replace_order(expected, Vec::new())?;
                self.rows.clear();
                self.domains = Domains::default();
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
                self.domains = Domains::default();
                if let Some(row) = selected.and_then(|id| self.rows.get(&id)) {
                    self.domains.insert(row);
                }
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
                    self.remove(id);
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
        patch: &mut Option<PatchShape>,
    ) -> Result<u32, Rejection> {
        let capacity = self.capacity() as usize;
        let old_count = if append {
            capacity.saturating_sub(input.len()).min(self.ids().len())
        } else {
            0
        };
        let boundary = self.ids().len() - old_count;
        let mut ids = self.ids()[boundary..].to_vec();
        let mut incoming = Vec::with_capacity(input.len().min(capacity));
        let skip = input.len().saturating_sub(capacity);
        let mut seen = BTreeSet::new();
        for (index, row) in input.into_iter().enumerate() {
            if (append && self.rows.contains_key(&row.id)) || !seen.insert(row.id) {
                return Err(Rejection::DuplicateId(row.id));
            }
            let row = row.normalize()?;
            if index >= skip {
                ids.push(row.id);
                incoming.push(row);
            }
        }
        if !append {
            *patch = self.replacement_patch(&incoming);
        }
        let evicted = patch.map(|p| self.ids()[..p.drop_rows].to_vec());
        let skip = patch.map_or(0, |p| incoming.len() - p.appended);
        let revision = self.retention.replace_order(expected, ids)?;
        if let Some(evicted) = evicted {
            for id in evicted {
                self.remove(id);
            }
        } else {
            self.rows.clear();
            self.domains = Domains::default();
        }
        for row in incoming.into_iter().skip(skip) {
            self.insert(row);
        }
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

    #[test]
    fn retained_domains_and_splices_match_a_fresh_projection_across_mixed_edits() {
        use crate::{prepare_scatter, Coordinate::*};
        let mut state: u32 = 4139;
        let mut next = || {
            state = state.wrapping_mul(1664525).wrapping_add(1013904223);
            state
        };
        let values = [
            Missing,
            Number(-0.0),
            Number(0.0),
            Number(0.5),
            Number(1.0),
            Number(f64::MAX),
            Number(-f64::MAX),
            Number(f64::from_bits(1)),
        ];
        let mut capacity = 19;
        let mut engine = Engine::new(capacity, PLOT).unwrap();
        let mut model: Vec<Row> = Vec::new();
        let mut id = 0;
        let mut plot = PLOT;
        let mut selected = None;
        for revision in 0..1200 {
            let before = prepare_scatter(&model, plot, revision).unwrap();
            let choice = next() % 11;
            let mut fresh_row = |x: u32, y: u32| {
                id += 1;
                Row {
                    id,
                    x: values[x as usize % values.len()],
                    y: values[y as usize % values.len()],
                }
            };
            let cmd = match choice {
                0 if !model.is_empty() => {
                    let pos = next() as usize % model.len();
                    model[pos].x = values[next() as usize % values.len()];
                    Command::Update(model[pos])
                }
                1 if !model.is_empty() => {
                    let pos = next() as usize % model.len();
                    Command::Remove(model.remove(pos).id)
                }
                2 => {
                    capacity = next() % 47 + 1;
                    Command::SetCapacity(capacity)
                }
                3 => {
                    plot.width = (next() % 200 + 1) as f64;
                    Command::ResizeViewport(plot)
                }
                4 => {
                    selected = model.last().map(|r| r.id);
                    Command::Select(selected)
                }
                5 => {
                    model.retain(|r| selected == Some(r.id));
                    Command::RetainSelected
                }
                6 => {
                    model.reverse();
                    Command::Replace(model.clone())
                }
                7 => {
                    let drop = next() as usize % (model.len() + 1);
                    model.drain(..drop);
                    model.push(fresh_row(next(), next()));
                    Command::Replace(model.clone())
                }
                8 => {
                    // Validate capacity-truncated inputs, plus batches longer
                    // than the entire old window.
                    let rows: Vec<_> = (0..next() % 64)
                        .map(|_| fresh_row(next(), next()))
                        .collect();
                    model.extend_from_slice(&rows);
                    Command::AppendBatch(rows)
                }
                _ => {
                    let row = fresh_row(next(), next());
                    model.push(row);
                    Command::Append(row)
                }
            };
            model.drain(..model.len().saturating_sub(capacity as usize));
            let res = engine.apply(revision, cmd);
            assert_eq!(res, Ok(revision + 1));
            selected = selected.filter(|id| model.iter().any(|r| r.id == *id));
            assert_eq!(engine.selected(), selected);
            let expected = prepare_scatter(&model, plot, revision + 1).unwrap();
            assert_eq!(expected, engine.snapshot(), "revision {revision}");
            if let Some(p) = engine.patch_since(revision) {
                let suffix = engine.suffix_scene(p.appended);
                assert_eq!(
                    p.geometry_changed,
                    before.x_domain != expected.x_domain || before.y_domain != expected.y_domain
                );
                let kept_rows = &before.rows[p.drop_rows..];
                let reconstructed: Vec<_> = kept_rows.iter().chain(&suffix.rows).cloned().collect();
                assert_eq!(reconstructed, expected.rows);
                let reconstructed: Vec<_> = before
                    .omissions
                    .iter()
                    .skip(p.drop_rows - p.drop_marks)
                    .chain(&suffix.omissions)
                    .cloned()
                    .collect();
                assert_eq!(reconstructed, expected.omissions);
                let (mut marks, changed) =
                    (before.marks[p.drop_marks..].to_vec(), p.geometry_changed);
                if changed {
                    marks = crate::project_rows(
                        kept_rows.to_vec(),
                        plot,
                        revision + 1,
                        expected.x_domain,
                        expected.y_domain,
                    )
                    .marks;
                }
                marks.extend(suffix.marks);
                assert_eq!(marks, expected.marks);
                assert_eq!(
                    engine.apply(revision, Command::Clear),
                    Err(Rejection::StaleRevision)
                );
                assert!(engine.patch_since(revision).is_some());
            }
        }
    }
}
