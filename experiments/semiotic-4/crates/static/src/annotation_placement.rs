use crate::{Error, MAX_INPUT_BYTES};
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use semiotic_chart_core::object::{object, objects, Object};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::ops::Range;

const MAX_EXTENT: i32 = 131_072;
const POSITIONS: Range<i32> = -1_000_000..1_000_001;
const MAX_LABELS: usize = 512;
const MAX_OBSTACLES: usize = 65_536;
const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;
const LEAF_SIZE: usize = 12;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct Rect {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

impl Rect {
    fn valid(self) -> bool {
        POSITIONS.contains(&self.x)
            && POSITIONS.contains(&self.y)
            && (0..=MAX_EXTENT).contains(&self.width)
            && (0..=MAX_EXTENT).contains(&self.height)
    }

    fn area(self) -> u64 {
        self.width as u64 * self.height as u64
    }

    fn overlap(self, other: Self) -> u64 {
        let width = (self.x + self.width).min(other.x + other.width) - self.x.max(other.x);
        let height = (self.y + self.height).min(other.y + other.height) - self.y.max(other.y);
        width.max(0) as u64 * height.max(0) as u64
    }

    fn union(self, other: Self) -> Self {
        let x = self.x.min(other.x);
        let y = self.y.min(other.y);
        Self {
            x,
            y,
            width: (self.x + self.width).max(other.x + other.width) - x,
            height: (self.y + self.height).max(other.y + other.height) - y,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Slot {
    Ne,
    Nw,
    Se,
    Sw,
    E,
    W,
    N,
    S,
}
const SLOTS: [Slot; 8] = [
    Slot::Ne,
    Slot::Nw,
    Slot::Se,
    Slot::Sw,
    Slot::E,
    Slot::W,
    Slot::N,
    Slot::S,
];

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Label {
    id: String,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    #[serde(default)]
    priority: f64,
    #[serde(default, rename = "allowedDataOverlap")]
    allowed_data_overlap: u64,
    previous: Option<Slot>,
    preferred: Option<Slot>,
}

impl Label {
    fn rect(&self, slot: Slot, gap: i32) -> Rect {
        let right = self.x + gap;
        let left = self.x - gap - self.width;
        let above = self.y - gap - self.height;
        let below = self.y + gap;
        let mid_x = self.x - self.width / 2;
        let mid_y = self.y - self.height / 2;
        let (x, y) = match slot {
            Slot::Ne => (right, above),
            Slot::Nw => (left, above),
            Slot::Se => (right, below),
            Slot::Sw => (left, below),
            Slot::E => (right, mid_y),
            Slot::W => (left, mid_y),
            Slot::N => (mid_x, above),
            Slot::S => (mid_x, below),
        };
        Rect {
            x,
            y,
            width: self.width,
            height: self.height,
        }
    }

    fn rank(&self, slot: Slot) -> u64 {
        let rank = slot as u64;
        match self.preferred {
            Some(preferred) if preferred == slot => 0,
            Some(preferred) if rank < preferred as u64 => rank + 1,
            _ => rank,
        }
    }
}

fn default_gap() -> i32 {
    4
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    #[serde(deserialize_with = "object")]
    bounds: Rect,
    #[serde(deserialize_with = "objects")]
    obstacles: Vec<Rect>,
    #[serde(default, rename = "reservedLabels", deserialize_with = "objects")]
    reserved_labels: Vec<Rect>,
    #[serde(deserialize_with = "objects")]
    labels: Vec<Label>,
    #[serde(default = "default_gap")]
    gap: i32,
    #[serde(default)]
    audit: bool,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
struct Candidate {
    slot: Slot,
    rect: Rect,
    data_overlap: u64,
    score: [u64; 5],
}

#[derive(Serialize)]
struct Placement {
    id: String,
    #[serde(flatten)]
    winner: Candidate,
    #[serde(skip_serializing_if = "Option::is_none")]
    candidates: Option<Vec<Candidate>>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Work {
    candidates: usize,
    indexed_obstacles: usize,
    data_node_visits: usize,
    data_rect_tests: usize,
    label_rect_tests: usize,
}

#[derive(Default, Serialize)]
struct Layout {
    placements: Vec<Placement>,
    work: Work,
}

struct Node {
    bounds: Rect,
    total_area: u64,
    contents: Contents,
}

enum Contents {
    Leaf(Range<usize>),
    Children(usize, usize),
}

struct Obstacles {
    rects: Vec<Rect>,
    nodes: Vec<Node>,
}

impl Obstacles {
    fn new(mut rects: Vec<Rect>, envelope: Rect, label_count: usize) -> Self {
        rects.retain(|rect| rect.overlap(envelope) > 0);
        let mut nodes = Vec::new();
        if label_count > 1 && rects.len() > LEAF_SIZE {
            Self::partition(&mut rects, 0, &mut nodes);
        }
        Self { rects, nodes }
    }

    fn partition(rects: &mut [Rect], offset: usize, nodes: &mut Vec<Node>) -> usize {
        let bounds = rects.iter().copied().reduce(Rect::union).unwrap();
        let (contents, total_area) = if rects.len() <= LEAF_SIZE {
            let total = rects.iter().map(|rect| rect.area()).sum();
            (Contents::Leaf(offset..offset + rects.len()), total)
        } else {
            let split = rects.len() / 2;
            rects.select_nth_unstable_by_key(split, |r| {
                if bounds.width >= bounds.height {
                    2 * r.x + r.width
                } else {
                    2 * r.y + r.height
                }
            });
            let (left, right) = rects.split_at_mut(split);
            let a = Self::partition(left, offset, nodes);
            let b = Self::partition(right, offset + split, nodes);
            (
                Contents::Children(a, b),
                nodes[a].total_area + nodes[b].total_area,
            )
        };
        nodes.push(Node {
            bounds,
            total_area,
            contents,
        });
        nodes.len() - 1
    }

    fn overlap(&self, rect: Rect, work: &mut Work) -> u64 {
        if self.nodes.is_empty() {
            return self.scan(&self.rects, rect, work);
        }
        self.query(self.nodes.len() - 1, rect, work)
    }

    fn scan(&self, obstacles: &[Rect], rect: Rect, work: &mut Work) -> u64 {
        work.data_rect_tests += obstacles.len();
        obstacles.iter().map(|o| o.overlap(rect)).sum()
    }

    fn query(&self, index: usize, rect: Rect, work: &mut Work) -> u64 {
        work.data_node_visits += 1;
        let node = &self.nodes[index];
        let overlap = rect.overlap(node.bounds);
        if overlap == 0 {
            return 0;
        }
        if overlap == node.bounds.area() {
            return node.total_area;
        }
        match &node.contents {
            Contents::Leaf(range) => self.scan(&self.rects[range.clone()], rect, work),
            Contents::Children(a, b) => self.query(*a, rect, work) + self.query(*b, rect, work),
        }
    }
}

fn layout(mut req: Request) -> Result<Layout, Error> {
    if req.labels.len() > MAX_LABELS
        || req.reserved_labels.len() > MAX_LABELS
        || req.obstacles.len() > MAX_OBSTACLES
    {
        return Err("annotationLimit");
    }
    if !req.bounds.valid()
        || req.bounds.area() == 0
        || !(0..=MAX_EXTENT).contains(&req.gap)
        || req
            .obstacles
            .iter()
            .chain(&req.reserved_labels)
            .any(|r| !r.valid())
    {
        return Err("invalidAnnotationGeometry");
    }
    let mut ids = BTreeSet::new();
    for label in &req.labels {
        if label.allowed_data_overlap > MAX_SAFE_INTEGER {
            return Err("invalidOverlapAllowance");
        }
        if !label.priority.is_finite() {
            return Err("invalidAnnotationPriority");
        }
        if label.id.is_empty() || !ids.insert(&label.id) {
            return Err("invalidAnnotationId");
        }
        if !POSITIONS.contains(&label.x)
            || !POSITIONS.contains(&label.y)
            || !(1..=MAX_EXTENT).contains(&label.width)
            || !(1..=MAX_EXTENT).contains(&label.height)
        {
            return Err("invalidAnnotationGeometry");
        }
    }
    let mut out = Layout::default();
    let Some(envelope) = req
        .labels
        .iter()
        .map(|l| l.rect(Slot::Nw, req.gap).union(l.rect(Slot::Se, req.gap)))
        .reduce(Rect::union)
    else {
        return Ok(out);
    };
    let obstacles = Obstacles::new(req.obstacles, envelope, req.labels.len());
    let mut occupied = req.reserved_labels;
    occupied.retain(|r| r.overlap(envelope) > 0);
    out.work.indexed_obstacles = obstacles.rects.len();
    req.labels.sort_unstable_by(|a, b| {
        b.priority
            .partial_cmp(&a.priority)
            .unwrap()
            .then_with(|| a.id.cmp(&b.id))
    });
    for label in req.labels {
        let mut score = |slot| {
            let rect = label.rect(slot, req.gap);
            out.work.candidates += 1;
            out.work.label_rect_tests += occupied.len();
            let label_area = occupied.iter().map(|r| r.overlap(rect)).sum();
            let data_area = obstacles.overlap(rect, &mut out.work);
            Candidate {
                slot,
                rect,
                data_overlap: data_area,
                score: [
                    rect.area() - rect.overlap(req.bounds),
                    label_area,
                    data_area.saturating_sub(label.allowed_data_overlap),
                    u64::from(label.previous.is_some_and(|p| p != slot)),
                    label.rank(slot),
                ],
            }
        };
        let first = label.previous.or(label.preferred).unwrap_or(Slot::Ne);
        let initial = score(first);
        let mut winner = initial;
        let mut candidates = req.audit.then(|| Vec::with_capacity(SLOTS.len()));
        if req.audit || initial.score[..3] != [0, 0, 0] {
            for slot in SLOTS {
                let candidate = if slot == first { initial } else { score(slot) };
                if candidate.score < winner.score {
                    winner = candidate;
                }
                if let Some(trace) = &mut candidates {
                    trace.push(candidate);
                }
            }
        }
        occupied.push(winner.rect);
        out.placements.push(Placement {
            id: label.id,
            winner,
            candidates,
        });
    }
    Ok(out)
}

impl LayoutKernel for Request {
    type Geometry = Layout;
    type Error = Error;

    fn layout(self) -> Result<LayoutResult<Layout>, Error> {
        let geometry = layout(self)?;
        Ok(finish(geometry, |g| {
            // The first lexicographic component is total clipped label area.
            // Bounds may make a zero-cost solution impossible.
            let clipped = g.placements.iter().map(|p| p.winner.score[0]).sum::<u64>();
            let violations = g
                .placements
                .iter()
                .filter(|p| p.winner.score[0] != 0 || p.winner.score[1] != 0)
                .count();
            (
                violations,
                Some(clipped.into()),
                0.into(),
                g.work.candidates,
            )
        }))
    }
}

pub fn solve_json(input: &[u8]) -> Result<Vec<u8>, Error> {
    solve_layout_json(input).map(|(geometry, _, _)| geometry)
}

/// Preserve diagnostics for native benchmark consumers of the wire format.
pub fn solve_layout_json(input: &[u8]) -> Result<LayoutResult<Vec<u8>>, Error> {
    if input.len() > MAX_INPUT_BYTES {
        return Err("inputTooLarge");
    }
    let Object(req): Object<Request> = serde_json::from_slice(input).map_err(|_| "invalidInput")?;
    let (geometry, invariants, telemetry) = req.layout()?;
    // Reserve space for the work counters and each ordinary placement.
    // At most 512 labels pass validation. Long IDs and audit details can
    // grow the output as usual, with the same serialization byte limit.
    const TYPICAL_RECORD_BYTES: usize = 192;
    let mut out = Vec::with_capacity(TYPICAL_RECORD_BYTES * (1 + geometry.placements.len()));
    crate::json(&mut out, &geometry)?;
    Ok((out, invariants, telemetry))
}

// The native scene already has CSS pixel coordinates. Feed the same kernel
// as the browser without a JSON round trip or a second placement algorithm.
pub(crate) fn place_export(scene: &mut crate::scene::Scene<'_>) -> Result<(), Error> {
    let bounds = Rect {
        x: 0,
        y: 0,
        width: (scene.plot.width.floor() as i32).max(1),
        height: (scene.plot.height.floor() as i32).max(1),
    };
    let mut labels = Vec::new();
    let mut reserved_labels = Vec::new();
    for note in &scene.annotations {
        let a = note.source;
        if a.placement == "fixed" {
            reserved_labels.push(cover(note.left, note.top, note.width, 24.));
            continue;
        }
        use std::cmp::Ordering::{Equal, Greater, Less};
        let preferred = match (a.dx.partial_cmp(&0.), a.dy.partial_cmp(&0.)) {
            (Some(Less), Some(Less)) => Some(Slot::Nw),
            (Some(Less), Some(Equal)) => Some(Slot::W),
            (Some(Less), Some(Greater)) => Some(Slot::Sw),
            (Some(Greater), Some(Less)) => Some(Slot::Ne),
            (Some(Greater), Some(Equal)) => Some(Slot::E),
            (Some(Greater), Some(Greater)) => Some(Slot::Se),
            (Some(Equal), Some(Less)) => Some(Slot::N),
            (Some(Equal), Some(Greater)) => Some(Slot::S),
            _ => None,
        };
        labels.push(Label {
            id: note.id.to_owned(),
            x: note.x.round() as i32,
            y: note.y.round() as i32,
            width: note.width.ceil() as i32,
            height: 24,
            priority: a.priority(),
            allowed_data_overlap: a.allowed_data_overlap,
            previous: None,
            preferred,
        });
    }
    let placed = layout(Request {
        bounds,
        labels,
        reserved_labels,
        obstacles: ink(scene),
        gap: default_gap(),
        audit: false,
    })?;
    for placement in placed.placements {
        let note = scene
            .annotations
            .iter_mut()
            .find(|a| a.id == placement.id)
            .ok_or("invalidAnnotationId")?;
        note.left = placement.winner.rect.x as f64;
        note.top = placement.winner.rect.y as f64;
        note.side = match placement.winner.slot {
            Slot::Nw => "nw",
            Slot::Ne => "ne",
            Slot::Se => "se",
            Slot::Sw => "sw",
            Slot::N => "n",
            Slot::S => "s",
            Slot::E => "e",
            Slot::W => "w",
        };
    }
    Ok(())
}

fn cover(x: f64, y: f64, w: f64, h: f64) -> Rect {
    Rect {
        x: x.floor() as i32,
        y: y.floor() as i32,
        width: ((x + w).ceil() - x.floor()) as i32,
        height: ((y + h).ceil() - y.floor()) as i32,
    }
}

// Merge covered runs on a bounded grid like the browser obstacle layer.
// Difference arrays keep the work bounded even for long, overlapping paths.
fn ink(scene: &crate::scene::Scene<'_>) -> Vec<Rect> {
    if matches!(scene.chart, crate::input::Chart::Bar) {
        return scene
            .geometry
            .bars
            .iter()
            .map(|b| {
                let r = b.paint_rect(scene.plot, scene.horizontal());
                cover(r.x, r.y, r.width, r.height)
            })
            .collect();
    }
    let cell = (scene.plot.width.max(scene.plot.height) / 256.)
        .ceil()
        .max(3.);
    let cols = (scene.plot.width / cell).ceil() as usize;
    let rows = (scene.plot.height / cell).ceil() as usize;
    let mut grid = vec![0i32; (cols + 1) * rows];
    let mut span = |x0: f64, y0: f64, x1: f64, y1: f64, pad: f64, extra_width: f64| {
        let start = ((y0.min(y1) - pad) / cell).floor() as usize;
        let stop = ((y0.max(y1) + pad) / cell).ceil() as usize;
        for row in start..stop.min(rows) {
            let at = |y: f64| x0 + (x1 - x0) * ((y - y0) / (y1 - y0)).clamp(0., 1.);
            let (a, b) = if y0 == y1 {
                (x0, x1)
            } else {
                (
                    at(row as f64 * cell - pad),
                    at((row + 1) as f64 * cell + pad),
                )
            };
            let left = ((a.min(b) - pad - extra_width) / cell).floor() as usize;
            let right = ((a.max(b) + pad + extra_width) / cell).ceil() as usize;
            let offset = row * (cols + 1);
            grid[offset + left.min(cols)] += 1;
            grid[offset + right.min(cols)] -= 1;
        }
    };
    let pad = (scene.line_width() / 2.).max(1.);
    for segment in &scene.geometry.segments {
        for (i, p) in segment.iter().enumerate() {
            span(p.x, p.y, p.x, p.y, scene.point_radius().max(3.), 0.);
            if i == 0 {
                continue;
            }
            let q = &segment[i - 1];
            use crate::input::Curve;
            let step = match scene.curve {
                Some(Curve::Step) => Some((p.x + q.x) / 2.),
                Some(Curve::StepBefore) => Some(q.x),
                Some(Curve::StepAfter) => Some(p.x),
                _ => None,
            };
            if let Some(x) = step {
                span(q.x, q.y, x, q.y, pad, 0.);
                span(x, q.y, x, p.y, pad, 0.);
                span(x, p.y, p.x, p.y, pad, 0.);
            } else if let (Some([_, _, ax, ay, bx, by]), Some([cx, cy, dx, dy, _, _])) =
                (q.spline, p.spline)
            {
                // A cubic stays in its control hull. Cover its bounding box.
                let xs = [q.x, ax, bx, cx, dx, p.x];
                let ys = [q.y, ay, by, cy, dy, p.y];
                let mid =
                    (xs.into_iter().fold(q.x, f64::min) + xs.into_iter().fold(q.x, f64::max)) / 2.;
                let radius = xs.into_iter().map(|x| (mid - x).abs()).fold(0., f64::max);
                span(
                    mid,
                    ys.into_iter().fold(q.y, f64::min),
                    mid,
                    ys.into_iter().fold(q.y, f64::max),
                    pad,
                    radius,
                );
            } else {
                span(q.x, q.y, p.x, p.y, pad, 0.)
            }
        }
    }
    let mut result = Vec::new();
    for (y, row) in grid.chunks(cols + 1).enumerate() {
        let (mut depth, mut left) = (0, 0);
        for (x, change) in row.iter().enumerate() {
            if depth == 0 {
                left = x
            }
            depth += change;
            if depth == 0 && x > left {
                result.push(cover(
                    left as f64 * cell,
                    y as f64 * cell,
                    (x - left) as f64 * cell,
                    cell,
                ))
            }
        }
    }
    result
}
