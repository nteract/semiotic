//! Partition normalized observations in source order, for full scenes and streaming suffixes.
use crate::projection::{Plot, Scene, SemanticRow};

fn missing(x: bool, y: bool) -> Vec<&'static str> {
    let mut fields = Vec::with_capacity(if x && y { 2 } else { 1 });
    if x {
        fields.push("x");
    }
    if y {
        fields.push("y");
    }
    fields
}

pub(super) fn project_rows<N: Copy>(
    rows: Vec<SemanticRow<N>>,
    plot: Plot<N>,
    source_revision: u32,
    x_domain: Option<[N; 2]>,
    y_domain: Option<[N; 2]>,
    position: impl Fn(N, N) -> (N, N),
) -> Scene<N> {
    let mut marks = Vec::new();
    let mut omissions = Vec::new();
    for row in rows.iter() {
        match (row.x, row.y) {
            (Some(x), Some(y)) => {
                let (px, py) = position(x, y);
                marks.push((row.id, px, py));
            }
            (None, None) => omissions.push((row.id, missing(true, true))),
            (None, Some(_)) => omissions.push((row.id, missing(true, false))),
            (Some(_), None) => omissions.push((row.id, missing(false, true))),
        }
    }
    Scene {
        source_revision,
        plot,
        x_domain,
        y_domain,
        marks,
        omissions,
        rows,
    }
}
