//! Host-independent observations of the rows and geometry actually prepared for paint.
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;

pub const DEFAULT_PAGE: usize = 100;
pub const MAX_PAGE: usize = 512;

#[derive(Clone, Copy, Serialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Copy, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Shape {
    Point {
        x: f64,
        y: f64,
        radius: f64,
    },
    Rect {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
    },
}
impl Shape {
    fn center(self) -> [f64; 2] {
        match self {
            Self::Point { x, y, .. } => [x, y],
            Self::Rect {
                x,
                y,
                width,
                height,
            } => [x + width / 2., y + height / 2.],
        }
    }
}

/// The adapter visits the retained table in source order. Geometry comes from
/// the mark stream. Missing fields come from the renderer’s omission stream.
pub struct Observation<I> {
    pub id: I,
    pub cells: [Value; 2],
    pub shape: Option<Shape>,
    pub missing: Vec<&'static str>,
}
pub struct Descriptor<'a> {
    pub component: &'static str,
    pub frame_type: &'static str,
    pub title: &'a str,
    pub labels: [&'a str; 2],
    pub dimensions: [f64; 2],
    pub plot: Rect,
    pub revision: Option<u32>,
    pub line_paths: usize,
    pub domains: [Option<[f64; 2]>; 2],
}

#[derive(Default, Clone, Copy, Serialize)]
pub struct Neighbors {
    pub previous: Option<usize>,
    pub next: Option<usize>,
    pub left: Option<usize>,
    pub right: Option<usize>,
    pub up: Option<usize>,
    pub down: Option<usize>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneRow<I> {
    /// Source-specific context for the retained observation, such as an aggregate window.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Value>,
    pub row_index: usize,
    pub id: I,
    pub cells: [Value; 2],
    pub shape: Option<Shape>,
    pub missing: Vec<&'static str>,
    pub navigation: Option<Neighbors>,
}
#[derive(Default, Serialize)]
pub struct Statistics {
    pub count: usize,
    pub min: Option<f64>,
    pub max: Option<f64>,
}
impl Statistics {
    fn add(&mut self, value: &Value) {
        if let Some(v) = value.as_f64() {
            self.min = Some(self.min.map_or(v, |old| old.min(v)));
            self.max = Some(self.max.map_or(v, |old| old.max(v)));
            self.count += 1;
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TablePage<I> {
    pub columns: [String; 2],
    pub offset: usize,
    pub next_offset: Option<usize>,
    pub total_rows: usize,
    pub rows: Vec<SceneRow<I>>,
    pub statistics: [Statistics; 2],
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Evidence {
    pub component: &'static str,
    pub frame_type: &'static str,
    pub status: &'static str,
    pub empty: bool,
    pub mark_count: usize,
    pub mark_count_by_type: BTreeMap<&'static str, usize>,
    pub source_row_count: usize,
    pub drawn_row_count: usize,
    pub omitted_row_count: usize,
    pub width: f64,
    pub height: f64,
    pub annotation_count: usize,
    pub aria_label: String,
    pub warnings: Vec<&'static str>,
    pub plot: Rect,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x_domain: Option<[f64; 2]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y_domain: Option<[f64; 2]>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SemanticScene<I> {
    pub version: u32,
    pub source_revision: Option<u32>,
    pub first_mark_row: Option<usize>,
    pub last_mark_row: Option<usize>,
    pub table: TablePage<I>,
    pub evidence: Evidence,
}

/// Sort a mark permutation along a plot axis. Ties follow source order.
pub fn axis_order<K: Ord>(marks: &mut [(K, [f64; 2])], axis: usize) {
    marks.sort_unstable_by(|(i, p), (j, q)| {
        p[axis]
            .partial_cmp(&q[axis])
            .unwrap_or_else(|| p[axis].total_cmp(&q[axis]))
            .then_with(|| i.cmp(j))
    });
}

/// Row indices are absolute within this revision. Only the requested rows
/// and their outgoing edges cross the wire. Equal coordinates retain source
/// order. Sorting by each axis avoids an all-pairs spatial search.
pub fn inspect<I>(
    desc: Descriptor<'_>,
    observations: impl IntoIterator<Item = Observation<I>>,
    offset: usize,
    limit: usize,
) -> Result<SemanticScene<I>, &'static str> {
    if limit == 0 || limit > MAX_PAGE {
        return Err("invalidPageSize");
    }
    let mut rows = Vec::new();
    let mut centers = Vec::new();
    let mut total_rows = 0;
    let mut stats = [Statistics::default(), Statistics::default()];
    let mut types = BTreeMap::new();
    for (index, row) in observations.into_iter().enumerate() {
        total_rows += 1;
        if let Some(mark) = row.shape {
            centers.push((index, mark.center()));
            let kind = match mark {
                Shape::Point { .. } => "point",
                Shape::Rect { .. } => "rect",
            };
            *types.entry(kind).or_default() += 1;
        }
        if index >= offset && rows.len() < limit {
            for (s, cell) in stats.iter_mut().zip(&row.cells) {
                s.add(cell);
            }
            rows.push(SceneRow {
                id: row.id,
                row_index: index,
                details: None,
                cells: row.cells,
                missing: row.missing,
                shape: row.shape,
                navigation: row.shape.map(|_| Neighbors::default()),
            });
        }
    }
    let first = centers.first().map(|c| c.0);
    let last = centers.last().map(|c| c.0);
    for axis in [None, Some(0), Some(1)] {
        if let Some(a) = axis {
            axis_order(&mut centers, a);
        }
        for (k, &(i, _)) in centers.iter().enumerate() {
            if let Some(link) = i
                .checked_sub(offset)
                .and_then(|p| rows.get_mut(p))
                .and_then(|r| r.navigation.as_mut())
            {
                let previous = k.checked_sub(1).map(|p| centers[p].0);
                let next = centers.get(k + 1).map(|p| p.0);
                match axis {
                    None => (link.previous, link.next) = (previous, next),
                    Some(0) => (link.left, link.right) = (previous, next),
                    _ => (link.up, link.down) = (previous, next),
                }
            }
        }
    }
    if desc.line_paths > 0 {
        types.insert("line", desc.line_paths);
    }
    let count = types.values().sum();
    let evidence = Evidence {
        component: desc.component,
        frame_type: desc.frame_type,
        status: if count == 0 { "empty" } else { "ok" },
        empty: count == 0,
        mark_count: count,
        mark_count_by_type: types,
        source_row_count: total_rows,
        drawn_row_count: centers.len(),
        omitted_row_count: total_rows - centers.len(),
        width: desc.dimensions[0],
        height: desc.dimensions[1],
        plot: desc.plot,
        aria_label: desc.title.into(),
        annotation_count: 0,
        x_domain: desc.domains[0],
        y_domain: desc.domains[1],
        warnings: if count == 0 {
            vec!["EMPTY_SCENE"]
        } else {
            vec![]
        },
    };
    let end = offset.saturating_add(rows.len());
    Ok(SemanticScene {
        version: 1,
        source_revision: desc.revision,
        first_mark_row: first,
        last_mark_row: last,
        table: TablePage {
            columns: desc.labels.map(String::from),
            offset: offset.min(total_rows),
            next_offset: (end < total_rows).then_some(end),
            total_rows,
            rows,
            statistics: stats,
        },
        evidence,
    })
}
