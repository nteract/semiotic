//! Exact or bounded ordering of layers in straight-line, proper DAG drawings.
use crate::flow_scene::FlowGeometry;
use crate::graph::{indexed_edges, layer_blocks};
use crate::{Edge, Kind, Node, Priority, Request, MAX_TERM_VISITS};
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use semiotic_chart_core::object::{object, objects};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};

#[derive(Copy, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase", default)]
struct Costs {
    #[serde(deserialize_with = "price")]
    avoid_crossings: u64,
    #[serde(deserialize_with = "price")]
    protect_heavy_links: u64,
    #[serde(deserialize_with = "price")]
    keep_order: u64,
}
fn price<'de, D: serde::Deserializer<'de>>(d: D) -> Result<u64, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Price {
        Flag(bool),
        Units(u64),
    }
    match Price::deserialize(d)? {
        Price::Flag(b) => Ok(b.into()),
        Price::Units(x) if x <= 1000 => Ok(x),
        _ => Err(serde::de::Error::custom(
            "prices must be booleans or integers in 0..1000",
        )),
    }
}
fn defaults() -> Costs {
    Costs {
        avoid_crossings: 1,
        ..Costs::default()
    }
}
fn default_budget() -> usize {
    100_000
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    kind: String,
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Node>,
    #[serde(deserialize_with = "objects")]
    edges: Vec<Edge>,
    #[serde(default)]
    fixed_layers: Vec<usize>,
    #[serde(default = "defaults", deserialize_with = "object")]
    costs: Costs,
    #[serde(default = "default_budget")]
    search_budget: usize,
    #[serde(default)]
    include_scene: bool,
}

#[derive(Clone, Copy)]
struct Crossing {
    a: usize,
    b: usize,
    c: usize,
    d: usize,
    flow: u64,
    price: u64,
}
impl Crossing {
    fn crosses(&self, rows: &[usize]) -> bool {
        (rows[self.a] < rows[self.b]) != (rows[self.c] < rows[self.d])
    }
}
#[derive(Clone, Copy, Default, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Metrics {
    crossings: u64,
    crossing_flow: u64,
    reversed_pairs: u64,
}
impl Costs {
    fn total(self, m: &Metrics) -> u64 {
        m.crossings * self.avoid_crossings
            + m.crossing_flow * self.protect_heavy_links
            + m.reversed_pairs * self.keep_order
    }
}
fn rows(order: &[Vec<usize>], n: usize) -> Vec<usize> {
    let mut r = vec![0; n];
    for col in order {
        put_rows(&mut r, col)
    }
    r
}
fn put_rows(r: &mut [usize], col: &[usize]) {
    for (i, &v) in col.iter().enumerate() {
        r[v] = i;
    }
}
fn inversions(vs: &[usize]) -> u64 {
    vs.iter()
        .enumerate()
        .map(|(i, v)| vs[..i].iter().filter(|u| *u > v).count() as u64)
        .sum()
}
fn metrics(order: &[Vec<usize>], r: &[usize], strips: &[Vec<Crossing>]) -> Metrics {
    let mut m = Metrics {
        reversed_pairs: order.iter().map(|col| inversions(col)).sum(),
        ..Metrics::default()
    };
    for term in strips.iter().flatten().filter(|t| t.crosses(r)) {
        m.crossings += 1;
        m.crossing_flow += term.flow;
    }
    m
}
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Work {
    link_pairs: usize,
    preference_components: usize,
    subset_states: usize,
    subset_transitions: usize,
    segment_orders: usize,
    column_states: usize,
    column_transitions: usize,
    exact_component_limit: usize,
}
type Prices = Vec<Vec<u64>>;

// The strict cheaper-orientation graph. Ties create no dependency. Concatenating
// strongly connected components in topological order realizes every intercomponent minimum.
fn components(p: &Prices) -> Vec<Vec<usize>> {
    fn visit(v: usize, p: &Prices, rev: bool, seen: &mut [bool], out: &mut Vec<usize>) {
        if seen[v] {
            return;
        }
        seen[v] = true;
        for u in 0..p.len() {
            if (if rev {
                p[u][v] < p[v][u]
            } else {
                p[v][u] < p[u][v]
            }) && !seen[u]
            {
                visit(u, p, rev, seen, out);
            }
        }
        out.push(v)
    }
    let mut seen = vec![false; p.len()];
    let mut end = vec![];
    for v in (0..p.len()).rev() {
        visit(v, p, false, &mut seen, &mut end)
    }
    seen.fill(false);
    let mut blocks = vec![];
    for v in end.into_iter().rev() {
        if !seen[v] {
            let mut block = vec![];
            visit(v, p, true, &mut seen, &mut block);
            block.sort_unstable();
            blocks.push(block);
        }
    }
    blocks
}
fn pair_floor(p: &Prices, vs: &[usize]) -> u64 {
    vs.iter()
        .enumerate()
        .map(|(i, &a)| vs[..i].iter().map(|&b| p[a][b].min(p[b][a])).sum::<u64>())
        .sum()
}
fn pair_price(p: &Prices, vs: &[usize]) -> u64 {
    vs.iter()
        .enumerate()
        .map(|(i, &v)| vs[..i].iter().map(|&u| p[u][v]).sum::<u64>())
        .sum()
}

fn insertion(p: &Prices, vs: &[usize]) -> Vec<usize> {
    let mut out: Vec<usize> = vec![];
    for &v in vs {
        // Price of inserting v at the beginning. Passing one neighbor
        // replaces just one oriented pair cost.
        let mut price: u64 = out.iter().map(|&u| p[v][u]).sum();
        let mut best = (price, 0);
        for (i, &u) in out.iter().enumerate() {
            price = price - p[v][u] + p[u][v];
            if price <= best.0 {
                best = (price, i + 1);
            }
        }
        out.insert(best.1, v);
    }
    out
}
fn predecessor_sums(p: &Prices, vs: &[usize], part: &[usize]) -> Vec<Vec<u64>> {
    vs.iter()
        .map(|&v| {
            let mut sums = vec![0; 1 << part.len()];
            for s in 1..sums.len() {
                sums[s] = sums[s & (s - 1)] + p[part[s.trailing_zeros() as usize]][v];
            }
            sums
        })
        .collect()
}
fn subset(p: &Prices, vs: &[usize]) -> (Vec<usize>, u64) {
    let n = vs.len();
    let k = n / 2;
    let lo = predecessor_sums(p, vs, &vs[..k]);
    let hi = predecessor_sums(p, vs, &vs[k..]);
    let mut dp = vec![0; 1 << n];
    let mut last = vec![0u8; 1 << n];
    for s in 1..dp.len() {
        let mut bits = s;
        let mut best = u64::MAX;
        while bits != 0 {
            let v = bits.trailing_zeros() as usize;
            bits &= bits - 1;
            let prev = s ^ (1 << v);
            let cost = dp[prev] + lo[v][prev & ((1 << k) - 1)] + hi[v][prev >> k];
            if cost <= best {
                best = cost;
                last[s] = v as u8;
            }
        }
        dp[s] = best;
    }
    let mut mask = dp.len() - 1;
    let best = dp[mask];
    let mut order = vec![];
    while mask > 0 {
        let j = last[mask] as usize;
        order.push(vs[j]);
        mask ^= 1 << j;
    }
    order.reverse();
    (order, best)
}

const COMPONENT_LIMIT: usize = 18;
fn solve_preferences(p: &Prices, budget: &mut usize, w: &mut Work) -> (Vec<usize>, u64) {
    let nodes: Vec<_> = (0..p.len()).collect();
    let mut lower = pair_floor(p, &nodes);
    let mut result = vec![];
    for s in components(p) {
        w.preference_components += 1;
        let n = s.len();
        let steps = if n <= COMPONENT_LIMIT {
            n * (1 << (n - 1))
        } else {
            usize::MAX
        };
        if n == 1 {
            result.extend(s)
        } else if steps <= *budget {
            *budget -= steps;
            w.subset_states += 1 << n;
            w.subset_transitions += steps;
            let (x, score) = subset(p, &s);
            lower += score - pair_floor(p, &s);
            result.extend(x)
        } else {
            let mut x = insertion(p, &s);
            if pair_price(p, &s) <= pair_price(p, &x) {
                x = s;
            }
            result.extend(x);
        }
    }
    (result, lower)
}
fn preferences(
    i: usize,
    blocks: &[Vec<usize>],
    auth: &[usize],
    r: &[usize],
    strips: &[Vec<Crossing>],
    fixed: &[bool],
    c: Costs,
) -> Prices {
    let n = blocks[i].len();
    let mut p = vec![vec![0; n]; n];
    for (a, row) in p.iter_mut().enumerate() {
        for cell in &mut row[..a] {
            *cell = c.keep_order;
        }
    }
    let mut add = |u: usize, v: usize, up: bool, price: u64| {
        let (a, b) = if up {
            (auth[v], auth[u])
        } else {
            (auth[u], auth[v])
        };
        p[a][b] += price;
    };
    if i > 0 && fixed[i - 1] {
        for t in &strips[i - 1] {
            add(t.c, t.d, r[t.a] < r[t.b], t.price)
        }
    }
    if i + 1 < blocks.len() && fixed[i + 1] {
        for t in &strips[i] {
            add(t.a, t.b, r[t.c] < r[t.d], t.price)
        }
    }
    p
}
fn butterfly_floor(terms: &[Crossing]) -> u64 {
    let mut vote = BTreeMap::new();
    for t in terms {
        let pair = (t.a.min(t.b), t.a.max(t.b), t.c.min(t.d), t.c.max(t.d));
        let weights = vote.entry(pair).or_insert([0; 2]);
        weights[((t.a < t.b) != (t.c < t.d)) as usize] += t.price;
    }
    vote.values().map(|w| w[0].min(w[1])).sum()
}
fn arrangements(v: &mut [usize], i: usize, out: &mut Vec<Vec<usize>>) {
    if i == v.len() {
        out.push(v.to_vec());
        return;
    }
    for j in i..v.len() {
        v.swap(i, j);
        arrangements(v, i + 1, out);
        v.swap(i, j);
    }
}

// The score is a chain of per-column charges and neighbor-column charges.
// One cheapest prefix per final column order suffices.
fn chain(
    blocks: &[Vec<usize>],
    fixed: &[bool],
    strips: &[Vec<Crossing>],
    n: usize,
    c: Costs,
    budget: usize,
    w: &mut Work,
) -> Option<(Vec<Vec<usize>>, u64)> {
    let mut sizes = vec![];
    for (vs, &pin) in blocks.iter().zip(fixed) {
        let mut k = 1usize;
        if !pin {
            for i in 2..=vs.len() {
                k = k.checked_mul(i)?;
                if k > budget.min(5040) {
                    return None;
                }
            }
        }
        sizes.push(k)
    }
    let steps = sizes
        .windows(2)
        .try_fold(sizes[0], |sum, p| sum.checked_add(p[0].checked_mul(p[1])?))?;
    let visits = sizes
        .windows(2)
        .zip(strips)
        .try_fold(0usize, |sum, (p, t)| {
            sum.checked_add(p[0].checked_mul(p[1])?.checked_mul(1 + t.len())?)
        })?;
    if steps > budget || visits > MAX_TERM_VISITS {
        return None;
    }
    let states: Vec<_> = blocks
        .iter()
        .zip(fixed)
        .map(|(col, &pin)| {
            if pin {
                vec![col.clone()]
            } else {
                let mut orders = vec![];
                arrangements(&mut col.clone(), 0, &mut orders);
                orders
            }
        })
        .collect();
    let mut prev: Vec<_> = states[0]
        .iter()
        .map(|o| c.keep_order * inversions(o))
        .collect();
    let mut back = vec![];
    let mut r = vec![0; n];
    for i in 1..blocks.len() {
        let mut row = vec![u64::MAX; sizes[i]];
        let mut parent = vec![0; sizes[i]];
        for (j, col) in states[i].iter().enumerate() {
            put_rows(&mut r, col);
            let own = c.keep_order * inversions(col);
            for (k, left) in states[i - 1].iter().enumerate() {
                put_rows(&mut r, left);
                let cost = prev[k]
                    + own
                    + strips[i - 1]
                        .iter()
                        .filter(|t| t.crosses(&r))
                        .map(|t| t.price)
                        .sum::<u64>();
                if cost < row[j] {
                    row[j] = cost;
                    parent[j] = k;
                }
            }
        }
        back.push(parent);
        prev = row;
    }
    let (mut state, &best) = prev.iter().enumerate().min_by_key(|&(_, v)| v)?;
    let mut order = vec![];
    for i in (0..states.len()).rev() {
        order.push(states[i][state].clone());
        if i > 0 {
            state = back[i - 1][state];
        }
    }
    order.reverse();
    w.column_states = sizes.iter().sum();
    w.column_transitions = steps;
    Some((order, best))
}

#[derive(Clone, Copy)]
struct SegmentPair {
    nodes: [usize; 4],
    at_left: [i64; 4],
    at_right: [i64; 4],
    flow: u64,
}
impl SegmentPair {
    fn new(a: usize, b: usize, c: usize, d: usize, layer: &[usize], flow: u64) -> Option<Self> {
        if a == c || a == d || b == c || b == d {
            return None;
        }
        let (x, y, z, w) = (
            layer[a] as i64,
            layer[b] as i64,
            layer[c] as i64,
            layer[d] as i64,
        );
        let (l, r) = (x.max(z), y.min(w));
        if l >= r {
            return None;
        }
        let coefficients = |t: i64| {
            [
                (y - t) * (w - z),
                (t - x) * (w - z),
                -(w - t) * (y - x),
                -(t - z) * (y - x),
            ]
        };
        Some(Self {
            nodes: [a, b, c, d],
            at_left: coefficients(l),
            at_right: coefficients(r),
            flow,
        })
    }
    fn crosses(&self, row: &[usize]) -> bool {
        let diff = |co: &[i64; 4]| {
            co.iter()
                .zip(self.nodes)
                .map(|(&c, v)| c * row[v] as i64)
                .sum::<i64>()
        };
        diff(&self.at_left).signum() * diff(&self.at_right).signum() < 0
    }
}
fn segment_metrics(segments: &[SegmentPair], order: &[Vec<usize>], n: usize) -> Metrics {
    let row = rows(order, n);
    let mut m = Metrics {
        reversed_pairs: order.iter().map(|v| inversions(v)).sum(),
        ..Metrics::default()
    };
    for s in segments.iter().filter(|s| s.crosses(&row)) {
        m.crossings += 1;
        m.crossing_flow += s.flow;
    }
    m
}
fn next_order(v: &mut [usize]) -> bool {
    let Some(i) = (1..v.len()).rfind(|&i| v[i - 1] < v[i]) else {
        v.reverse();
        return false;
    };
    let j = (i..v.len()).rfind(|&j| v[j] > v[i - 1]).unwrap();
    v.swap(i - 1, j);
    v[i..].reverse();
    true
}

fn solve_segments(
    r: &Request,
    ctx: &InputSettings<'_>,
    ends: &[(usize, usize)],
    layer: &[usize],
) -> Solution {
    let InputSettings {
        blocks,
        fixed,
        costs: c,
        budget,
    } = *ctx;
    let n = r.nodes.len();
    let mut terms = vec![];
    for (i, &(a, b)) in ends.iter().enumerate() {
        for (j, &(u, v)) in ends[..i].iter().enumerate() {
            if let Some(s) = SegmentPair::new(
                a,
                b,
                u,
                v,
                layer,
                r.edges[i].value.min(r.edges[j].value).into(),
            ) {
                terms.push(s)
            }
        }
    }
    let auth = rows(blocks, n);
    let authored = segment_metrics(&terms, blocks, n);
    let mut lower = terms
        .iter()
        .filter(|s| s.nodes.iter().all(|&v| fixed[layer[v]]) && s.crosses(&auth))
        .map(|s| c.avoid_crossings + c.protect_heavy_links * s.flow)
        .sum::<u64>();
    let mut order = blocks.to_vec();
    let mut best = order.clone();
    let mut upper = c.total(&authored);
    let mut score = authored;
    let mut checked = 0;
    let mut exhaustive = false;
    let terms_per_order = 1 + terms.len() + blocks.iter().map(|b| b.len() * b.len()).sum::<usize>();
    let allowance = budget.min(MAX_TERM_VISITS / terms_per_order);
    while upper > lower {
        if !(0..order.len())
            .rev()
            .any(|i| !fixed[i] && next_order(&mut order[i]))
        {
            exhaustive = true;
            lower = upper;
            break;
        }
        if checked == allowance {
            break;
        }
        checked += 1;
        let s = segment_metrics(&terms, &order, n);
        let price = c.total(&s);
        if price < upper {
            best = order.clone();
            upper = price;
            score = s;
        }
    }
    Solution {
        order: best,
        score,
        authored,
        upper,
        lower,
        method: if exhaustive {
            "segment-enumeration"
        } else {
            "segment-bound"
        },
        work: Work {
            link_pairs: terms.len(),
            segment_orders: checked,
            ..Work::default()
        },
    }
}
struct InputSettings<'a> {
    blocks: &'a [Vec<usize>],
    fixed: &'a [bool],
    costs: Costs,
    budget: usize,
}
struct Solution {
    order: Vec<Vec<usize>>,
    score: Metrics,
    authored: Metrics,
    upper: u64,
    lower: u64,
    method: &'static str,
    work: Work,
}
fn solve_proper(
    r: &Request,
    ctx: &InputSettings<'_>,
    ends: &[(usize, usize)],
    layer: &[usize],
) -> Solution {
    let InputSettings {
        blocks,
        fixed,
        costs: c,
        budget,
    } = *ctx;
    let n = r.nodes.len();
    let levels = blocks.len();
    let mut strips = vec![vec![]; levels - 1];
    for (i, &(a, c0)) in ends.iter().enumerate() {
        for (j, &(b, d)) in ends[..i].iter().enumerate() {
            if layer[a] == layer[b] && a != b && c0 != d {
                let flow = u64::from(r.edges[i].value.min(r.edges[j].value));
                strips[layer[a]].push(Crossing {
                    a,
                    b,
                    c: c0,
                    d,
                    flow,
                    price: c.avoid_crossings + c.protect_heavy_links * flow,
                });
            }
        }
    }
    let auth = rows(blocks, n);
    let authored = metrics(blocks, &auth, &strips);
    let mut order = blocks.to_vec();
    let mut work = Work {
        link_pairs: strips.iter().map(Vec::len).sum(),
        exact_component_limit: COMPONENT_LIMIT,
        ..Work::default()
    };
    let mut budget = budget;
    let mut lower = 0;
    for (i, t) in strips.iter().enumerate() {
        lower += match (fixed[i], fixed[i + 1]) {
            (true, true) => t.iter().filter(|q| q.crosses(&auth)).map(|q| q.price).sum(),
            (false, false) => butterfly_floor(t),
            _ => 0,
        };
    }
    for (i, pin) in fixed.iter().enumerate() {
        if !pin {
            let p = preferences(i, blocks, &auth, &auth, &strips, fixed, c);
            let (vs, floor) = solve_preferences(&p, &mut budget, &mut work);
            lower += floor;
            order[i] = vs.iter().map(|&j| blocks[i][j]).collect();
        }
    }
    let mut upper = c.total(&metrics(&order, &rows(&order, n), &strips));
    if c.total(&authored) <= upper {
        upper = c.total(&authored);
        order = blocks.to_vec();
    }
    let mut method = if work.subset_transitions == 0 {
        "pair-preferences"
    } else {
        "preference-subsets"
    };
    if lower < upper {
        if let Some((o, exact)) = chain(blocks, fixed, &strips, n, c, budget, &mut work) {
            order = o;
            lower = exact;
            upper = exact;
            method = "column-dp";
        } else {
            // Two deterministic sweeps supply a witness even when neighboring wide columns are free.
            // Each step prices both current neighbors and accepts a strict reduction.
            let movable = vec![true; levels];
            let mut current = rows(&order, n);
            let sweeps = (0..levels).chain((0..levels).rev());
            for i in sweeps {
                if !fixed[i] {
                    let p = preferences(i, blocks, &auth, &current, &strips, &movable, c);
                    let (vs, _) = solve_preferences(&p, &mut budget, &mut work);
                    let before: Vec<_> = order[i].iter().map(|&j| auth[j]).collect();
                    if pair_price(&p, &vs) < pair_price(&p, &before) {
                        order[i] = vs.iter().map(|&j| blocks[i][j]).collect();
                        put_rows(&mut current, &order[i]);
                    }
                }
            }
            upper = c.total(&metrics(&order, &current, &strips));
            method = "bounded-sweeps";
        }
    }
    let row = rows(&order, n);
    let score = metrics(&order, &row, &strips);
    Solution {
        order,
        score,
        authored,
        upper,
        lower,
        method,
        work,
    }
}
pub fn solve_json(bytes: &[u8]) -> Result<Value, String> {
    solve_layout(bytes).map(|(geometry, _, _)| geometry)
}

pub(crate) fn solve_layout(bytes: &[u8]) -> Result<LayoutResult<Value>, String> {
    crate::solve_kernel_json::<Input>(bytes)
}

impl LayoutKernel for Input {
    type Geometry = Value;
    type Error = String;

    fn layout(self) -> Result<LayoutResult<Value>, String> {
        let input = self;
        if !matches!(input.kind.as_str(), "dag-optimal" | "sankey-optimal")
            || input.search_budget > 1_000_000
        {
            return Err("expected dag-optimal with searchBudget in 0..1000000".into());
        }
        let scene_kind = if input.kind == "sankey-optimal" {
            "sankey"
        } else {
            "dag"
        };
        let r = Request {
            version: 1,
            kind: Kind::Dag,
            nodes: input.nodes,
            edges: input.edges,
            priority: Priority::default(),
            overflow_side: None,
            overflow_gap: None,
            budget: 1,
        };
        let ends = indexed_edges(&r)?;
        let (layer, columns) = layer_blocks(&r, &ends, false)?;
        let blocks = &columns;
        let n = r.nodes.len();
        let levels = blocks.len();
        let c = input.costs;
        let pins: HashSet<_> = input.fixed_layers.iter().copied().collect();
        if pins.len() != input.fixed_layers.len() || pins.iter().any(|&x| x >= levels) {
            return Err("fixedLayers must contain unique existing layer indices".into());
        }
        let fixed: Vec<_> = blocks
            .iter()
            .enumerate()
            .map(|(i, v)| pins.contains(&i) || v.len() == 1)
            .collect();
        let ctx = InputSettings {
            blocks,
            fixed: &fixed,
            costs: c,
            budget: input.search_budget,
        };
        let proper = ends.iter().all(|&(a, b)| layer[b] == layer[a] + 1);
        let solution = if proper {
            solve_proper(&r, &ctx, &ends, &layer)
        } else if scene_kind == "dag" {
            solve_segments(&r, &ctx, &ends, &layer)
        } else {
            return Err("sankey-optimal requires adjacent-layer links".into());
        };
        let Solution {
            order,
            score,
            authored,
            upper,
            lower,
            method,
            work,
        } = solution;
        let row = rows(&order, n);
        let auth = rows(blocks, n);
        let names = |o: &[Vec<usize>]| {
            o.iter()
                .map(|v| v.iter().map(|&i| &r.nodes[i].id).collect::<Vec<_>>())
                .collect::<Vec<_>>()
        };
        let mut out = json!({"kind":input.kind,"version":1,"order":names(&order),"authoredOrder":names(blocks),"fixedLayers":input.fixed_layers,
        "costs":c,"metrics":score,"authoredMetrics":authored,"upperBound":upper,"lowerBound":lower,"gap":upper-lower,"optimal":upper==lower,"method":method,"work":work});
        if input.include_scene {
            let geo = FlowGeometry::new(&r, blocks);
            let height = blocks.iter().map(Vec::len).max().unwrap();
            out["scene"] = geo.scene(&r, &row, height, scene_kind, None);
            out["authoredScene"] = geo.scene(&r, &auth, height, scene_kind, None);
        }
        Ok(finish(out, |_| {
            let mut errors = crate::permutation_errors(order.iter().flatten().copied(), n);
            for (i, block) in order.iter().enumerate() {
                errors += block.iter().filter(|&&v| layer.get(v) != Some(&i)).count();
                errors += usize::from(fixed[i] && block != &blocks[i]);
            }
            let iterations =
                work.subset_transitions + work.column_transitions + work.segment_orders;
            (errors, Some(upper.into()), lower.into(), iterations)
        }))
    }
}
