use super::geometry::{positions, Geometry, Point, Shape};
use super::{Goal, Graph, Kind, Metrics};
use std::collections::BTreeMap;
pub(super) type Rules = BTreeMap<Goal, (u8, &'static str)>;

pub(super) fn rules(k: Kind) -> Rules {
    use Goal::*;
    let mut rules = Rules::new();
    rules.insert(
        KeepOrder,
        (
            10,
            if k == Kind::Force {
                "Sum of distances in pixels from each node to its settled position in the drawing seeded by input order."
            } else if k.hierarchy() {
                "Pairs of siblings reversed from their input order."
            } else {
                "Pairs of nodes reversed from their input order."
            },
        ),
    );
    rules.insert(KeepGroupsTogether,(25,if k==Kind::Matrix{"Row gaps between nodes with the same named group, summed across pairs."}else{"Sum of center distances in pixels between pairs with the same named group, rounded to the nearest pixel."}));
    match k {
        Kind::Arc | Kind::Chord | Kind::Radial => {
            rules.insert(AvoidCrossings,(80,"Pairs of connections with four distinct endpoints that alternate in the node order. Bundled chord connections count once."));
        }
        Kind::Force | Kind::Orbit => {
            rules.insert(AvoidCrossings,(60,"Pairs of straight connections with four distinct endpoints that cross at their interiors."));
        }
        _ => {}
    }
    match k {
        Kind::Matrix => {
            rules.insert(ShortenLinks,(60,"Link value times the number of cells from the diagonal, summed over source records."));
        }
        Kind::Force | Kind::Arc | Kind::Radial | Kind::Chord | Kind::Tree | Kind::Cluster => {
            rules.insert(ShortenLinks,(40,"Sum of link value times straight endpoint distance in pixels, rounded to the nearest pixel."));
        }
        _ => {}
    }
    match k {
        Kind::Force | Kind::Tree | Kind::Cluster | Kind::Orbit => {
            rules.insert(LeaveRoom,(65,"Sum of missing pixels needed for four pixels of clearance between drawn node disks."));
        }
        Kind::Circlepack | Kind::Treemap => {
            rules.insert(LeaveRoom,(50,"Sum of missing pixels where a leaf's diameter or shorter side falls below 18 pixels."));
        }
        _ => {}
    }
    if k == Kind::Treemap {
        rules.insert(BalanceShapes,(65,"Sum over leaf rectangles of long side divided by short side minus one, in hundredths. A square adds zero."));
    }
    rules
}
pub(super) fn inversions(items: &[usize], ranks: &[usize]) -> u64 {
    items
        .iter()
        .enumerate()
        .map(|(j, &a)| {
            items[j + 1..]
                .iter()
                .filter(|&&b| ranks[a] > ranks[b])
                .count() as u64
        })
        .sum()
}
fn endpoint_alternation(a: usize, b: usize, c: usize, d: usize) -> bool {
    let (lo, hi) = (a.min(b), a.max(b));
    (lo < c && c < hi) != (lo < d && d < hi)
}
fn orient(a: Point, b: Point, c: Point) -> i64 {
    // Measure the same millipixel grid used for the SVG paths.
    let p = |v: f64| (v * 1000.).round() as i64;
    (p(b.x) - p(a.x)) * (p(c.y) - p(a.y)) - (p(b.y) - p(a.y)) * (p(c.x) - p(a.x))
}
fn crosses(a: Point, b: Point, c: Point, d: Point) -> bool {
    let reverse = |u: i64, v: i64| u != 0 && v != 0 && u.signum() != v.signum();
    reverse(orient(a, b, c), orient(a, b, d)) && reverse(orient(c, d, a), orient(c, d, b))
}
fn crossings(g: &Graph, s: &Geometry, k: Kind, ranks: &[usize]) -> u64 {
    let mut ends: Vec<_> = g
        .links
        .iter()
        .filter(|e| e.a != e.b)
        .map(|e| (e.a.min(e.b), e.a.max(e.b)))
        .collect();
    if k == Kind::Chord {
        ends.sort_unstable();
        ends.dedup();
    }
    let mut count = 0;
    for (j, &(a, b)) in ends.iter().enumerate() {
        for &(c, d) in &ends[j + 1..] {
            if a == c || a == d || b == c || b == d {
                continue;
            }
            let hit = if matches!(k, Kind::Arc | Kind::Radial | Kind::Chord) {
                endpoint_alternation(ranks[a], ranks[b], ranks[c], ranks[d])
            } else {
                crosses(s.marks[a].p, s.marks[b].p, s.marks[c].p, s.marks[d].p)
            };
            count += u64::from(hit);
        }
    }
    count
}
fn cost(x: f64) -> u64 {
    x.round() as u64
}
fn crowding(g: &Graph, s: &Geometry, k: Kind) -> u64 {
    let mut missing = 0.;
    for (i, a) in s.marks.iter().enumerate() {
        if matches!(k, Kind::Circlepack | Kind::Treemap | Kind::Partition) {
            if g.children[i].is_empty() {
                let size = match a.shape {
                    Shape::Circle(r) => 2. * r,
                    Shape::Rect(w, h) => w.min(h),
                    _ => unreachable!(),
                };
                missing += (18. - size).max(0.);
            }
        } else if let Shape::Circle(r) = a.shape {
            for b in &s.marks[i + 1..] {
                if let Shape::Circle(other) = b.shape {
                    missing += (r + other + 4. - a.p.distance(b.p)).max(0.);
                }
            }
        }
    }
    cost(missing)
}
pub(super) fn score(
    k: Kind,
    g: &Graph,
    s: &Geometry,
    authored: &[super::geometry::Mark],
    rules: &Rules,
) -> Metrics {
    let ranks = positions(&s.order);
    let occupied = g
        .children
        .iter()
        .map(|c| inversions(c, &ranks))
        .sum::<u64>();
    let mut by_group = 0.;
    for (i, n) in g.nodes.iter().enumerate() {
        let Some(group) = &n.group else { continue };
        for (j, m) in g.nodes.iter().enumerate().skip(i + 1) {
            if m.group.as_ref() == Some(group) {
                by_group += if k == Kind::Matrix {
                    ranks[i].abs_diff(ranks[j]).saturating_sub(1) as f64
                } else {
                    s.marks[i].p.distance(s.marks[j].p)
                };
            }
        }
    }
    rules
        .keys()
        .map(|&goal| {
            let value = match goal {
                Goal::AvoidCrossings => crossings(g, s, k, &ranks),
                Goal::KeepGroupsTogether => cost(by_group),
                Goal::ShortenLinks => cost(
                    g.links
                        .iter()
                        .map(|e| {
                            (if k == Kind::Matrix {
                                ranks[e.a].abs_diff(ranks[e.b]) as f64
                            } else {
                                s.marks[e.a].p.distance(s.marks[e.b].p)
                            }) * f64::from(e.value)
                        })
                        .sum(),
                ),
                Goal::KeepOrder => {
                    if k == Kind::Force {
                        cost(
                            s.marks
                                .iter()
                                .zip(authored)
                                .map(|(a, b)| a.p.distance(b.p))
                                .sum(),
                        )
                    } else if k.hierarchy() {
                        occupied
                    } else {
                        inversions(&(0..ranks.len()).collect::<Vec<_>>(), &ranks)
                    }
                }
                Goal::LeaveRoom => crowding(g, s, k),
                Goal::BalanceShapes => cost(
                    s.marks
                        .iter()
                        .enumerate()
                        .filter(|(i, _)| g.children[*i].is_empty())
                        .map(|(_, m)| {
                            let Shape::Rect(w, h) = m.shape else {
                                unreachable!()
                            };
                            (w.max(h) / w.min(h) - 1.) * 100.
                        })
                        .sum(),
                ),
            };
            (goal, value)
        })
        .collect()
}
