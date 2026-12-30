use super::{hierarchy, BranchPolicy, EdgeStyle, Graph, Kind, Link, Orientation};
use semiotic_chart_core::frames::branch_placement::Placement;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::f64::consts::{FRAC_PI_2, TAU};

pub(super) const WIDTH: f64 = 600.;
pub(super) const HEIGHT: f64 = 400.;

#[derive(Clone, Copy, Default, Debug)]
pub(super) struct Point {
    pub x: f64,
    pub y: f64,
}
impl Point {
    pub fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }
    pub fn distance(self, b: Self) -> f64 {
        (self.x - b.x).hypot(self.y - b.y)
    }
    pub fn polar(self, r: f64, a: f64) -> Self {
        Self::new(self.x + r * a.cos(), self.y + r * a.sin())
    }
    fn arc_point(self) -> String {
        format!("{:.9},{:.9}", self.x, self.y)
    }
    fn pair(self) -> String {
        format!("{:.3},{:.3}", self.x, self.y)
    }
}
#[derive(Clone, Copy, Debug)]
pub(super) enum Shape {
    Circle(f64),
    Rect(f64, f64),
    Arc(f64, f64),
}
#[derive(Clone, Copy, Debug)]
pub(super) struct Mark {
    pub p: Point,
    pub shape: Shape,
}
impl Mark {
    pub fn dot(p: Point, r: f64) -> Self {
        Self {
            p,
            shape: Shape::Circle(r),
        }
    }
    pub fn rect(p: Point, w: f64, h: f64) -> Self {
        Self {
            p,
            shape: Shape::Rect(w, h),
        }
    }
}
// Even a single observation beside millions must retain its positive area.
fn dimension(x: f64) -> f64 {
    (x * 1e9).round() / 1e9
}
pub(super) fn unit(x: f64) -> f64 {
    (x * 1000.).round() / 1000.
}

#[derive(Serialize)]
pub(super) struct Scene {
    pub width: u32,
    pub height: u32,
    pub nodes: Vec<Value>,
    pub edges: Vec<Value>,
    pub guides: Vec<Value>,
    #[serde(rename = "branchPlacement", skip_serializing_if = "Option::is_none")]
    branch_placement: Option<Value>,
}
pub(super) struct Geometry {
    pub marks: Vec<Mark>,
    pub order: Vec<usize>,
    paths: Vec<Value>,
    pub guides: Vec<Value>,
    pub branch_placement: Option<Placement>,
}
const CENTER: Point = Point { x: 300., y: 200. };
impl Geometry {
    pub(super) fn rectangles(marks: Vec<Mark>, order: Vec<usize>) -> Self {
        Self {
            marks,
            order,
            paths: vec![],
            guides: vec![],
            branch_placement: None,
        }
    }

    pub fn build(g: &Graph, kind: Kind, order: Vec<usize>) -> Self {
        let mut s = Self {
            marks: vec![Mark::dot(CENTER, 7.); order.len()],
            order,
            paths: vec![],
            guides: vec![],
            branch_placement: None,
        };
        if kind.hierarchy() {
            hierarchy::lay_out(&mut s, g, kind);
            if matches!(kind, Kind::Tree | Kind::Cluster | Kind::Orbit) {
                s.lines(g, false);
            }
        } else {
            match kind {
                Kind::Chord => s.chord(g),
                Kind::Matrix => s.matrix(g),
                Kind::Arc => {
                    for (rank, &i) in s.order.iter().enumerate() {
                        let x = if s.order.len() == 1 {
                            WIDTH / 2.
                        } else {
                            WIDTH * (0.06 + 0.88 * rank as f64 / (s.order.len() - 1) as f64)
                        };
                        s.marks[i].p = Point::new(x, HEIGHT * 0.62);
                    }
                    s.lines(g, true);
                }
                Kind::Force | Kind::Radial => {
                    for (j, &i) in s.order.iter().enumerate() {
                        s.marks[i].p = CENTER.polar(
                            HEIGHT * 0.42,
                            TAU * j as f64 / s.order.len() as f64 - FRAC_PI_2,
                        );
                    }
                    if kind == Kind::Force {
                        s.force(g);
                    }
                    s.lines(g, false);
                }
                _ => unreachable!(),
            }
        }
        s
    }
    pub fn scene(&self, g: &Graph) -> Scene {
        let nodes = self
            .order
            .iter()
            .map(|&i| {
                let n = &g.nodes[i];
                let m = self.marks[i];
                let mut v = json!({
                    "id": n.id, "label": n.label.as_ref().unwrap_or(&n.id),
                    "value": g.values[i], "x": unit(m.p.x), "y": unit(m.p.y)
                });
                if let Some(group) = &n.group {
                    v["group"] = json!(group);
                }
                if let Some(parent) = &n.parent {
                    v["parent"] = json!(parent);
                }
                if let Some(totals) = &g.chord_totals {
                    v["value"] = json!(totals[i].outgoing);
                    v["incoming"] = json!(totals[i].incoming);
                    v["outgoing"] = json!(totals[i].outgoing);
                    if let Some(value) = n.value {
                        v["nodeValue"] = json!(value);
                    }
                }
                match m.shape {
                    Shape::Circle(radius) => {
                        v["shape"] = json!("circle");
                        v["r"] = json!(dimension(radius));
                    }
                    Shape::Rect(width, height) => {
                        v["shape"] = json!("rect");
                        v["left"] = json!(dimension(m.p.x - width / 2.));
                        v["top"] = json!(dimension(m.p.y - height / 2.));
                        v["width"] = json!(dimension(width));
                        v["height"] = json!(dimension(height));
                    }
                    Shape::Arc(start, end) => {
                        v["shape"] = json!("arc");
                        v["path"] =
                            json!(ring_path(start, end, 165. - g.group_width.unwrap_or(15.)));
                        v["startAngle"] = json!(start);
                        v["endAngle"] = json!(end);
                    }
                }
                v
            })
            .collect();
        Scene {
            width: WIDTH as u32,
            height: HEIGHT as u32,
            nodes,
            edges: self.paths.clone(),
            guides: self.guides.clone(),
            branch_placement: self.branch_placement.as_ref().map(|placement| {
                let anchors = self.order.iter().map(|&i| {
                    let a = placement.anchors[i];
                    json!({"id":g.nodes[i].id, "midpointX":a.reference_x, "low":a.low, "high":a.high})
                }).collect::<Vec<_>>();
                let travel = match g.branch_policy {
                    BranchPolicy::ShortestHorizontal => placement.horizontal_travel,
                    BranchPolicy::Centered => placement.reference_travel,
                };
                let mut evidence = json!({"frame":"hierarchies", "layer":"branches", "unit":"millipixel", "branchCount":g.links.len(),
                    "policy":g.branch_policy, "horizontalTravel":travel, "lowerBound":placement.lower_bound,
                    "midpointTravel":placement.reference_travel, "anchors":anchors});
                if g.orientation != Orientation::Vertical {
                    evidence["coordinateSpace"] = json!("vertical-before-projection");
                }
                evidence
            }),
        }
    }

    fn lines(&mut self, g: &Graph, arcs: bool) {
        for e in &g.links {
            let a = self.marks[e.a].p;
            let b = self.marks[e.b].p;
            let controls =
                (g.edge_style == EdgeStyle::Curve).then(|| branch_controls(a, b, g.orientation));
            let path = if let Some((u, v)) = controls {
                format!("M{} C{} {} {}", a.pair(), u.pair(), v.pair(), b.pair())
            } else if e.a == e.b {
                format!("M{}c-24,-27 24,-27 0,0", a.pair())
            } else if arcs {
                let c = Point::new((a.x + b.x) / 2., a.y - (b.x - a.x).abs() * 0.55);
                format!("M{} Q{} {}", a.pair(), c.pair(), b.pair())
            } else {
                format!("M{} L{}", a.pair(), b.pair())
            };
            let mut mark = edge(g, &e.id, e.a, e.b, &[e], "line", path);
            if let Some((u, v)) = controls {
                crate::motion_routes::attach(&mut mark, Some("cubic"), || {
                    [[a.x, a.y], [u.x, u.y], [v.x, v.y], [b.x, b.y]]
                });
            } else if e.a == e.b {
                crate::motion_routes::attach(&mut mark, Some("cubic"), || {
                    [
                        [a.x, a.y],
                        [a.x - 24., a.y - 27.],
                        [a.x + 24., a.y - 27.],
                        [a.x, a.y],
                    ]
                });
            } else if arcs {
                crate::motion_routes::attach(&mut mark, Some("quadratic"), || {
                    [
                        [a.x, a.y],
                        [(a.x + b.x) / 2., a.y - (b.x - a.x).abs() * 0.55],
                        [b.x, b.y],
                    ]
                });
            } else {
                crate::motion_routes::attach(&mut mark, None, || [[a.x, a.y], [b.x, b.y]]);
            }
            self.paths.push(mark);
        }
    }

    // A fixed number of cooling spring/repulsion steps makes the comparison
    // reproducible. Order supplies initial positions, not identifiers.
    fn force(&mut self, g: &Graph) {
        if self.order.len() == 1 {
            self.marks[0].p = CENTER;
            return;
        }
        for step in 0..72 {
            let mut displacements = vec![Point::default(); self.order.len()];
            for i in 0..self.order.len() {
                let a = self.marks[i].p;
                displacements[i].x += (CENTER.x - a.x) * 0.007;
                displacements[i].y += (CENTER.y - a.y) * 0.007;
                for j in i + 1..self.order.len() {
                    let b = self.marks[j].p;
                    let distance = a.distance(b).max(0.5);
                    let push = 1400. / distance.powi(3);
                    let x = push * (a.x - b.x);
                    let y = push * (a.y - b.y);
                    displacements[i].x += x;
                    displacements[i].y += y;
                    displacements[j].x -= x;
                    displacements[j].y -= y;
                }
            }
            for e in &g.links {
                let a = self.marks[e.a].p;
                let b = self.marks[e.b].p;
                let d = a.distance(b).max(0.5);
                let spring = (d - 60.) / d * 0.025 * (1. + (e.value as f64).ln_1p());
                let x = (b.x - a.x) * spring;
                let y = (b.y - a.y) * spring;
                displacements[e.a].x += x;
                displacements[e.a].y += y;
                displacements[e.b].x -= x;
                displacements[e.b].y -= y;
            }
            let speed = 9. * (1. - step as f64 / 72.) + 0.25;
            for (mark, shift) in self.marks.iter_mut().zip(displacements) {
                let scale = (speed / shift.x.hypot(shift.y).max(0.001)).min(1.);
                mark.p.x = (mark.p.x + scale * shift.x).clamp(16., WIDTH - 16.);
                mark.p.y = (mark.p.y + scale * shift.y).clamp(16., HEIGHT - 16.);
            }
        }
    }

    fn matrix(&mut self, g: &Graph) {
        let ranks = positions(&self.order);
        let step = 310. / self.order.len() as f64;
        let left = (WIDTH - 310.) / 2.;
        let top = 45.;
        for (j, &i) in self.order.iter().enumerate() {
            self.marks[i] = Mark::dot(
                Point::new(left - 14., top + step * (j as f64 + 0.5)),
                step.min(12.) * 0.4,
            );
            self.guides.push(json!({"kind":"column","label":g.nodes[i].label.as_ref().unwrap_or(&g.nodes[i].id),"x":unit(left+step*(j as f64+0.5)),"y":top-10.}));
        }
        for ((a, b), links) in bundles(g) {
            let cells = if a == b {
                vec![(a, b)]
            } else {
                vec![(a, b), (b, a)]
            };
            for (row, col) in cells {
                let x = left + ranks[col] as f64 * step;
                let y = top + ranks[row] as f64 * step;
                let path = format!("M{x:.3},{y:.3} h{step:.3} v{step:.3} h-{step:.3} Z");
                let id = format!("cell/{row}/{col}");
                let mut mark = edge(g, &id, row, col, &links, "cell", path);
                crate::motion_routes::cell(&mut mark, x, y, step);
                self.paths.push(mark);
            }
        }
    }

    fn chord(&mut self, g: &Graph) {
        let totals = g.chord_totals.as_ref().expect("validated chord graph");
        let mut values = BTreeMap::<(usize, usize), u64>::new();
        for e in &g.links {
            *values.entry((e.a, e.b)).or_default() += u64::from(e.value);
        }
        let sum: u64 = totals.iter().map(|node| node.outgoing).sum();
        let gap = g.pad_angle;
        let inner = 165. - g.group_width.unwrap_or(15.);
        let middle = g.group_width.map_or(157., |width| 165. - width / 2.);
        let available = TAU - gap * self.order.len() as f64;
        let step = if sum == 0 { 0. } else { available / sum as f64 };
        let mut intervals = BTreeMap::new();
        let mut group_start = vec![0.; self.order.len()];
        let mut cursor = -FRAC_PI_2;
        for (rank, &i) in self.order.iter().enumerate() {
            let start = if sum == 0 {
                -FRAC_PI_2 + TAU * rank as f64 / self.order.len() as f64
            } else {
                cursor
            };
            group_start[i] = start;
            for &j in &self.order {
                if let Some(&value) = values.get(&(i, j)) {
                    let end = cursor + value as f64 * step;
                    intervals.insert((i, j), (cursor, end));
                    cursor = end;
                }
            }
            self.marks[i] = if totals[i].outgoing == 0 {
                Mark::dot(CENTER.polar(middle, start), 3.)
            } else {
                Mark {
                    p: CENTER.polar(middle, (start + cursor) / 2.),
                    shape: Shape::Arc(start, cursor),
                }
            };
            cursor += gap;
        }
        for ((a, b), links) in bundles(g) {
            let (a0, a1) = intervals
                .get(&(a, b))
                .copied()
                .unwrap_or((group_start[a], group_start[a]));
            let (b0, b1) = intervals
                .get(&(b, a))
                .copied()
                .unwrap_or((group_start[b], group_start[b]));
            let mut path = format!(
                "M{} {} Q{} {}",
                CENTER.polar(inner, a0).arc_point(),
                arc(inner, a0, a1, true),
                CENTER.pair(),
                CENTER.polar(inner, b0).arc_point()
            );
            if a != b {
                path.push_str(&format!(
                    " {} Q{} {}",
                    arc(inner, b0, b1, true),
                    CENTER.pair(),
                    CENTER.polar(inner, a0).arc_point()
                ));
            }
            path.push_str(" Z");
            let id = &links[0].id;
            let reverse = values.get(&(b, a)).unwrap_or(&0) > values.get(&(a, b)).unwrap_or(&0);
            let (source, target) = if reverse { (b, a) } else { (a, b) };
            let mut mark = edge(g, id, source, target, &links, "ribbon", path);
            crate::motion_routes::attach(&mut mark, Some("quadratic"), || {
                // A self ribbon occupies one arc. Separate its outgoing and
                // returning ports on that arc so the particle traces a loop.
                let (start_angle, end_angle) = if a == b {
                    (a0 + (a1 - a0) / 3., a1 - (a1 - a0) / 3.)
                } else {
                    ((a0 + a1) / 2., (b0 + b1) / 2.)
                };
                let start = CENTER.polar(inner, start_angle);
                let end = CENTER.polar(inner, end_angle);
                let mut points = [[start.x, start.y], [CENTER.x, CENTER.y], [end.x, end.y]];
                if reverse {
                    points.reverse();
                }
                points
            });
            // Ports are angular intervals. Interpolating the Cartesian ends
            // of an arc cuts inside its ring when the layout changes.
            if mark.get("motionPath").is_some() {
                mark["ports"] = if reverse {
                    json!([b0, b1, a0, a1])
                } else {
                    json!([a0, a1, b0, b1])
                };
                mark["innerRadius"] = json!(inner);
            }
            mark["direction"] = json!(if a != b
                && values.contains_key(&(a, b))
                && values.contains_key(&(b, a))
            {
                "both"
            } else {
                "directed"
            });
            self.paths.push(mark);
        }
    }
}
fn edge(
    g: &Graph,
    id: &str,
    a: usize,
    b: usize,
    links: &[&Link],
    shape: &str,
    path: String,
) -> Value {
    let records = links
        .iter()
        .map(|e| {
            json!({
                "id": e.id, "source": g.nodes[e.a].id, "target": g.nodes[e.b].id, "value": e.value
            })
        })
        .collect::<Vec<_>>();
    let value = links.iter().map(|e| u64::from(e.value)).sum::<u64>();
    let contributors = links.iter().map(|e| &e.id).collect::<Vec<_>>();
    json!({
        "id":id, "source":g.nodes[a].id, "target":g.nodes[b].id, "value":value,
        "direction": if shape=="cell" { "symmetric" } else { "directed" },
        "contributors":contributors, "records":records, "shape":shape, "path":path
    })
}
fn bundles<'g>(g: &'g Graph<'_>) -> BTreeMap<(usize, usize), Vec<&'g Link>> {
    let mut groups = BTreeMap::<_, Vec<_>>::new();
    for e in &g.links {
        groups
            .entry((e.a.min(e.b), e.a.max(e.b)))
            .or_default()
            .push(e);
    }
    groups
}
fn branch_controls(a: Point, b: Point, orientation: Orientation) -> (Point, Point) {
    let mid = Point::new((a.x + b.x) / 2., (a.y + b.y) / 2.);
    match orientation {
        Orientation::Vertical => (Point::new(a.x, mid.y), Point::new(b.x, mid.y)),
        Orientation::Horizontal => (Point::new(mid.x, a.y), Point::new(mid.x, b.y)),
        Orientation::Radial => {
            // Both tangents follow spokes. At the root use the child's spoke.
            let radius = (CENTER.distance(a) + CENTER.distance(b)) / 2.;
            let control = |p: Point| CENTER.polar(radius, (p.y - CENTER.y).atan2(p.x - CENTER.x));
            (
                control(if CENTER.distance(a) == 0. { b } else { a }),
                control(b),
            )
        }
    }
}

fn arc(r: f64, a: f64, b: f64, clockwise: bool) -> String {
    let large = u8::from((b - a).abs() > std::f64::consts::PI);
    format!(
        "A{r},{r} 0 {large} {} {}",
        u8::from(clockwise),
        CENTER.polar(r, b).arc_point()
    )
}
fn ring_path(a: f64, b: f64, inner: f64) -> String {
    format!(
        "M{} {} L{} {} Z",
        CENTER.polar(165., a).arc_point(),
        arc(165., a, b, true),
        CENTER.polar(inner, b).arc_point(),
        arc(inner, b, a, false)
    )
}
pub(super) fn positions(order: &[usize]) -> Vec<usize> {
    let mut ranks = vec![0; order.len()];
    for (rank, &i) in order.iter().enumerate() {
        ranks[i] = rank;
    }
    ranks
}
