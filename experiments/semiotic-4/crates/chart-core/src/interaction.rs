//! Interaction in plot-local CSS pixels. IDs and paint order are independent.
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug)]
pub enum HitShape {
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
    Segment {
        x1: f64,
        y1: f64,
        x2: f64,
        y2: f64,
        width: f64,
    },
}

#[derive(Clone, Copy, Debug)]
struct Bounds {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}
impl Bounds {
    fn contains(self, x: f64, y: f64) -> bool {
        self.left <= x && x <= self.right && self.top <= y && y <= self.bottom
    }
    fn union(self, other: Self) -> Self {
        Self {
            left: self.left.min(other.left),
            top: self.top.min(other.top),
            right: self.right.max(other.right),
            bottom: self.bottom.max(other.bottom),
        }
    }
}
impl HitShape {
    fn bounds(self) -> Option<Bounds> {
        let (left, top, right, bottom) = match self {
            Self::Point { x, y, radius } if radius > 0.0 => {
                (x - radius, y - radius, x + radius, y + radius)
            }
            Self::Rect {
                x,
                y,
                width,
                height,
            } if width > 0.0 && height > 0.0 => (x, y, x + width, y + height),
            Self::Segment {
                x1,
                y1,
                x2,
                y2,
                width,
            } if width > 0.0 && (x2 - x1).hypot(y2 - y1).is_finite() => {
                let r = width / 2.0;
                (
                    x1.min(x2) - r,
                    y1.min(y2) - r,
                    x1.max(x2) + r,
                    y1.max(y2) + r,
                )
            }
            _ => return None,
        };
        [left, top, right, bottom]
            .iter()
            .all(|v| v.is_finite())
            .then_some(Bounds {
                left,
                top,
                right,
                bottom,
            })
    }
    fn contains(self, x: f64, y: f64) -> bool {
        match self {
            Self::Point {
                x: cx,
                y: cy,
                radius,
            } => (x - cx).hypot(y - cy) <= radius,
            Self::Rect { .. } => self.bounds().is_some_and(|b| b.contains(x, y)),
            Self::Segment {
                x1,
                y1,
                x2,
                y2,
                width,
            } => {
                let (dx, dy) = (x2 - x1, y2 - y1);
                let length = dx.hypot(dy);
                if length == 0.0 {
                    return (x - x1).hypot(y - y1) <= width / 2.0;
                }
                let (ux, uy) = (dx / length, dy / length);
                let along = ((x - x1) * ux + (y - y1) * uy).clamp(0.0, length);
                (x - x1 - along * ux).hypot(y - y1 - along * uy) <= width / 2.0
            }
        }
    }
}
#[derive(Debug)]
struct Item {
    bounds: Bounds,
    shape: HitShape,
    id: u32,
    order: usize,
}
#[derive(Debug)]
enum Children {
    Leaf(std::ops::Range<usize>),
    Split(usize, usize),
}
#[derive(Debug)]
struct Node {
    bounds: Bounds,
    topmost: usize,
    children: Children,
}

/// A packed, balanced bounding-volume hierarchy. An exact shape check resolves
/// the broad phase; coincident and nested marks respect original painter order.
#[derive(Debug, Default)]
pub struct SpatialIndex {
    items: Vec<Item>,
    nodes: Vec<Node>,
}
impl SpatialIndex {
    pub fn new(marks: impl IntoIterator<Item = (u32, HitShape)>) -> Self {
        let mut items: Vec<_> = marks
            .into_iter()
            .enumerate()
            .filter_map(|(order, (id, shape))| {
                Some(Item {
                    bounds: shape.bounds()?,
                    shape,
                    id,
                    order,
                })
            })
            .collect();
        let mut nodes = Vec::new();
        if !items.is_empty() {
            Self::partition(&mut items, 0, &mut nodes);
        }
        Self { items, nodes }
    }

    fn partition(items: &mut [Item], start: usize, nodes: &mut Vec<Node>) -> usize {
        let bounds = items.iter().fold(items[0].bounds, |b, m| b.union(m.bounds));
        let topmost = items.iter().map(|m| m.order).max().unwrap();
        let idx = nodes.len();
        nodes.push(Node {
            bounds,
            topmost,
            children: Children::Leaf(start..start + items.len()),
        });
        if items.len() > 8 {
            let horizontal = bounds.right - bounds.left >= bounds.bottom - bounds.top;
            let midpoint = |b: Bounds| {
                if horizontal {
                    b.left / 2.0 + b.right / 2.0
                } else {
                    b.top / 2.0 + b.bottom / 2.0
                }
            };
            let mid = items.len() / 2;
            items.select_nth_unstable_by(mid, |a, b| {
                midpoint(a.bounds).total_cmp(&midpoint(b.bounds))
            });
            let (a, b) = items.split_at_mut(mid);
            let a = Self::partition(a, start, nodes);
            let b = Self::partition(b, start + mid, nodes);
            nodes[idx].children = if nodes[a].topmost > nodes[b].topmost {
                Children::Split(a, b)
            } else {
                Children::Split(b, a)
            };
        }
        idx
    }

    pub fn hit(&self, x: f64, y: f64) -> Option<u32> {
        fn visit(
            index: &SpatialIndex,
            node: usize,
            x: f64,
            y: f64,
            best: &mut Option<(usize, u32)>,
        ) {
            let n = &index.nodes[node];
            if best.is_some_and(|(order, _)| order >= n.topmost) || !n.bounds.contains(x, y) {
                return;
            }
            match &n.children {
                Children::Leaf(range) => {
                    for item in &index.items[range.clone()] {
                        if best.is_none_or(|(order, _)| order < item.order)
                            && item.bounds.contains(x, y)
                            && item.shape.contains(x, y)
                        {
                            *best = Some((item.order, item.id));
                        }
                    }
                }
                Children::Split(a, b) => {
                    visit(index, *a, x, y, best);
                    visit(index, *b, x, y, best);
                }
            }
        }
        let mut best = None;
        if !self.nodes.is_empty() {
            visit(self, 0, x, y, &mut best);
        }
        best.map(|(_, id)| id)
    }
}

/// Validated once per bin geometry. Reversed drags are normalized. The extent
/// snaps outward and clamps at the two visible end boundaries.
pub struct BinBoundaries(Vec<f64>);
impl BinBoundaries {
    pub fn new(edges: Vec<f64>) -> Option<Self> {
        (edges.len() >= 2
            && edges.iter().all(|v| v.is_finite())
            && edges.windows(2).all(|p| p[0] < p[1]))
        .then_some(Self(edges))
    }
    pub fn snap(&self, a: f64, b: f64) -> Option<[f64; 2]> {
        if !a.is_finite() || !b.is_finite() {
            return None;
        }
        let low = self.0.partition_point(|v| *v <= a.min(b)).saturating_sub(1);
        let high = self
            .0
            .partition_point(|v| *v < a.max(b))
            .min(self.0.len() - 1);
        Some([self.0[low], self.0[high]])
    }
}

/// Occupied geometry for a persistent network node or treemap leaf.
/// A point has width and height zero. Chart frames must use the same units.
#[derive(Clone, Copy, Debug)]
pub struct Footprint {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
impl Footprint {
    fn center(self) -> Option<(f64, f64)> {
        let x = self.x + self.width / 2.0;
        let y = self.y + self.height / 2.0;
        (x.is_finite() && y.is_finite() && self.width >= 0.0 && self.height >= 0.0)
            .then_some((x, y))
    }
}
#[cfg_attr(
    feature = "wire",
    derive(serde::Serialize),
    serde(rename_all = "camelCase")
)]
#[derive(Default, Debug, PartialEq)]
pub struct Stability {
    pub matched: usize,
    pub entered: usize,
    pub exited: usize,
    pub total_displacement: f64,
    pub max_displacement: f64,
    pub total_area_change: f64,
}
/// Match stable source keys; report churn separately so entries/exits never
/// masquerade as stationary marks. Invalid or unrepresentable metrics reject.
pub fn stability<K: Ord>(
    before: &BTreeMap<K, Footprint>,
    after: &BTreeMap<K, Footprint>,
) -> Option<Stability> {
    let mut s = Stability::default();
    for b in after.values() {
        b.center()?;
    }
    for (key, a) in before {
        let (ax, ay) = a.center()?;
        let Some(b) = after.get(key) else {
            continue;
        };
        let (bx, by) = b.center()?;
        let d = (bx - ax).hypot(by - ay);
        s.total_displacement += d;
        s.max_displacement = s.max_displacement.max(d);
        s.total_area_change += (a.width * a.height - b.width * b.height).abs();
        s.matched += 1;
    }
    s.entered = after.len() - s.matched;
    s.exited = before.len() - s.matched;
    (s.total_displacement.is_finite() && s.total_area_change.is_finite()).then_some(s)
}

/// Finite JSON source identities retain their type through a comparison.
#[cfg(feature = "wire")]
pub fn query_json(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    use serde::Deserialize;
    #[derive(Deserialize, PartialEq, Eq, PartialOrd, Ord)]
    #[serde(untagged)]
    enum Id {
        Numeric(u32),
        Text(String),
    }
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Mark {
        id: Id,
        x: f64,
        y: f64,
        #[serde(default)]
        width: f64,
        #[serde(default)]
        height: f64,
    }
    #[derive(Deserialize)]
    #[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
    enum Request {
        SnapBins {
            edges: Vec<f64>,
            start: f64,
            end: f64,
        },
        Stability {
            before: Vec<Mark>,
            after: Vec<Mark>,
        },
    }
    fn marks(input: Vec<Mark>) -> Result<BTreeMap<Id, Footprint>, &'static str> {
        let mut output = BTreeMap::new();
        for m in input {
            if output
                .insert(
                    m.id,
                    Footprint {
                        x: m.x,
                        y: m.y,
                        width: m.width,
                        height: m.height,
                    },
                )
                .is_some()
            {
                return Err("duplicateInteractionId");
            }
        }
        Ok(output)
    }
    let result = match serde_json::from_slice(input).map_err(|_| "invalidInteraction")? {
        Request::SnapBins { edges, start, end } => serde_json::to_vec(
            &BinBoundaries::new(edges)
                .and_then(|b| b.snap(start, end))
                .ok_or("invalidBinBoundaries")?,
        ),
        Request::Stability { before, after } => serde_json::to_vec(
            &stability(&marks(before)?, &marks(after)?).ok_or("invalidInteractionGeometry")?,
        ),
    };
    result.map_err(|_| "invalidInteraction")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn index_matches_exact_reverse_paint_scan() {
        let mut shapes = vec![];
        for i in 0..70 {
            shapes.push((
                100 - i,
                HitShape::Point {
                    x: (i % 10) as f64 * 3.0,
                    y: (i / 10) as f64 * 3.0,
                    radius: 2.5,
                },
            ));
        }
        shapes.push((
            101,
            HitShape::Rect {
                x: 5.,
                y: 2.,
                width: 5.,
                height: 6.,
            },
        ));
        shapes.push((
            102,
            HitShape::Segment {
                x1: 1.,
                y1: 7.,
                x2: 25.,
                y2: 3.,
                width: 1.5,
            },
        ));
        shapes.push((
            103,
            HitShape::Point {
                x: 0.0,
                y: f64::NAN,
                radius: 3.,
            },
        ));
        let index = SpatialIndex::new(shapes.iter().copied());
        for x in -2..32 {
            for y in -2..24 {
                let (x, y) = (f64::from(x), f64::from(y));
                assert_eq!(
                    index.hit(x, y),
                    shapes
                        .iter()
                        .rev()
                        .find(|(_, s)| s.contains(x, y))
                        .map(|v| v.0)
                );
            }
        }
    }

    #[test]
    fn circular_and_round_capped_hits_exclude_bounding_box_corners() {
        let index = SpatialIndex::new([
            (
                3,
                HitShape::Point {
                    x: 0.,
                    y: 0.,
                    radius: 5.,
                },
            ),
            (
                2,
                HitShape::Segment {
                    x1: 2.,
                    y1: 8.,
                    x2: 6.,
                    y2: 8.,
                    width: 2.,
                },
            ),
            (
                1,
                HitShape::Rect {
                    x: 1.,
                    y: 7.,
                    width: 0.,
                    height: 1.,
                },
            ),
        ]);
        assert_eq!(index.hit(3., 4.), Some(3));
        assert_eq!(index.hit(4., 4.), None);
        assert_eq!(index.hit(1., 7.), None);
        assert_eq!(index.hit(1., 8.), Some(2));
        assert_eq!(index.hit(6., 9.), Some(2));
        assert_eq!(index.hit(f64::NAN, 4.), None);
    }

    #[test]
    fn snap_reversed_irregular_and_outside_ranges() {
        let edges = BinBoundaries::new(vec![-2., 1., 7., 12.]).unwrap();
        assert_eq!(edges.snap(8., 0.), Some([-2., 12.]));
        assert_eq!(edges.snap(-9., -5.), Some([-2., -2.]));
        assert_eq!(edges.snap(1., 7.), Some([1., 7.]));
        assert!(BinBoundaries::new(vec![0., 0.]).is_none());
        assert!(edges.snap(f64::INFINITY, 1.).is_none());
    }

    #[test]
    fn stability_matches_source_identity_including_churn_and_resizing() {
        let a = Footprint {
            x: 0.,
            y: 0.,
            width: 4.,
            height: 2.,
        };
        let b = Footprint {
            x: 5.,
            y: 4.,
            width: 0.,
            height: 0.,
        };
        let s = stability(
            &BTreeMap::from([("a", a), ("gone", a)]),
            &BTreeMap::from([("new", a), ("a", b)]),
        )
        .unwrap();
        assert_eq!(
            s,
            Stability {
                matched: 1,
                entered: 1,
                exited: 1,
                total_displacement: 3f64.hypot(3.),
                max_displacement: 3f64.hypot(3.),
                total_area_change: 8.
            }
        );
    }
}
