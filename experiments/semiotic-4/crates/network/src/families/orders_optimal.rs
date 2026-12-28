//! Exact objectives on the display order of arcs, chords, radial networks and matrices.
use super::{geometry::positions, Geometry, Graph, Input, Kind, Node, WireEdge};
use crate::goals::Goals;
use crate::process_dp::{subset_cuts, subset_order, MAX_DP_NODES};
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use semiotic_chart_core::object::{object, objects};
use serde::{de::Error, Deserialize, Deserializer, Serialize};
use serde_json::{json, Value};
use std::cmp::Reverse;
use std::collections::BTreeMap;

#[derive(Deserialize)]
#[serde(untagged)]
enum Price {
    Switch(bool),
    Number(u16),
}
fn price<'de, D: Deserializer<'de>>(de: D) -> Result<Option<u64>, D::Error> {
    match Price::deserialize(de)? {
        Price::Switch(b) => Ok(Some(u64::from(b))),
        Price::Number(x) if x <= 1000 => Ok(Some(u64::from(x))),
        _ => Err(D::Error::custom(
            "prices must be booleans or integers in 0..1000",
        )),
    }
}
#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
struct Prices {
    #[serde(deserialize_with = "price")]
    avoid_crossings: Option<u64>,
    #[serde(deserialize_with = "price")]
    shorten_links: Option<u64>,
    #[serde(deserialize_with = "price")]
    keep_groups_together: Option<u64>,
    #[serde(deserialize_with = "price")]
    keep_order: Option<u64>,
}
fn prices<'de, D: Deserializer<'de>>(de: D) -> Result<Option<Prices>, D::Error> {
    object(de).map(Some)
}
fn default_budget() -> usize {
    20_000
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Wire {
    kind: String,
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Node>,
    #[serde(default, deserialize_with = "objects")]
    edges: Vec<WireEdge>,
    #[serde(default, deserialize_with = "prices")]
    costs: Option<Prices>,
    #[serde(default = "default_budget")]
    search_budget: usize,
    #[serde(default)]
    include_scene: bool,
    /// What the chart is for. The dispatcher reads it and reports on it; the
    /// solver's result does not depend on it.
    #[serde(default, rename = "intent")]
    _intent: Option<serde::de::IgnoredAny>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Work {
    subset_states: usize,
    subset_transitions: u64,
    quartets: usize,
    prefix_evaluations: usize,
    prefix_budget: usize,
    thresholds: usize,
    swap_evaluations: usize,
}
struct Answer {
    order: Vec<usize>,
    lower: u64,
    method: &'static str,
    work: Work,
}

fn inversions(order: &[usize]) -> u64 {
    let mut seen = 0u64;
    let mut count = 0;
    for &v in order {
        count += u64::from((seen & (u64::MAX << v)).count_ones());
        seen |= 1 << v;
    }
    count
}
fn depth_first(g: &Graph) -> Vec<usize> {
    let mut adj = vec![vec![]; g.nodes.len()];
    for e in &g.links {
        if e.a != e.b {
            adj[e.a].push(e.b);
            adj[e.b].push(e.a);
        }
    }
    for neighbors in &mut adj {
        neighbors.sort_unstable();
        neighbors.dedup();
    }
    let mut seen = vec![false; adj.len()];
    let mut order = Vec::with_capacity(adj.len());
    for start in 0..adj.len() {
        let mut stack = vec![start];
        while let Some(v) = stack.pop() {
            if seen[v] {
                continue;
            }
            seen[v] = true;
            order.push(v);
            stack.extend(adj[v].iter().rev().copied());
        }
    }
    order
}

/// Each earlier-opening link alternates with [lo,hi] when it ends strictly
/// inside. Query every link starting at lo before adding any of that group.
fn sweep_crossings(g: &Graph, kind: Kind, order: &[usize]) -> u64 {
    let ranks = positions(order);
    let mut starts = vec![vec![]; order.len()];
    let mut seen = std::collections::BTreeSet::new();
    for e in &g.links {
        let (a, b) = (ranks[e.a], ranks[e.b]);
        let (lo, hi) = (a.min(b), a.max(b));
        if lo != hi && (kind != Kind::Chord || seen.insert((lo, hi))) {
            starts[lo].push(hi);
        }
    }
    let mut tree = vec![0u64; order.len() + 1];
    let below = |tree: &[u64], mut limit: usize| {
        let mut sum = 0;
        while limit > 0 {
            sum += tree[limit];
            limit &= limit - 1;
        }
        sum
    };
    let mut total = 0;
    for (lo, ends) in starts.iter().enumerate() {
        for &hi in ends {
            total += below(&tree, hi) - below(&tree, lo + 1);
        }
        for &hi in ends {
            let mut i = hi + 1;
            while i < tree.len() {
                tree[i] += 1;
                i += i & i.wrapping_neg();
            }
        }
    }
    total
}

struct Quartet {
    nodes: [usize; 4],
    prices: [u64; 3],
}
impl Quartet {
    // The alternate matching pairs the first and third display positions.
    // XOR groups the three complementary pairs of indices 0,1,2,3.
    fn bound(&self, ranks: &[usize]) -> u64 {
        let mut fixed = [0usize; 4];
        let mut count = 0;
        for (i, &v) in self.nodes.iter().enumerate() {
            if ranks[v] != usize::MAX {
                fixed[count] = i;
                count += 1;
            }
        }
        if count < 2 {
            return *self.prices.iter().min().unwrap();
        }
        if count == 2 {
            let excluded = fixed[0] ^ fixed[1];
            return (1..=3)
                .filter(|&j| j != excluded)
                .map(|j| self.prices[j - 1])
                .min()
                .unwrap();
        }
        if count == 3 {
            fixed[3] = 6 - fixed[..3].iter().sum::<usize>();
        }
        fixed.sort_unstable_by_key(|&i| ranks[self.nodes[i]]);
        self.prices[(fixed[0] ^ fixed[2]) - 1]
    }
}
fn quartets(g: &Graph, kind: Kind) -> Vec<Quartet> {
    let mut records = BTreeMap::new();
    for e in &g.links {
        if e.a != e.b {
            *records.entry((e.a.min(e.b), e.a.max(e.b))).or_insert(0u64) += 1;
        }
    }
    let links: Vec<_> = records.into_iter().collect();
    let mut groups = BTreeMap::<[usize; 4], [u64; 3]>::new();
    for (j, &((a, b), m)) in links.iter().enumerate() {
        for &((c, d), k) in &links[..j] {
            if a == c || a == d || b == c || b == d {
                continue;
            }
            let mut nodes = [a, b, c, d];
            nodes.sort_unstable();
            let matching = nodes.binary_search(&a).unwrap() ^ nodes.binary_search(&b).unwrap();
            groups.entry(nodes).or_default()[matching - 1] =
                if kind == Kind::Chord { 1 } else { m * k };
        }
    }
    groups
        .into_iter()
        .map(|(nodes, prices)| Quartet { nodes, prices })
        .collect()
}
fn circle_metrics(q: &[Quartet], order: &[usize]) -> (u64, u64) {
    let ranks = positions(order);
    (q.iter().map(|x| x.bound(&ranks)).sum(), inversions(order))
}
struct CircleSearch<'a> {
    terms: &'a [Quartet],
    crossing: u64,
    movement: u64,
    order: Vec<usize>,
    ranks: Vec<usize>,
    winner: Vec<usize>,
    upper: u64,
    open: u64,
    limit: usize,
    used: usize,
}
impl CircleSearch<'_> {
    fn visit(&mut self, remaining: u64, drift: u64, parent_lower: u64) {
        // A cyclic rotation can put node zero first whenever inversion price
        // vanishes. Endpoint alternation is invariant under this rotation.
        let mut choices = if self.order.is_empty() && self.movement == 0 {
            1
        } else {
            remaining
        };
        while choices != 0 {
            if parent_lower >= self.upper {
                return;
            }
            if self.used == self.limit {
                self.open = self.open.min(parent_lower);
                return;
            }
            let v = choices.trailing_zeros() as usize;
            let bit = 1u64 << v;
            choices ^= bit;
            self.used += 1;
            let next_drift = drift + u64::from((remaining & (bit - 1)).count_ones());
            self.ranks[v] = self.order.len();
            self.order.push(v);
            let lower = self.movement * next_drift
                + self.crossing * self.terms.iter().map(|q| q.bound(&self.ranks)).sum::<u64>();
            if lower < self.upper {
                if remaining == bit {
                    self.upper = lower;
                    self.winner.clone_from(&self.order);
                } else {
                    self.visit(remaining ^ bit, next_drift, lower);
                }
            }
            self.order.pop();
            self.ranks[v] = usize::MAX;
        }
    }
}
fn circle(g: &Graph, q: &[Quartet], cross: u64, movement: u64, budget: usize) -> Answer {
    let n = g.nodes.len();
    let mut winner: Vec<_> = (0..n).collect();
    let cost = |order: &[usize]| {
        let (a, b) = circle_metrics(q, order);
        cross * a + movement * b
    };
    let floor = q
        .iter()
        .map(|t| t.prices.into_iter().min().unwrap())
        .sum::<u64>()
        * cross;
    let mut upper = cost(&winner);
    if upper > floor {
        for seed in
            std::iter::once(depth_first(g)).chain(super::orders(g).into_iter().map(|(_, o)| o))
        {
            let next = cost(&seed);
            if next < upper {
                winner = seed;
                upper = next;
            }
            if upper == floor {
                break;
            }
        }
    }
    let limit = budget.min(8_000_000 / (1 + q.len()));
    let mut search = CircleSearch {
        terms: q,
        crossing: cross,
        movement,
        order: vec![],
        ranks: vec![usize::MAX; n],
        winner,
        upper,
        open: u64::MAX,
        limit,
        used: 0,
    };
    if upper > floor && budget > 0 {
        search.visit(u64::MAX >> (64 - n), 0, floor);
    }
    let lower = if upper == floor || budget == 0 {
        floor
    } else {
        search.open.min(search.upper)
    };
    Answer {
        order: search.winner,
        lower,
        method: if search.used == 0 {
            "quartet-floor"
        } else {
            "quartet-search"
        },
        work: Work {
            quartets: q.len(),
            prefix_evaluations: search.used,
            prefix_budget: limit,
            ..Work::default()
        },
    }
}

fn matrix_metrics(g: &Graph, order: &[usize]) -> (u64, u64, u64) {
    let row = positions(order);
    let span = g
        .links
        .iter()
        .map(|e| u64::from(e.value) * row[e.a].abs_diff(row[e.b]) as u64)
        .sum();
    let mut gap = 0;
    for (i, v) in g.nodes.iter().enumerate() {
        if let Some(group) = &v.group {
            for (j, w) in g.nodes[..i].iter().enumerate() {
                if w.group.as_ref() == Some(group) {
                    gap += row[i].abs_diff(row[j]) as u64 - 1;
                }
            }
        }
    }
    (span, gap, inversions(order))
}
struct Components {
    owner: Vec<usize>,
    members: Vec<Vec<usize>>,
    counts: Vec<u64>,
}
impl Components {
    fn new(n: usize) -> Self {
        Self {
            owner: (0..n).collect(),
            members: (0..n).map(|v| vec![v]).collect(),
            counts: vec![0; n],
        }
    }
    fn add(&mut self, a: usize, b: usize) {
        let mut root = self.owner[a];
        let mut other = self.owner[b];
        if root != other {
            if self.members[root].len() < self.members[other].len() {
                std::mem::swap(&mut root, &mut other);
            }
            let block = std::mem::take(&mut self.members[other]);
            for &v in &block {
                self.owner[v] = root;
            }
            self.members[root].extend(block);
            self.counts[root] += self.counts[other];
            self.counts[other] = 0;
        }
        self.counts[root] += 1;
    }
    fn floor(&self) -> u64 {
        self.members
            .iter()
            .zip(&self.counts)
            .map(|(vs, &pairs)| {
                let k = vs.len() as u64;
                // Every edge pays at least one. In a complete component, each
                // triple contributes an additional separating vertex.
                if k >= 3 && pairs == k * (k - 1) / 2 {
                    pairs + k * (k - 1) * (k - 2) / 6
                } else {
                    pairs
                }
            })
            .sum()
    }
}
/// Changing two rows only affects pairs incident to them. For a reversed
/// authored pair the inversion count falls by one plus twice the number
/// of intervening rows whose authored indices are also between the endpoints.
fn swap_price(
    order: &[usize],
    weights: &[Vec<u64>],
    movement: u64,
    a: usize,
    b: usize,
    price: u64,
) -> u64 {
    let (u, v) = (order[a], order[b]);
    let mut delta = 0i64;
    let mut flip = 1;
    for (r, &w) in order.iter().enumerate() {
        if r == a || r == b {
            continue;
        }
        let distance = b.abs_diff(r) as i64 - a.abs_diff(r) as i64;
        delta += distance * (weights[u][w] as i64 - weights[v][w] as i64);
        if a < r && r < b && u.min(v) < w && w < u.max(v) {
            flip += 2;
        }
    }
    delta += if u < v { flip } else { -flip } * movement as i64;
    (price as i64 + delta) as u64
}

fn matrix(g: &Graph, span: u64, group: u64, movement: u64, budget: usize) -> Answer {
    let n = g.nodes.len();
    let mut weights = vec![vec![0u64; n]; n];
    for e in &g.links {
        if e.a != e.b {
            weights[e.a][e.b] += u64::from(e.value) * span;
            weights[e.b][e.a] += u64::from(e.value) * span;
        }
    }
    let mut offset = 0;
    let mut layers = BTreeMap::<Reverse<u64>, Vec<(usize, usize)>>::new();
    for i in 0..n {
        for j in 0..i {
            if g.nodes[i].group.is_some() && g.nodes[i].group == g.nodes[j].group {
                weights[i][j] += group;
                weights[j][i] += group;
                offset += group;
            }
            if weights[i][j] > 0 {
                layers
                    .entry(Reverse(weights[i][j]))
                    .or_default()
                    .push((j, i));
            }
        }
    }
    let mut blocks = Components::new(n);
    let mut bound = 0;
    let mut levels = layers.iter().peekable();
    while let Some((&Reverse(height), edges)) = levels.next() {
        for &(a, b) in edges {
            blocks.add(a, b);
        }
        let next = levels.peek().map_or(0, |(level, _)| level.0);
        bound += (height - next) * blocks.floor();
    }
    let mut lower = bound - offset;
    let mut winner: Vec<_> = (0..n).collect();
    let cost = |order: &[usize]| {
        let (a, b, c) = matrix_metrics(g, order);
        span * a + group * b + movement * c
    };
    let mut upper = cost(&winner);
    let mut work = Work {
        thresholds: layers.len(),
        ..Work::default()
    };
    let mut method = "matrix-thresholds";
    if upper > lower {
        let nested = blocks.members.into_iter().flatten().collect();
        for order in [nested, depth_first(g)] {
            let val = cost(&order);
            if val < upper {
                winner = order;
                upper = val;
            }
        }
    }
    if upper > lower && n <= MAX_DP_NODES {
        let cuts = subset_cuts(&weights);
        let (order, table, transitions) = subset_order(n, &cuts, |mask, v| {
            u64::from(((mask >> v) >> 1).count_ones()) * movement
        })
        .expect("bounded nonnegative matrix has a minimizing predecessor");
        work.subset_states = table.len();
        work.subset_transitions = transitions;
        lower = table[table.len() - 1] - offset;
        winner = order;
        method = "matrix-subset";
    }
    if upper > lower && n > MAX_DP_NODES {
        let limit = budget.min(8_000_000 / n);
        while work.swap_evaluations < limit {
            let mut best = upper;
            let mut swap = None;
            'sweep: for a in 0..n {
                for b in a + 1..n {
                    if work.swap_evaluations == limit {
                        break 'sweep;
                    }
                    let value = swap_price(&winner, &weights, movement, a, b, upper);
                    work.swap_evaluations += 1;
                    if value < best {
                        best = value;
                        swap = Some((a, b));
                    }
                }
            }
            if let Some((a, b)) = swap {
                winner.swap(a, b);
                upper = best;
            } else {
                break;
            }
            if upper == lower {
                break;
            }
        }
    }
    Answer {
        order: winner,
        lower,
        method,
        work,
    }
}

pub fn solve_json(bytes: &[u8]) -> Result<Value, String> {
    solve_layout(bytes)
        .map(|(geometry, _, _)| geometry)
        .map_err(String::from)
}

pub(crate) fn solve_layout(bytes: &[u8]) -> Result<LayoutResult<Value>, crate::Refusal> {
    crate::solve_kernel_json::<Wire>(bytes)
}

impl LayoutKernel for Wire {
    type Geometry = Value;
    type Error = crate::Refusal;

    fn layout(self) -> Result<LayoutResult<Value>, Self::Error> {
        let w = self;
        let kind = match w.kind.as_str() {
            "arc-optimal" => Kind::Arc,
            "chord-optimal" => Kind::Chord,
            "radial-optimal" => Kind::Radial,
            "matrix-optimal" => Kind::Matrix,
            _ => return Err("unknown ordered layout".into()),
        };
        if w.search_budget > 100_000 {
            return Err("searchBudget must be in 0..100000".into());
        }
        let p = w.costs.unwrap_or_else(|| {
            if kind == Kind::Matrix {
                Prices {
                    shorten_links: Some(1),
                    ..Prices::default()
                }
            } else {
                Prices {
                    avoid_crossings: Some(1),
                    ..Prices::default()
                }
            }
        });
        if (kind == Kind::Matrix && p.avoid_crossings.is_some())
            || (kind != Kind::Matrix
                && (p.shorten_links.is_some() || p.keep_groups_together.is_some()))
        {
            return Err("unsupported price for this ordered chart".into());
        }
        let input = Input {
            kind,
            nodes: w.nodes,
            edges: w.edges,
            goals: Goals::default(),
            intent: None,
            branch_placement: None,
            orientation: None,
            edge_style: None,
            pad_angle: None,
            group_width: None,
            tiling: None,
        };
        let graph = Graph::from_input(&input)?;
        let n = graph.nodes.len();
        let authored: Vec<_> = (0..n).collect();
        let movement = p.keep_order.unwrap_or(0);
        let (answer, metrics, authored_metrics, upper, costs) = if kind == Kind::Matrix {
            let span = p.shorten_links.unwrap_or(0);
            let group = p.keep_groups_together.unwrap_or(0);
            let a = matrix(&graph, span, group, movement, w.search_budget);
            let scores = |order: &[usize]| {
                let (s, g, i) = matrix_metrics(&graph, order);
                (
                    json!({"shortenLinks":s,"keepGroupsTogether":g,"keepOrder":i}),
                    s * span + g * group + i * movement,
                )
            };
            let (m, u) = scores(&a.order);
            (
                a,
                m,
                scores(&authored).0,
                u,
                json!({"shortenLinks":span,"keepGroupsTogether":group,"keepOrder":movement}),
            )
        } else {
            let cross = p.avoid_crossings.unwrap_or(0);
            let scores = |order: &[usize]| {
                let x = sweep_crossings(&graph, kind, order);
                let i = inversions(order);
                (
                    json!({"avoidCrossings":x,"keepOrder":i}),
                    x * cross + i * movement,
                )
            };
            let quick = if scores(&authored).1 == 0 {
                Some(authored.clone())
            } else if movement == 0 {
                let dfs = depth_first(&graph);
                (sweep_crossings(&graph, kind, &dfs) == 0).then_some(dfs)
            } else {
                None
            };
            let a = match quick {
                Some(order) => Answer {
                    order,
                    lower: 0,
                    method: "clear-order",
                    work: Work::default(),
                },
                None => circle(
                    &graph,
                    &quartets(&graph, kind),
                    cross,
                    movement,
                    w.search_budget,
                ),
            };
            let (m, u) = scores(&a.order);
            (
                a,
                m,
                scores(&authored).0,
                u,
                json!({"avoidCrossings":cross,"keepOrder":movement}),
            )
        };
        let (answer, invariants, telemetry) = finish(answer, |a| {
            let errors = crate::permutation_errors(a.order.iter().copied(), n);
            let iterations = a.work.subset_transitions as usize
                + a.work.prefix_evaluations
                + a.work.swap_evaluations;
            (errors, Some(upper.into()), a.lower.into(), iterations)
        });
        let mut out = json!({"kind":w.kind,"version":1,"method":answer.method,"costs":costs,"metrics":metrics,
        "authoredMetrics":authored_metrics,"order":answer.order.iter().map(|&i|&graph.nodes[i].id).collect::<Vec<_>>(),
        "lowerBound":answer.lower,"upperBound":upper,"gap":upper-answer.lower,"optimal":answer.lower==upper,"work":answer.work});
        if w.include_scene {
            out["scene"] = json!(Geometry::build(&graph, kind, answer.order).scene(&graph));
            out["authoredScene"] = json!(Geometry::build(&graph, kind, authored).scene(&graph));
        }
        Ok((out, invariants, telemetry))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::goals::Goal;

    #[test]
    fn four_endpoint_bounds_and_sweep_agree_with_rendered_family_measures() {
        for kind in [Kind::Arc, Kind::Radial, Kind::Chord, Kind::Matrix] {
            let input = Input {
                kind,
                nodes: (0..5)
                    .map(|i| Node {
                        id: i.to_string(),
                        label: None,
                        group: Some((i % 2).to_string()),
                        parent: None,
                        value: None,
                    })
                    .collect(),
                edges: [
                    (0, 2),
                    (1, 3),
                    (2, 0),
                    (0, 3),
                    (1, 2),
                    (0, 1),
                    (2, 3),
                    (3, 4),
                    (4, 4),
                ]
                .iter()
                .enumerate()
                .map(|(i, &(a, b))| WireEdge {
                    id: i.to_string(),
                    source: a.to_string(),
                    target: b.to_string(),
                    value: 1 + i as u32,
                })
                .collect(),
                goals: Goals::default(),
                intent: None,
                branch_placement: None,
                orientation: None,
                edge_style: None,
                pad_angle: None,
                group_width: None,
                tiling: None,
            };
            let g = Graph::from_input(&input).unwrap();
            let q = quartets(&g, kind);
            let mut blocks = vec![(0..5).collect::<Vec<_>>()];
            loop {
                let order = &blocks[0];
                let geometry = Geometry::build(&g, kind, order.clone());
                let m = super::super::measure::score(
                    kind,
                    &g,
                    &geometry,
                    &geometry.marks,
                    &super::super::measure::rules(kind),
                );
                if kind == Kind::Matrix {
                    let (l, gap, k) = matrix_metrics(&g, order);
                    assert_eq!(
                        (l, gap, k),
                        (
                            m[&Goal::ShortenLinks],
                            m[&Goal::KeepGroupsTogether],
                            m[&Goal::KeepOrder]
                        )
                    );
                } else {
                    let full = m[&Goal::AvoidCrossings];
                    assert_eq!(full, sweep_crossings(&g, kind, order));
                    assert_eq!((full, m[&Goal::KeepOrder]), circle_metrics(&q, order));
                    let mut rows = vec![usize::MAX; 5];
                    for (rank, &v) in order.iter().enumerate() {
                        let before = q.iter().map(|t| t.bound(&rows)).sum::<u64>();
                        rows[v] = rank;
                        let after = q.iter().map(|t| t.bound(&rows)).sum::<u64>();
                        assert!(before <= after && after <= full);
                    }
                }
                if !crate::search::advance(&mut blocks) {
                    break;
                }
            }
        }
    }
}
