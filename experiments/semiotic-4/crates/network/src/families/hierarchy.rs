use super::geometry::{positions, Geometry, Mark, Point, HEIGHT, WIDTH};
use super::{BranchPolicy, Graph, Kind};
use semiotic_chart_core::frames::branch_placement::minimize_horizontal_travel;
use serde_json::json;
use std::f64::consts::TAU;

struct Tree {
    children: Vec<Vec<usize>>,
    depth: Vec<usize>,
    height: Vec<usize>,
    root: usize,
}
impl Tree {
    fn new(g: &Graph, order: &mut Vec<usize>) -> Self {
        let root = g.root.expect("validated hierarchy root");
        let ranks = positions(order);
        let mut children = g.children.clone();
        for siblings in &mut children {
            crate::sort_by_key(siblings, |&i| ranks[i]);
        }
        order.clear();
        let mut stack = vec![root];
        let mut depth = vec![0; g.nodes.len()];
        while let Some(i) = stack.pop() {
            order.push(i);
            for &j in children[i].iter().rev() {
                depth[j] = depth[i] + 1;
                stack.push(j);
            }
        }
        let mut height = vec![0; g.nodes.len()];
        for &i in order.iter().rev() {
            height[i] = children[i]
                .iter()
                .map(|&c| height[c] + 1)
                .max()
                .unwrap_or(0);
        }
        Self {
            children,
            depth,
            height,
            root,
        }
    }
}
pub(super) fn lay_out(s: &mut Geometry, g: &Graph, kind: Kind) {
    let tree = Tree::new(g, &mut s.order);
    match kind {
        Kind::Tree | Kind::Cluster => branches(s, &tree, kind, g.branch_policy, g.orientation),
        Kind::Partition => partition(s, g, &tree),
        Kind::Treemap => treemap(s, g, &tree),
        Kind::Orbit => orbit(s, g, &tree),
        Kind::Circlepack => circlepack(s, g, &tree),
        _ => unreachable!(),
    }
}
fn branches(
    s: &mut Geometry,
    t: &Tree,
    kind: Kind,
    policy: BranchPolicy,
    orientation: super::Orientation,
) {
    let leaves = s
        .order
        .iter()
        .copied()
        .filter(|&i| t.children[i].is_empty())
        .collect::<Vec<_>>();
    let count = leaves.len();
    for (j, i) in leaves.into_iter().enumerate() {
        s.marks[i].p.x = if count == 1 {
            WIDTH / 2.
        } else {
            28. + j as f64 * (WIDTH - 56.) / (count - 1) as f64
        };
    }
    // The original centered drawing supplies both the fixed leaf positions
    // and the preferred parent positions when several minima are available.
    let max = t.height[t.root];
    for &i in s.order.iter().rev() {
        if let (Some(&a), Some(&b)) = (t.children[i].first(), t.children[i].last()) {
            s.marks[i].p.x = (s.marks[a].p.x + s.marks[b].p.x) / 2.;
        }
        let level = if kind == Kind::Cluster {
            max - t.height[i]
        } else {
            t.depth[i]
        };
        s.marks[i].p.y = if max == 0 {
            HEIGHT / 2.
        } else {
            22. + level as f64 * (HEIGHT - 44.) / max as f64
        };
    }
    // Use the millipixel coordinates exposed by the scene and its SVG paths.
    let reference_x: Vec<_> = s
        .marks
        .iter()
        .map(|m| (m.p.x * 1000.).round() as u32)
        .collect();
    let placement = minimize_horizontal_travel(&t.children, t.root, &reference_x)
        .expect("validated hierarchy with leaves in drawing order");
    for (mark, anchor) in s.marks.iter_mut().zip(&placement.anchors) {
        let x = match policy {
            BranchPolicy::ShortestHorizontal => anchor.x,
            BranchPolicy::Centered => anchor.reference_x,
        };
        mark.p.x = f64::from(x) / 1000.;
    }
    // Preserve the certificate on the original leaf axis. Score candidates
    // and generate paths and motion routes in the actual projected space.
    for mark in &mut s.marks {
        let p = mark.p;
        mark.p = match orientation {
            super::Orientation::Vertical => p,
            super::Orientation::Horizontal => {
                Point::new(p.y * WIDTH / HEIGHT, p.x * HEIGHT / WIDTH)
            }
            super::Orientation::Radial => {
                let radius = if max == 0 {
                    0.
                } else {
                    (p.y - 22.) / (HEIGHT - 44.) * (HEIGHT / 2. - 28.)
                };
                // Reserve one more leaf interval between the last and first spokes.
                let turn = (p.x - 28.) / (WIDTH - 56.) * (count - 1) as f64 / count as f64;
                Point::new(WIDTH / 2., HEIGHT / 2.).polar(
                    radius,
                    std::f64::consts::TAU * turn - std::f64::consts::FRAC_PI_2,
                )
            }
        };
    }
    s.branch_placement = Some(placement);
}
fn partition(s: &mut Geometry, g: &Graph, t: &Tree) {
    let mut extents = vec![(0., 0.); s.order.len()];
    extents[t.root] = (18., WIDTH - 18.);
    let h = (HEIGHT - 36.) / (1 + t.height[t.root]) as f64;
    for &i in &s.order {
        let (left, right) = extents[i];
        s.marks[i] = Mark::rect(
            Point::new((left + right) / 2., 18. + (t.depth[i] as f64 + 0.5) * h),
            right - left,
            h,
        );
        let mut x = left;
        for &c in &t.children[i] {
            let end = x + (right - left) * g.values[c] as f64 / g.values[i] as f64;
            extents[c] = (x, end);
            x = end;
        }
    }
}

#[derive(Clone, Copy, Default)]
struct Box2 {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}
fn tile(siblings: &[usize], values: &[u64], b: Box2, out: &mut [Box2]) {
    if siblings.len() == 1 {
        out[siblings[0]] = b;
        return;
    }
    let total: u64 = siblings.iter().map(|&i| values[i]).sum();
    let mut prefix = values[siblings[0]];
    let mut n = 1;
    while n + 1 < siblings.len() {
        let next = prefix + values[siblings[n]];
        if (2 * prefix).abs_diff(total) <= (2 * next).abs_diff(total) {
            break;
        }
        prefix = next;
        n += 1;
    }
    let ratio = prefix as f64 / total as f64;
    let (a, b) = if b.w >= b.h {
        let w = b.w * ratio;
        (
            Box2 { w, ..b },
            Box2 {
                x: b.x + w,
                w: b.w - w,
                ..b
            },
        )
    } else {
        let h = b.h * ratio;
        (
            Box2 { h, ..b },
            Box2 {
                y: b.y + h,
                h: b.h - h,
                ..b
            },
        )
    };
    tile(&siblings[..n], values, a, out);
    tile(&siblings[n..], values, b, out);
}
fn treemap(s: &mut Geometry, g: &Graph, t: &Tree) {
    let mut boxes = vec![Box2::default(); s.order.len()];
    boxes[t.root] = Box2 {
        x: 18.,
        y: 18.,
        w: WIDTH - 36.,
        h: HEIGHT - 36.,
    };
    for &i in &s.order {
        let b = boxes[i];
        s.marks[i] = Mark::rect(Point::new(b.x + b.w / 2., b.y + b.h / 2.), b.w, b.h);
        if !t.children[i].is_empty() {
            tile(&t.children[i], &g.values, b, &mut boxes);
        }
    }
}
fn orbit(s: &mut Geometry, g: &Graph, t: &Tree) {
    let mut ring = vec![0.; g.nodes.len()];
    ring[t.root] = 110.;
    for &i in &s.order {
        let p = s.marks[i].p;
        if t.children[i].is_empty() {
            continue;
        }
        s.guides.push(json!({"kind":"ring","x":super::geometry::unit(p.x),"y":super::geometry::unit(p.y),"r":super::geometry::unit(ring[i]),"parent":g.nodes[i].id}));
        let weight = |c: usize| if t.children[c].is_empty() { 1. } else { 4. };
        let total: f64 = t.children[i].iter().map(|&c| weight(c)).sum();
        let mut angle = 0.;
        for &c in &t.children[i] {
            let delta = TAU * weight(c) / total;
            let a = angle + delta / 2.;
            s.marks[c].p = Point::new(p.x + ring[i] * a.sin(), p.y + ring[i] * a.cos());
            ring[c] = ring[i] / 2.95;
            angle += delta;
        }
    }
}
// For small sibling sets, try the two tangent positions against each
// previously placed pair. Keep the shelf if it encloses the family better.
// Bound the search independently of the number of leaves in a large tree.
fn compact(children: &[usize], radii: &[f64], offsets: &mut [Point], shelf: f64) -> f64 {
    if !(3..=16).contains(&children.len()) {
        return shelf;
    }
    let mut order = children.to_vec();
    order.sort_by(|&a, &b| radii[b].total_cmp(&radii[a]));
    let mut placed = vec![
        Point::new(-radii[order[1]] - 0.5, 0.),
        Point::new(radii[order[0]] + 0.5, 0.),
    ];
    let mut radius = radii[order[0]] + radii[order[1]] + 0.5;
    for (k, &id) in order.iter().enumerate().skip(2) {
        let r = radii[id];
        let mut best = None;
        let mut score = f64::INFINITY;
        for (a, &p) in placed.iter().enumerate() {
            for (b, &q) in placed.iter().enumerate().skip(a + 1) {
                let (d, u, v) = (
                    p.distance(q),
                    r + radii[order[a]] + 1.,
                    r + radii[order[b]] + 1.,
                );
                if d > u + v {
                    continue;
                }
                let x = (d * d + u * u - v * v) / (2. * d);
                let y = (u * u - x * x).max(0.).sqrt();
                let (dx, dy) = ((q.x - p.x) / d, (q.y - p.y) / d);
                for h in [y, -y] {
                    let at = Point::new(p.x + x * dx - h * dy, p.y + x * dy + h * dx);
                    let distance = at.distance(Point::default());
                    if distance < score
                        && (0..k).all(|i| at.distance(placed[i]) >= r + radii[order[i]] + 0.99999)
                    {
                        best = Some(at);
                        score = distance;
                    }
                }
            }
        }
        let Some(candidate) = best else { return shelf };
        radius = radius.max(score + r);
        if radius >= shelf {
            return shelf;
        }
        placed.push(candidate);
    }
    for (&id, p) in order.iter().zip(placed) {
        offsets[id] = p;
    }
    radius
}

fn circlepack(s: &mut Geometry, g: &Graph, t: &Tree) {
    // Work in common area units first. A single final scale preserves equal
    // value-to-area ratios even for leaves in different subtrees.
    let mut radii = vec![0.; g.nodes.len()];
    let mut offsets = vec![Point::default(); g.nodes.len()];
    for &i in s.order.iter().rev() {
        let children = &t.children[i];
        if children.is_empty() {
            radii[i] = (g.values[i] as f64).sqrt();
            continue;
        }
        let row_width = (children
            .iter()
            .map(|&c| (2. * radii[c] + 1.).powi(2))
            .sum::<f64>())
        .sqrt();
        let mut x = 0.;
        let mut y = 0.;
        let mut row_height: f64 = 0.;
        let mut width: f64 = 0.;
        for &c in children {
            let d = 2. * radii[c];
            if x > 0. && x + d > row_width {
                x = 0.;
                y += row_height + 1.;
                row_height = 0.;
            }
            offsets[c] = Point::new(x + radii[c], y + radii[c]);
            width = width.max(x + d);
            row_height = row_height.max(d);
            x += d + 1.;
        }
        let center = Point::new(width / 2., (y + row_height) / 2.);
        let mut radius: f64 = 0.;
        for &c in children {
            offsets[c].x -= center.x;
            offsets[c].y -= center.y;
            radius = radius.max(offsets[c].distance(Point::default()) + radii[c]);
        }
        radii[i] = compact(children, &radii, &mut offsets, radius) + 1.;
    }
    let scale = (HEIGHT / 2. - 18.) / radii[t.root];
    for &i in &s.order {
        let p = s.marks[i].p;
        s.marks[i] = Mark::dot(p, radii[i] * scale);
        for &c in &t.children[i] {
            s.marks[c].p = Point::new(p.x + offsets[c].x * scale, p.y + offsets[c].y * scale);
        }
    }
}
