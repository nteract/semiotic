//! Both axis domains are established by the same first drawable observation.
use crate::projection::SemanticRow;

pub(crate) fn scan<N: Copy>(
    rows: &[SemanticRow<N>],
    extend: impl Fn([N; 2], N) -> [N; 2],
) -> Option<([N; 2], [N; 2])> {
    let mut bounds = None;
    for row in rows {
        if let (Some(x), Some(y)) = (row.x, row.y) {
            bounds = Some(match bounds {
                None => ([x, x], [y, y]),
                Some((xs, ys)) => (extend(xs, x), extend(ys, y)),
            });
        }
    }
    bounds
}
