use super::{Kind, Priority, Refusal, Request, Score, Side, MAX_BUDGET, MAX_EDGES, MAX_NODES};
use crate::transfer_totals::TransferTotals;
use std::collections::{HashMap, HashSet, VecDeque};

#[derive(Clone, Copy)]
struct Link {
    source: usize,
    target: usize,
    value: u64,
    time: Option<(u32, u32)>,
    feedback: bool,
}

// Two straight segments with distinct horizontal extents. At each boundary
// of their common interval, compare exact heights with the positive
// denominators cleared. Inputs have at most 128 columns and rows, so each
// coefficient is at most 127² and the four signed products fit in i32.
struct SegmentPair {
    nodes: [usize; 4],
    left: [i32; 4],
    right: [i32; 4],
}

impl SegmentPair {
    fn coefficients(x: usize, a: (usize, usize), b: (usize, usize)) -> [i32; 4] {
        let da = a.1 - a.0;
        let db = b.1 - b.0;
        [
            ((a.1 - x) * db) as i32,
            ((x - a.0) * db) as i32,
            -(((b.1 - x) * da) as i32),
            -(((x - b.0) * da) as i32),
        ]
    }

    fn boundary_differences(&self, ranks: &[usize]) -> (i32, i32) {
        let heights = self.nodes.map(|n| ranks[n] as i32);
        let diff =
            |coeff: [i32; 4]| -> i32 { coeff.into_iter().zip(heights).map(|(c, y)| c * y).sum() };
        (diff(self.left), diff(self.right))
    }
}

struct InteriorColumn {
    source: usize,
    target: usize,
    offset: usize,
    width: usize,
    rows: usize,
}

impl InteriorColumn {
    fn hits_node(&self, ranks: &[usize]) -> bool {
        // A legal order occupies each integer row in [0, rows). Only one
        // node in this interior column can lie on this edge's centerline.
        let numerator =
            (self.width - self.offset) * ranks[self.source] + self.offset * ranks[self.target];
        numerator.is_multiple_of(self.width) && numerator / self.width < self.rows
    }
}

pub(crate) struct Graph {
    pub(crate) blocks: Vec<Vec<usize>>,
    layers: Vec<usize>,
    links: Vec<Link>,
    // Prepare the invariant parts of the score once. Only endpoint positions
    // change when searching the admitted row permutations.
    crossings: Vec<(usize, usize)>,
    segments: Vec<SegmentPair>,
    duplicate_segments: u64,
    interiors: Vec<InteriorColumn>,
    groups: Vec<(usize, usize)>,
    side: Side,
}

pub(crate) fn valid_text(text: &str) -> bool {
    !text.trim().is_empty() && text.len() <= 128 && !text.chars().any(char::is_control)
}

fn infer_layers(n: usize, ends: &[(usize, usize)]) -> Result<Vec<usize>, String> {
    let mut incoming = vec![0; n];
    let mut outgoing = vec![Vec::new(); n];
    for &(src, dst) in ends {
        incoming[dst] += 1;
        outgoing[src].push(dst);
    }
    let mut queue: VecDeque<_> = (0..n).filter(|&i| incoming[i] == 0).collect();
    let mut layers = vec![0; n];
    let mut visited = 0;
    while let Some(src) = queue.pop_front() {
        visited += 1;
        for &dst in &outgoing[src] {
            layers[dst] = layers[dst].max(layers[src] + 1);
            incoming[dst] -= 1;
            if incoming[dst] == 0 {
                queue.push_back(dst);
            }
        }
    }
    if visited != n {
        return Err("DAG contains a directed cycle".into());
    }
    Ok(layers)
}

/// Compact forward levels after peeling sinks, sources, and the node with the
/// greatest remaining outgoing minus incoming flow (Semiotic feedback ordering).
/// Integer sums and an ID tie break make this independent of wire order.
fn circular_layers(r: &Request, ends: &[(usize, usize)]) -> Result<Vec<usize>, String> {
    let n = r.nodes.len();
    let mut active = vec![true; n];
    let mut left = Vec::new();
    let mut right = Vec::new();
    for _ in 0..n {
        let mut incoming = vec![0i64; n];
        let mut outgoing = vec![0i64; n];
        for (e, &(a, b)) in r.edges.iter().zip(ends) {
            if a != b && active[a] && active[b] {
                outgoing[a] += i64::from(e.value);
                incoming[b] += i64::from(e.value);
            }
        }
        let priority = |i: usize| {
            if outgoing[i] == 0 {
                (2, 0)
            } else if incoming[i] == 0 {
                (1, 0)
            } else {
                (0, outgoing[i] - incoming[i])
            }
        };
        let i = (0..n)
            .filter(|&i| active[i])
            .max_by(|&i, &j| {
                priority(i)
                    .cmp(&priority(j))
                    .then_with(|| r.nodes[j].id.cmp(&r.nodes[i].id))
            })
            .unwrap();
        active[i] = false;
        if outgoing[i] == 0 {
            right.push(i)
        } else {
            left.push(i)
        }
    }
    left.extend(right.into_iter().rev());
    let mut rank = vec![0; n];
    for (i, node) in left.into_iter().enumerate() {
        rank[node] = i;
    }
    let forward: Vec<_> = ends
        .iter()
        .copied()
        .filter(|&(a, b)| rank[a] < rank[b])
        .collect();
    infer_layers(n, &forward)
}

/// Validate the common wire contract without preparing quadratic drawing metrics.
pub(crate) fn indexed_edges(r: &Request) -> Result<Vec<(usize, usize)>, Refusal> {
    let n = r.nodes.len();
    if r.version != 1 {
        return Err("unsupported network layout version".into());
    }
    const LIMITS: &str = "expected 1..128 nodes and at most 256 edges";
    if n > MAX_NODES || r.edges.len() > MAX_EDGES {
        return Err(LIMITS.into());
    }
    if !(1..=MAX_BUDGET).contains(&r.budget) {
        return Err("budget must be 1..100000".into());
    }
    if r.priority == Priority::Clearance && r.kind != Kind::Dag {
        return Err("clearance priority requires a DAG".into());
    }
    if r.kind != Kind::Circular && (r.overflow_gap.is_some() || r.overflow_side.is_some()) {
        return Err("overflow settings require a circular graph".into());
    }
    if !matches!(r.overflow_gap, None | Some(1..=64)) {
        return Err("overflowGap must be 1..64".into());
    }
    let mut ids = HashMap::new();
    let mut edge_ids = HashSet::new();
    for (i, node) in r.nodes.iter().enumerate() {
        if !valid_text(&node.id) || ids.insert(node.id.as_str(), i).is_some() {
            return Err(format!("invalid or duplicate node id at index {i}").into());
        }
        if node.label.as_deref().is_some_and(|s| !valid_text(s))
            || node.group.as_deref().is_some_and(|s| !valid_text(s))
        {
            return Err(format!("invalid label or group on node {}", node.id).into());
        }
    }
    let mut ends = Vec::with_capacity(r.edges.len());
    for (i, edge) in r.edges.iter().enumerate() {
        if !valid_text(&edge.id) || !edge_ids.insert(edge.id.as_str()) {
            return Err(format!("invalid or duplicate edge id at index {i}").into());
        }
        if !(1..=1_000_000).contains(&edge.value) {
            return Err(format!("value must be 1..1000000 on edge {}", edge.id).into());
        }
        if r.kind == Kind::Process {
            if edge.source == edge.target {
                return Err(format!("process self-loop on edge {}", edge.id).into());
            }
            if !matches!((edge.start_time,edge.end_time),(Some(a),Some(b)) if a<b) {
                return Err(format!("expected startTime < endTime on edge {}", edge.id).into());
            }
        } else if edge.start_time.is_some() || edge.end_time.is_some() {
            return Err(format!("timestamps require a process graph on edge {}", edge.id).into());
        }
        // Membership needs the nodes, but the rest of this edge is final.
        if n == 0 {
            if !valid_text(&edge.source) || !valid_text(&edge.target) {
                return Err("invalid pending edge endpoint".into());
            }
            continue;
        }
        let src = *ids
            .get(edge.source.as_str())
            .ok_or_else(|| format!("unknown source on edge {}", edge.id))?;
        let dst = *ids
            .get(edge.target.as_str())
            .ok_or_else(|| format!("unknown target on edge {}", edge.id))?;
        ends.push((src, dst));
    }
    if n == 0 {
        return Err(Refusal::Empty(LIMITS));
    }
    Ok(ends)
}

/// Slide inferred nodes within their feasible layer interval. A return
/// constrains its target to be no later than its source, including ties.
/// Compute latest feasible columns by propagating upper bounds backwards.
pub(crate) fn align_sankey(r: &mut Request, alignment: &str) -> Result<(), String> {
    if !matches!(alignment, "left" | "right" | "center" | "justify") {
        return Err("nodeAlign must be left, right, center or justify".into());
    }
    if r.nodes.iter().any(|node| node.layer.is_some()) {
        return Err("choose nodeAlign or explicit layers".into());
    }
    if r.nodes.is_empty() || alignment == "left" {
        return Ok(());
    }
    let ends = indexed_edges(r)?;
    let (early, blocks) = layer_blocks(r, &ends, true)?;
    let mut late = vec![blocks.len() - 1; early.len()];
    let mut outgoing = vec![false; early.len()];
    for &(a, b) in &ends {
        outgoing[a] |= early[a] < early[b];
    }
    if alignment == "justify" {
        for (i, bound) in late.iter_mut().enumerate() {
            if outgoing[i] {
                *bound = early[i];
            }
        }
    }
    // Each constraint can only lower an upper bound. Early is feasible,
    // so subtracting one on a forward edge can never underflow.
    for _ in 0..early.len() {
        let mut changed = false;
        for &(a, b) in &ends {
            let (from, to, gap) = if early[a] < early[b] {
                (a, b, 1)
            } else {
                (b, a, 0)
            };
            if late[from] > late[to] - gap {
                late[from] = late[to] - gap;
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
    for (i, node) in r.nodes.iter_mut().enumerate() {
        node.layer = Some(if alignment == "center" {
            (early[i] + late[i]) / 2
        } else {
            late[i]
        } as u32);
    }
    Ok(())
}

/// Resolve and validate columns without preparing every pair of segments.
pub(crate) fn layer_blocks(
    r: &Request,
    ends: &[(usize, usize)],
    author: bool,
) -> Result<(Vec<usize>, Vec<Vec<usize>>), String> {
    let n = r.nodes.len();
    let layered = r.nodes.iter().filter(|node| node.layer.is_some()).count();
    let layers = match (r.kind, layered) {
        (Kind::Process, 0) => vec![0; n],
        (Kind::Process, _) => return Err("process graphs use time and one lane per node".into()),
        (Kind::Dag, 0) => infer_layers(n, ends)?,
        (Kind::Circular, 0) if author => circular_layers(r, ends)?,
        (_, given) if given == n => r
            .nodes
            .iter()
            .map(|node| node.layer.unwrap() as usize)
            .collect(),
        _ => return Err("supply every layer or infer all layers for a DAG".into()),
    };
    let max_layer = *layers.iter().max().unwrap();
    if max_layer >= n {
        return Err("layers must be contiguous from zero".into());
    }
    let mut blocks = vec![Vec::new(); max_layer + 1];
    for (i, &layer) in layers.iter().enumerate() {
        blocks[layer].push(i);
    }
    if blocks.iter().any(Vec::is_empty) {
        return Err("layers must be contiguous from zero".into());
    }
    if r.kind == Kind::Dag {
        for (e, &(src, dst)) in r.edges.iter().zip(ends) {
            if layers[dst] <= layers[src] {
                return Err(format!("DAG edges must connect ascending layers: {}", e.id));
            }
        }
    }
    if r.kind == Kind::Circular && !author {
        for (edge, &(src, dst)) in r.edges.iter().zip(ends) {
            if layers[dst] > layers[src] + 1 {
                return Err(format!(
                    "forward edges must connect adjacent ascending layers: {}",
                    edge.id
                ));
            }
        }
    }
    Ok((layers, blocks))
}

impl Graph {
    pub(crate) fn admit(r: &Request) -> Result<Self, String> {
        Self::build(r, false).map_err(String::from)
    }
    pub(crate) fn admit_author(r: &Request) -> Result<Self, Refusal> {
        Self::build(r, true)
    }
    fn build(r: &Request, author: bool) -> Result<Self, Refusal> {
        let ends = indexed_edges(r)?;
        let (layers, blocks) = layer_blocks(r, &ends, author)?;
        let mut links = Vec::new();
        for (edge, (src, dst)) in r.edges.iter().zip(ends) {
            let feedback = r.kind == Kind::Circular && layers[dst] <= layers[src];
            links.push(Link {
                source: src,
                target: dst,
                value: edge.value.into(),
                time: edge.start_time.zip(edge.end_time),
                feedback,
            });
        }
        let mut crossings = Vec::new();
        let mut segments = Vec::new();
        let mut duplicate_segments = 0;
        let mut interiors = Vec::new();
        for (i, &a) in links.iter().enumerate() {
            let ax = (layers[a.source], layers[a.target]);
            if r.kind == Kind::Dag {
                for (offset, block) in blocks[ax.0 + 1..ax.1].iter().enumerate() {
                    interiors.push(InteriorColumn {
                        source: a.source,
                        target: a.target,
                        offset: offset + 1,
                        width: ax.1 - ax.0,
                        rows: block.len(),
                    });
                }
            }
            for (j, &b) in links[..i].iter().enumerate() {
                if a.feedback || b.feedback {
                    continue;
                }
                let shared = a.source == b.source
                    || a.target == b.target
                    || a.source == b.target
                    || a.target == b.source;
                if let (Some((a0, a1)), Some((b0, b1))) = (a.time, b.time) {
                    if !shared && a0.max(b0) < a1.min(b1) {
                        crossings.push((i, j));
                    }
                    continue;
                }
                let bx = (layers[b.source], layers[b.target]);
                if ax == bx {
                    if !shared {
                        crossings.push((i, j));
                    } else if r.kind == Kind::Dag && a.source == b.source && a.target == b.target {
                        duplicate_segments += 1;
                    }
                } else if r.kind == Kind::Dag || (author && r.kind == Kind::Circular) {
                    let left = ax.0.max(bx.0);
                    let right = ax.1.min(bx.1);
                    if left < right {
                        segments.push(SegmentPair {
                            nodes: [a.source, a.target, b.source, b.target],
                            left: SegmentPair::coefficients(left, ax, bx),
                            right: SegmentPair::coefficients(right, ax, bx),
                        });
                    }
                }
            }
        }
        let mut groups = Vec::new();
        for (i, node) in r.nodes.iter().enumerate() {
            if node.group.is_none() {
                continue;
            }
            for (j, other) in r.nodes[..i].iter().enumerate() {
                if layers[i].abs_diff(layers[j]) <= 1 && node.group == other.group {
                    groups.push((i, j));
                }
            }
        }
        Ok(Self {
            blocks,
            layers,
            links,
            crossings,
            segments,
            duplicate_segments,
            interiors,
            groups,
            side: r.overflow_side.unwrap_or_default(),
        })
    }

    pub(crate) fn frame(&self, r: &Request) -> super::NetworkFrame {
        let mut totals = vec![TransferTotals::default(); r.nodes.len()];
        let edges = r
            .edges
            .iter()
            .zip(&self.links)
            .map(|(edge, link)| {
                TransferTotals::record(&mut totals, link.source, link.target, link.value);
                super::NetworkEdge {
                    id: edge.id.clone(),
                    source: edge.source.clone(),
                    target: edge.target.clone(),
                    value: edge.value,
                    start_time: edge.start_time,
                    end_time: edge.end_time,
                    route: if link.feedback {
                        "return"
                    } else if r.kind == Kind::Process {
                        "transfer"
                    } else {
                        "forward"
                    },
                }
            })
            .collect();
        let nodes: Vec<_> = r
            .nodes
            .iter()
            .enumerate()
            .map(|(i, node)| super::NetworkNode {
                id: node.id.clone(),
                label: node.label.as_ref().unwrap_or(&node.id).clone(),
                group: node.group.clone(),
                layer: self.layers[i],
                incoming: totals[i].incoming,
                outgoing: totals[i].outgoing,
            })
            .collect();
        let circular = r.kind == Kind::Circular;
        super::NetworkFrame {
            nodes,
            edges,
            overflow_side: circular.then_some(self.side),
            overflow_gap: circular.then_some(r.overflow_gap.unwrap_or(12)),
        }
    }

    pub(crate) fn cost_per_order(&self) -> usize {
        1 + self.layers.len()
            + self.crossings.len()
            + 8 * self.segments.len()
            + 3 * self.interiors.len()
            + self.groups.len()
            + self.links.len()
    }

    pub(crate) fn barycenter_order(&self, order: &[Vec<usize>]) -> Vec<Vec<usize>> {
        let mut ranks = vec![0; self.layers.len()];
        for block in order {
            for (rank, &id) in block.iter().enumerate() {
                ranks[id] = rank as u64;
            }
        }
        let mut centers = vec![(0u64, 0u64); self.layers.len()];
        for link in self.links.iter().filter(|l| !l.feedback) {
            for (a, b) in [(link.source, link.target), (link.target, link.source)] {
                centers[a].0 += link.value * ranks[b];
                centers[a].1 += link.value;
            }
        }
        for (id, center) in centers.iter_mut().enumerate() {
            if center.1 == 0 {
                *center = (ranks[id], 1);
            }
        }
        let mut next = order.to_vec();
        for block in &mut next {
            crate::sort_by(block, |&a, &b| {
                let (x, m) = centers[a];
                let (y, n) = centers[b];
                (u128::from(x) * u128::from(n)).cmp(&(u128::from(y) * u128::from(m)))
            });
        }
        next
    }

    pub(crate) fn score(&self, order: &[Vec<usize>], ranks: &mut [usize]) -> Score {
        for block in order {
            for (rank, &id) in block.iter().enumerate() {
                ranks[id] = rank;
            }
        }
        let mut cost = Score {
            obstructions: self.duplicate_segments
                + self
                    .interiors
                    .iter()
                    .filter(|col| col.hits_node(ranks))
                    .count() as u64,
            ..Score::default()
        };
        for pair in &self.segments {
            let (a, b) = pair.boundary_differences(ranks);
            cost.crossings += u64::from(a < 0 && b > 0 || a > 0 && b < 0);
            cost.obstructions += u64::from(a == 0 && b == 0);
        }
        for &(i, j) in &self.crossings {
            let a = self.links[i];
            let b = self.links[j];
            let start = ranks[a.source].cmp(&ranks[b.source]);
            let end = ranks[a.target].cmp(&ranks[b.target]);
            cost.crossings +=
                u64::from(start.is_lt() && end.is_gt() || start.is_gt() && end.is_lt());
        }
        for &(a, b) in &self.groups {
            let distance = ranks[a].abs_diff(ranks[b]);
            cost.grouping +=
                distance.saturating_sub(usize::from(self.layers[a] == self.layers[b])) as u64;
        }
        for link in &self.links {
            let (a, b) = (link.source, link.target);
            let span = if link.feedback {
                let rail_distance = |node: usize| match self.side {
                    Side::Top => 1 + ranks[node],
                    Side::Bottom => self.blocks[self.layers[node]].len() - ranks[node],
                };
                rail_distance(a) + rail_distance(b)
            } else {
                ranks[a].abs_diff(ranks[b])
            };
            cost.span += link.value * span as u64;
        }
        cost
    }
}
