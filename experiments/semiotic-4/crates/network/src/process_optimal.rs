//! Fixed, additive author costs for the process lane-arrangement experiment.
use crate::flow_scene::FlowGeometry;
use crate::graph::indexed_edges;
use crate::process_dp::{self, PrefixBounds, StructuralWeights};
use crate::process_paths::adjacent_path_order;
use crate::{Edge, Kind, Node, Priority, Request, MAX_BUDGET, MAX_TERM_VISITS};
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use semiotic_chart_core::object::{object, objects};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
struct Costs {
    #[serde(deserialize_with = "price")]
    avoid_crossings: u64,
    #[serde(deserialize_with = "price")]
    leave_room: u64,
    #[serde(deserialize_with = "price")]
    shorten_links: u64,
    #[serde(deserialize_with = "price")]
    keep_groups_together: u64,
    #[serde(deserialize_with = "price")]
    keep_order: u64,
}

fn price<'de, D: serde::Deserializer<'de>>(d: D) -> Result<u64, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Price {
        Switch(bool),
        Units(u64),
    }
    match Price::deserialize(d)? {
        Price::Switch(b) => Ok(u64::from(b)),
        Price::Units(n) if n <= 1000 => Ok(n),
        _ => Err(serde::de::Error::custom(
            "costs must be booleans or integers from 0 to 1000",
        )),
    }
}
fn defaults() -> Costs {
    Costs {
        avoid_crossings: 40,
        leave_room: 10,
        shorten_links: 1,
        ..Costs::default()
    }
}
fn budget() -> u32 {
    20_000
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    kind: String,
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Node>,
    #[serde(deserialize_with = "objects")]
    edges: Vec<Edge>,
    #[serde(default = "defaults", deserialize_with = "object")]
    costs: Costs,
    #[serde(default = "budget")]
    search_budget: u32,
    #[serde(default)]
    include_scene: bool,
    /// What the chart is for. The dispatcher reads it and reports on it; the
    /// solver's result does not depend on it.
    #[serde(default, rename = "intent")]
    _intent: Option<serde::de::IgnoredAny>,
}

#[derive(Clone, Copy, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Metrics {
    crossings: u64,
    band_overlaps: u64,
    flow_travel: u64,
    group_gaps: u64,
    authored_displacement: u64,
}
impl Costs {
    fn geometry(self, (crossings, overlaps): (u64, u64)) -> u64 {
        self.avoid_crossings * crossings + self.leave_room * overlaps
    }
    fn total(self, m: Metrics) -> u64 {
        self.geometry((m.crossings, m.band_overlaps))
            + self.shorten_links * m.flow_travel
            + self.keep_groups_together * m.group_gaps
            + self.keep_order * m.authored_displacement
    }
}
fn ranks(order: &[usize]) -> Vec<usize> {
    let mut r = vec![0; order.len()];
    for (y, &v) in order.iter().enumerate() {
        r[v] = y;
    }
    r
}

fn metrics(r: &Request, ends: &[(usize, usize)], order: &[usize], geometry: (u64, u64)) -> Metrics {
    let y = ranks(order);
    let mut stats = Metrics {
        crossings: geometry.0,
        band_overlaps: geometry.1,
        flow_travel: ends
            .iter()
            .zip(&r.edges)
            .map(|(&(a, b), e)| u64::from(e.value) * y[a].abs_diff(y[b]) as u64)
            .sum(),
        authored_displacement: order
            .iter()
            .enumerate()
            .map(|(rank, &node)| rank.abs_diff(node) as u64)
            .sum(),
        ..Metrics::default()
    };
    // Each previous member contributes rank - previous_rank - 1 intervening lanes.
    let mut seen: HashMap<&str, (u64, u64)> = HashMap::new();
    for (rank, &v) in order.iter().enumerate() {
        if let Some(group) = r.nodes[v].group.as_deref() {
            let (count, sum) = seen.entry(group).or_default();
            stats.group_gaps += *count * rank as u64 - *sum - *count;
            *count += 1;
            *sum += rank as u64;
        }
    }
    stats
}

fn universal_floor(r: &Request, costs: Costs) -> u64 {
    let mut counts = HashMap::<&str, u64>::new();
    for group in r.nodes.iter().filter_map(|v| v.group.as_deref()) {
        *counts.entry(group).or_default() += 1;
    }
    // Each triple in a group puts its middle member between the outer two.
    let triples: u64 = counts
        .values()
        .filter(|&&k| k >= 3)
        .map(|&k| k * (k - 1) * (k - 2) / 6)
        .sum();
    costs.shorten_links * r.edges.iter().map(|e| u64::from(e.value)).sum::<u64>()
        + costs.keep_groups_together * triples
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Work {
    independent_components: usize,
    subset_states: usize,
    subset_transitions: u64,
    geometry_prefixes: usize,
    pruned_prefixes: usize,
    prefix_budget: usize,
    swap_evaluations: usize,
}

struct Search<'a> {
    bounds: Option<PrefixBounds<'a>>,
    geometry: &'a FlowGeometry,
    costs: Costs,
    ranks: Vec<usize>,
    best_order: Vec<usize>,
    upper: u64,
    open_lower: u64,
    work: &'a mut Work,
}

impl Search<'_> {
    // Assign from the last lane upward. The forward Bellman table then gives
    // the exact cheapest structural completion in the still-empty top lanes.
    fn visit(&mut self, mask: usize, prefix: u64, fixed_geometry: u64) {
        let rank = self.ranks.len() - 1 - mask.count_ones() as usize;
        let mut children: Vec<_> = (0..self.ranks.len())
            .filter(|v| mask & (1 << v) == 0)
            .map(|v| {
                let (next, lower) = self
                    .bounds
                    .as_ref()
                    .map_or((0, 0), |b| b.advance(mask, prefix, v));
                (lower, v, next)
            })
            .collect();
        if self.bounds.is_some() {
            children.sort_unstable_by_key(|&(lower, v, _)| (lower, v != self.best_order[rank], v));
        }
        for (structural, v, next_prefix) in children {
            let bit = 1 << v;
            let inherited = structural + fixed_geometry;
            if inherited >= self.upper {
                self.work.pruned_prefixes += 1;
                continue;
            }
            if self.work.geometry_prefixes == self.work.prefix_budget {
                self.open_lower = self.open_lower.min(inherited);
                continue;
            }
            self.work.geometry_prefixes += 1;
            self.ranks[v] = rank;
            let fixed = self.costs.geometry(self.geometry.active_penalties(
                &self.ranks,
                self.costs.avoid_crossings > 0,
                self.costs.leave_room > 0,
            ));
            let lower = structural + fixed;
            if lower >= self.upper {
                self.work.pruned_prefixes += 1;
            } else if rank == 0 {
                self.upper = lower;
                for (node, &row) in self.ranks.iter().enumerate() {
                    self.best_order[row] = node;
                }
            } else {
                self.visit(mask | bit, next_prefix, fixed);
            }
            self.ranks[v] = usize::MAX;
        }
    }
}

struct Decision {
    order: Vec<usize>,
    score: Metrics,
    lower: u64,
    structural: u64,
    method: &'static str,
    clearance_in_cuts: bool,
    work: Work,
}
impl Decision {
    fn new(order: Vec<usize>, score: Metrics, lower: u64, method: &'static str) -> Self {
        Self {
            order,
            score,
            lower,
            structural: lower,
            method,
            clearance_in_cuts: false,
            work: Work::default(),
        }
    }
    fn use_if_better(&mut self, order: &[usize], score: Metrics, costs: Costs) {
        if costs.total(score) < costs.total(self.score) {
            self.order = order.to_vec();
            self.score = score;
        }
    }
}
struct Drawing<'a> {
    request: &'a Request,
    ends: &'a [(usize, usize)],
    geometry: &'a FlowGeometry,
    costs: Costs,
}
impl Drawing<'_> {
    fn score(&self, order: &[usize]) -> Metrics {
        metrics(
            self.request,
            self.ends,
            order,
            self.geometry.process_penalties(&ranks(order)),
        )
    }
    /// Run complete best-swap sweeps from this seed until its allowance is
    /// exhausted. Retain improvements from a partial final sweep as well.
    fn refine_seed(&self, seed: &[usize], d: &mut Decision, allowance: usize) {
        let until = d.work.swap_evaluations + allowance.min(512);
        let mut order = seed.to_vec();
        let mut price = self.costs.total(self.score(&order));
        loop {
            let mut swap = None;
            for a in 0..order.len() {
                for b in a + 1..order.len() {
                    if d.work.swap_evaluations >= until || self.costs.total(d.score) == d.lower {
                        return;
                    }
                    order.swap(a, b);
                    let score = self.score(&order);
                    let next = self.costs.total(score);
                    d.work.swap_evaluations += 1;
                    if next < price {
                        swap = Some((a, b));
                        price = next;
                        d.use_if_better(&order, score, self.costs);
                    }
                    order.swap(a, b);
                }
            }
            match swap {
                Some((a, b)) => order.swap(a, b),
                None => return,
            }
        }
    }

    fn solve(
        &self,
        path: Option<&crate::process_paths::AdjacentPathOrder>,
        budget: u32,
        floor: u64,
    ) -> Result<Decision, String> {
        let c = self.costs;
        let r = self.request;
        let n = r.nodes.len();
        let full_coverage = self.geometry.full_band_coverage();
        let folded = c.leave_room > 0 && full_coverage;
        let residual = Costs {
            leave_room: if folded { 0 } else { c.leave_room },
            ..c
        };
        let weights = StructuralWeights {
            span: c.shorten_links,
            per_transfer: c.leave_room - residual.leave_room,
            group: c.keep_groups_together,
            displacement: c.keep_order,
        };
        if c.keep_groups_together == 0 && c.keep_order == 0 && residual.leave_room == 0 {
            if let Some((order, lower)) = crate::process_hub::hub_order(
                n,
                self.ends,
                &r.edges,
                weights.span,
                weights.per_transfer,
            ) {
                let row = ranks(&order);
                let covered = if full_coverage {
                    self.ends
                        .iter()
                        .map(|&(a, b)| (row[a].abs_diff(row[b]) - 1) as u64)
                        .sum()
                } else {
                    self.geometry.active_penalties(&row, false, true).1
                };
                let score = metrics(r, self.ends, &order, (0, covered));
                let mut choice = Decision::new(order, score, lower, "weighted-hub");
                choice.clearance_in_cuts = folded;
                return Ok(choice);
            }
        }
        // Beyond the whole-table limit, every vertex still has only two
        // neighboring rows at each distance. Combine its unavoidable extra
        // travel with the one-step baseline (and the independent group floor).
        let extra = if n > process_dp::MAX_DP_NODES {
            crate::process_hub::degree_extra(
                n,
                self.ends,
                &r.edges,
                weights.span,
                weights.per_transfer,
            )
        } else {
            0
        };
        let floor = floor + extra;
        let authored = (0..n).collect::<Vec<_>>();
        let authored_score = self.score(&authored);
        let mut d = Decision::new(authored, authored_score, floor, "input-lower-bound");
        if extra > 0 {
            d.method = "degree-lower-bound";
            d.clearance_in_cuts = folded;
        }
        if let Some(p) = path {
            d.use_if_better(&p.order, metrics(r, self.ends, &p.order, (0, 0)), c);
        }
        if c.total(d.score) == floor {
            return Ok(d);
        }
        if weights != StructuralWeights::default() {
            if let Some(parts) = crate::process_components::solve_components(r, self.ends, weights)?
            {
                d.work.independent_components = parts.components;
                d.work.subset_states = parts.states;
                d.work.subset_transitions = parts.transitions;
                d.structural = parts.objective;
                d.lower = parts.objective;
                d.use_if_better(&parts.order, self.score(&parts.order), c);
                d.clearance_in_cuts = folded;
                d.method = "component-dp";
            }
        }
        let needs_search = budget > 0 && residual.avoid_crossings + residual.leave_room > 0;
        if c.total(d.score) == d.lower {
            return Ok(d);
        }
        let dp = if weights == StructuralWeights::default()
            || n > process_dp::MAX_DP_NODES
            || (d.work.independent_components > 0 && !needs_search)
        {
            None
        } else {
            Some(process_dp::solve(r, weights, needs_search)?)
        };
        if let Some(dp) = &dp {
            d.work.subset_states += dp.states;
            d.work.subset_transitions += dp.transitions;
            d.structural = dp.objective;
            d.lower = dp.objective;
            d.use_if_better(&dp.order, self.score(&dp.order), c);
            d.method = "subset-dp";
            d.clearance_in_cuts = folded;
        }
        let allowance = (budget as usize).min(MAX_TERM_VISITS / self.geometry.process_cost());
        if allowance > 0 && c.total(d.score) > d.lower {
            // Fixed seed order lets larger budgets extend exactly the same
            // search. Each complete swap drawing costs one geometry evaluation.
            let seed = d.order.clone();
            let authored: Vec<_> = (0..n).collect();
            self.refine_seed(&authored, &mut d, allowance);
            let left = allowance - d.work.swap_evaluations;
            if left > 0 && seed != authored && c.total(d.score) > d.lower {
                self.refine_seed(&seed, &mut d, left);
            }
        }
        let left = allowance - d.work.swap_evaluations;
        if n <= process_dp::MAX_DP_NODES && needs_search && left > 0 && c.total(d.score) > d.lower {
            d.work.prefix_budget = left;
            let mut search = Search {
                bounds: dp.as_ref().map(|x| x.prefix_bounds(weights)).transpose()?,
                geometry: self.geometry,
                costs: residual,
                ranks: vec![usize::MAX; n],
                best_order: d.order,
                upper: c.total(d.score),
                open_lower: u64::MAX,
                work: &mut d.work,
            };
            search.visit(0, 0, 0);
            d.order = search.best_order;
            d.score = self.score(&d.order);
            d.lower = search.open_lower.min(search.upper);
            d.method = "geometry-search";
        }
        Ok(d)
    }
}
pub fn solve_json(bytes: &[u8]) -> Result<Value, String> {
    solve_layout(bytes)
        .map(|(geometry, _, _)| geometry)
        .map_err(String::from)
}

pub(crate) fn solve_layout(bytes: &[u8]) -> Result<LayoutResult<Value>, crate::Refusal> {
    crate::solve_kernel_json::<Input>(bytes)
}

impl LayoutKernel for Input {
    type Geometry = Value;
    type Error = crate::Refusal;

    fn layout(self) -> Result<LayoutResult<Value>, Self::Error> {
        let input = self;
        if input.kind != "process-optimal" || input.search_budget > MAX_BUDGET {
            return Err("expected kind process-optimal and searchBudget in 0..100000".into());
        }
        let r = Request {
            version: 1,
            kind: Kind::Process,
            priority: Priority::default(),
            nodes: input.nodes,
            edges: input.edges,
            overflow_side: None,
            overflow_gap: None,
            budget: 1,
        };
        let ends = indexed_edges(&r)?;
        if r.nodes.iter().any(|v| v.layer.is_some()) {
            return Err("process graphs use time and one lane per node".into());
        }
        let n = r.nodes.len();
        let c = input.costs;
        let floor = universal_floor(&r, c);
        let blocks = vec![(0..n).collect::<Vec<_>>()];
        let groups: Vec<_> = r.nodes.iter().map(|v| v.group.as_deref()).collect();
        let path = adjacent_path_order(n, &ends, &groups);
        let mut geometry = None;
        let d = if let Some(p) = path.as_ref().filter(|p| {
            (c.keep_groups_together == 0 || p.groups_contiguous)
                && (c.keep_order == 0 || p.preserves_input)
        }) {
            Decision::new(
                p.order.clone(),
                metrics(&r, &ends, &p.order, (0, 0)),
                floor,
                "adjacent-paths",
            )
        } else {
            Drawing {
                request: &r,
                ends: &ends,
                geometry: geometry.insert(FlowGeometry::new(&r, &blocks)),
                costs: c,
            }
            .solve(path.as_ref(), input.search_budget, floor)?
        };
        let Decision {
            order,
            score,
            lower,
            structural: structural_floor,
            method,
            clearance_in_cuts,
            work,
        } = d;
        let upper = c.total(score);
        let mut result = json!({
            "kind":"process-optimal", "version":1, "costs":c, "method":method,
            "order":order.iter().map(|&i|&r.nodes[i].id).collect::<Vec<_>>(),
            "metrics":score, "upperBound":upper, "lowerBound":lower, "gap":upper-lower,
            "optimal":upper==lower, "structuralLowerBound":structural_floor, "clearanceInCuts":clearance_in_cuts, "work":work,
            "pathComponents":path.as_ref().map(|p|p.components)
        });
        if input.include_scene {
            let g = geometry.get_or_insert_with(|| FlowGeometry::new(&r, &blocks));
            result["scene"] = g.scene(&r, &ranks(&order), n, "process", None);
            result["authoredScene"] = g.scene(&r, &blocks[0], n, "process", None);
            result["authoredMetrics"] = json!(metrics(
                &r,
                &ends,
                &blocks[0],
                g.process_penalties(&blocks[0])
            ));
        }
        Ok(finish(result, |_| {
            let errors = crate::permutation_errors(order.iter().copied(), n);
            let iterations =
                work.subset_transitions as usize + work.geometry_prefixes + work.swap_evaluations;
            (errors, Some(upper.into()), lower.into(), iterations)
        }))
    }
}
