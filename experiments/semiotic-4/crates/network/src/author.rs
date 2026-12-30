//! Author controls for the v4 experiment. The candidate set does not depend on
//! preference weights, so changing a slider compares the same alternatives.
use crate::flow_scene::FlowGeometry;
use crate::goals::{rank, Goal, Goals, Metrics};
use crate::graph::Graph;
use crate::returns::{ReturnRouting, Routing};
use crate::{Edge, Kind, Node, Priority, Refusal, Request, MAX_INPUT_BYTES};
use semiotic_chart_core::intent::Intent;
use semiotic_chart_core::layout_kernel::LayoutResult;
use semiotic_chart_core::object::{object, objects, Object};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize)]
pub(crate) struct Profile {
    pub(crate) kind: String,
    #[serde(default, deserialize_with = "crate::present")]
    pub(crate) version: Option<u32>,
    #[serde(default, rename = "evidenceId", deserialize_with = "crate::present")]
    evidence_id: Option<String>,
    // Read intent during dispatch so an exact profile need not scan the
    // entire graph again just to check for an optional member.
    #[serde(default, deserialize_with = "crate::present")]
    intent: Option<Intent>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct FlowInput {
    kind: String,
    #[serde(default, deserialize_with = "crate::present")]
    node_align: Option<String>,
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Node>,
    #[serde(deserialize_with = "objects")]
    edges: Vec<Edge>,
    #[serde(default)]
    goals: Goals,
    #[serde(default = "default_budget")]
    budget: u32,
    #[serde(default, deserialize_with = "routing_object")]
    routing: Option<Routing>,
    #[serde(default, deserialize_with = "crate::present")]
    intent: Option<Intent>,
}
fn routing_object<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Routing>, D::Error> {
    object(d).map(Some)
}
fn default_budget() -> u32 {
    512
}

pub(crate) fn profile(bytes: &[u8]) -> Result<Profile, String> {
    if bytes.len() > MAX_INPUT_BYTES {
        return Err("input exceeds 512 KiB".into());
    }
    let Object(tag): Object<Profile> = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    Ok(tag)
}

fn optimal(tag: Profile, bytes: &[u8]) -> Result<LayoutResult<Value>, Refusal> {
    let (mut geometry, evidence, work) = solve(&tag.kind, bytes)?;
    if let Some(intent) = tag.intent {
        geometry["intent"] = crate::intent::exact_receipt(&intent, &tag.kind, bytes, &geometry)?;
    }
    Ok((geometry, evidence, work))
}

fn solve(kind: &str, bytes: &[u8]) -> Result<LayoutResult<Value>, Refusal> {
    match kind {
        "process-optimal" => crate::process_optimal::solve_layout(bytes),
        "circular-optimal" => crate::circular_optimal::solve_layout(bytes),
        "dag-optimal" | "sankey-optimal" => crate::dag_optimal::solve_layout(bytes),
        "arc-optimal" | "radial-optimal" | "chord-optimal" | "matrix-optimal" => {
            crate::families::orders_layout(bytes)
        }
        "tree-optimal" | "cluster-optimal" | "partition-optimal" => {
            crate::families::hierarchy_layout(bytes)
        }
        "force-optimal" | "orbit-optimal" => crate::families::clearance_layout(bytes),
        "treemap-optimal" => crate::families::treemap_layout(bytes),
        "circlepack-optimal" => crate::circlepack_optimal::solve_layout(bytes),
        _ => Err(format!("unknown network optimality profile: {kind}").into()),
    }
}
/// Rust-only benchmark entry point. Wire consumers receive the original geometry.
pub fn optimal_layout_json(bytes: &[u8]) -> Result<LayoutResult<Value>, String> {
    optimal(profile(bytes)?, bytes).map_err(String::from)
}

pub fn named_optimal_json(kind: &str, bytes: &[u8]) -> Result<Value, String> {
    let tag = profile(bytes)?;
    if tag.kind != kind {
        return Err("input kind must match the requested optimality profile".into());
    }
    optimal(tag, bytes)
        .map(|(geometry, _, _)| geometry)
        .map_err(String::from)
}
/// The same solver with compact centerline controls for animated edge flows.
pub fn author_motion_json(bytes: &[u8]) -> Result<Value, String> {
    crate::motion_routes::include(|| author_json(bytes))
}

pub fn author_json(bytes: &[u8]) -> Result<Value, String> {
    try_author_json(bytes).map_err(String::from)
}

/// A retained source may wait for rows only after its profile and all
/// metadata independent of the missing rows have passed validation.
pub fn try_author_json(bytes: &[u8]) -> Result<Value, Refusal> {
    let tag = profile(bytes)?;
    if tag.kind != "process-optimal" && (tag.kind == "rank" || tag.evidence_id.is_some()) {
        return crate::families::compare_supplied(bytes);
    }
    if tag.kind.ends_with("-optimal") {
        return optimal(tag, bytes).map(|(geometry, _, _)| geometry);
    }
    if !matches!(tag.kind.as_str(), "process" | "sankey" | "circular" | "dag") {
        return crate::families::family(bytes);
    }
    flow(parse_flow(bytes)?, bytes)
}

type Order = Vec<Vec<usize>>;
struct Pool {
    orders: Vec<Order>,
    names: Vec<&'static str>,
    seen: BTreeSet<Order>,
    limit: usize,
}
impl Pool {
    fn add(&mut self, order: Order, name: &'static str) {
        if self.orders.len() < self.limit && self.seen.insert(order.clone()) {
            self.orders.push(order);
            self.names.push(name);
        }
    }
}

fn order_pool(g: &Graph, r: &Request, limit: usize, space: Option<u64>) -> Pool {
    let mut pool = Pool {
        orders: vec![],
        names: vec![],
        seen: BTreeSet::new(),
        limit,
    };
    pool.add(g.blocks.clone(), "Authored order");
    if space.is_some_and(|n| n <= limit as u64) {
        let mut order = g.blocks.clone();
        while crate::search::advance(&mut order) {
            pool.add(order.clone(), "Row permutation");
        }
        return pool;
    }
    let neighbor = g.barycenter_order(&g.blocks);
    pool.add(
        crate::search::grouped_order(&g.blocks, r),
        "Groups together",
    );
    pool.add(neighbor.clone(), "Connected neighbors");
    pool.add(
        crate::search::grouped_order(&neighbor, r),
        "Grouped neighbors",
    );
    let mut reversed = g.blocks.clone();
    for block in &mut reversed {
        block.reverse()
    }
    pool.add(reversed, "Reversed order");
    // Preserve both local edits and far-reaching alternatives within the budget.
    let local_limit = (limit / 2).max(pool.orders.len());
    'neighbors: for base in pool.orders.clone() {
        for (col, block) in base.iter().enumerate() {
            for p in 1..block.len() {
                if pool.orders.len() >= local_limit {
                    break 'neighbors;
                }
                let mut order = base.clone();
                order[col].swap(p - 1, p);
                pool.add(order, "Neighbor swap");
            }
        }
    }
    // A fixed integer generator keeps native and browser candidate sets identical.
    let mut state = 0x9e37_79b9u32;
    for _ in 0..limit * 3 {
        if pool.orders.len() == limit {
            break;
        }
        let mut order = g.blocks.clone();
        for block in &mut order {
            for i in (1..block.len()).rev() {
                state ^= state << 13;
                state ^= state >> 17;
                state ^= state << 5;
                block.swap(i, state as usize % (i + 1));
            }
        }
        pool.add(order, "Sampled row order");
    }
    pool
}

fn ranks(order: &Order, n: usize) -> Vec<usize> {
    let mut result = vec![0; n];
    for block in order {
        for (i, &node) in block.iter().enumerate() {
            result[node] = i;
        }
    }
    result
}
struct AuthorFlow {
    profile: String,
    request: Request,
    goals: Goals,
    routing: Option<Routing>,
    intent: Option<Intent>,
}

fn parse_flow(bytes: &[u8]) -> Result<AuthorFlow, String> {
    let Object(input): Object<FlowInput> =
        serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    let kind = match input.kind.as_str() {
        "process" => Kind::Process,
        "circular" => Kind::Circular,
        _ => Kind::Dag,
    };
    if input.routing.is_some() && kind != Kind::Circular {
        return Err("routing applies only to circular Sankey".into());
    }
    let mut r = Request {
        version: 1,
        kind,
        nodes: input.nodes,
        edges: input.edges,
        priority: Priority::Crossings,
        budget: input.budget,
        overflow_side: None,
        overflow_gap: None,
    };
    if let Some(alignment) = input.node_align {
        if !matches!(input.kind.as_str(), "sankey" | "circular") {
            return Err("nodeAlign requires Sankey".into());
        }
        crate::graph::align_sankey(&mut r, &alignment)?;
    }
    Ok(AuthorFlow {
        profile: input.kind,
        request: r,
        goals: input.goals,
        routing: input.routing,
        intent: input.intent,
    })
}

fn flow_measures(kind: Kind, has_groups: bool) -> BTreeMap<Goal, &'static str> {
    use Goal::*;
    let mut measures=BTreeMap::from([
       (AvoidCrossings,match kind{Kind::Process=>"Pairs of unrelated straight transfer centerlines that cross during shared time.",Kind::Circular=>"Proper intersections of forward node-center segments over their shared column span.",Kind::Dag=>"Proper intersections of unrelated straight node-center segments."}),
       (KeepOrder,"Total row positions moved from authored order, within the same lane block or column."),
       (ShortenLinks,if kind==Kind::Circular{"Flow-weighted vertical row steps, including distance from each return endpoint to its assigned outer side."}else{"Flow-weighted absolute row differences between connected endpoints."})
    ]);
    if has_groups {
        measures.insert(KeepGroupsTogether,"Intervening rows for same-group pairs in one block, plus row differences in adjacent columns.");
    }
    if kind == Kind::Circular {
        measures.insert(
            LeaveRoom,
            "Minimum full return tracks on the busier side for this assignment of links to sides.",
        );
    }
    if kind == Kind::Process {
        measures.insert(LeaveRoom,"Finite-width transfer ribbons covering an unrelated activity band for a positive time interval.");
    }
    if kind == Kind::Dag {
        measures.insert(LeaveRoom,"Intermediate node centers on link centerlines and pairs of centerlines sharing a segment.");
    }
    measures
}

pub(crate) fn semantic_frames_json(
    bytes: &[u8],
) -> Result<semiotic_chart_core::frames::Report, String> {
    let input = parse_flow(bytes)?;
    let r = &input.request;
    if let Some(routing) = &input.routing {
        let graph = Graph::admit_author(r)?;
        ReturnRouting::prepare(r, &graph, routing)?;
    } else {
        let ends = crate::graph::indexed_edges(r)?;
        crate::graph::layer_blocks(r, &ends, true)?;
    }
    let groups = r.nodes.iter().any(|node| node.group.is_some());
    input
        .goals
        .weights_for(flow_measures(r.kind, groups).keys().copied(), &[])?;
    crate::network_frames(
        r.kind,
        groups,
        !r.edges.is_empty(),
        input.profile == "sankey",
    )
}

fn flow(input: AuthorFlow, bytes: &[u8]) -> Result<Value, Refusal> {
    use Goal::*;
    let r = input.request;
    let kind = r.kind;
    if r.nodes.is_empty() {
        // Group labels may arrive with the nodes.
        input
            .goals
            .weights_for(flow_measures(kind, true).keys().copied(), &[])?;
        if let Some(routing) = &input.routing {
            routing.validate_pending()?;
        }
    }
    let g = Graph::admit_author(&r)?;
    let default_routing = Routing::default();
    let routing = if kind == Kind::Circular {
        Some(ReturnRouting::prepare(
            &r,
            &g,
            input.routing.as_ref().unwrap_or(&default_routing),
        )?)
    } else {
        None
    };
    let geometry = FlowGeometry::new(&r, &g.blocks);
    let cost = g.cost_per_order()
        + routing.as_ref().map_or(0, |p| p.cost_per_order())
        + if kind == Kind::Process {
            geometry.process_cost()
        } else {
            0
        };
    let limit = (r.budget as usize).min(2048).min((3_000_000 / cost).max(1));
    let space = crate::search::search_space(&g.blocks);
    let pool = order_pool(&g, &r, limit, space);
    let authored = ranks(&g.blocks, r.nodes.len());
    let has_groups = r.nodes.iter().any(|n| n.group.is_some());
    let measures = flow_measures(kind, has_groups);
    let metrics: Vec<Metrics> = pool
        .orders
        .iter()
        .map(|order| {
            let mut rows = vec![0; r.nodes.len()];
            let s = g.score(order, &mut rows);
            let (cross, mut room) = if kind == Kind::Process {
                geometry.process_penalties(&rows)
            } else {
                (s.crossings, s.obstructions)
            };
            let span = if let Some(p) = &routing {
                let (distance, tracks) = p.reading_costs(&rows);
                room = tracks;
                s.span - p.old_span(&rows) + distance
            } else {
                s.span
            };
            let drift = rows
                .iter()
                .zip(&authored)
                .map(|(a, b)| a.abs_diff(*b) as u64)
                .sum();
            let mut row = BTreeMap::from([
                (AvoidCrossings, cross),
                (ShortenLinks, span),
                (KeepOrder, drift),
            ]);
            if has_groups {
                row.insert(KeepGroupsTogether, s.grouping);
            }
            if measures.contains_key(&LeaveRoom) {
                row.insert(LeaveRoom, room);
            }
            row
        })
        .collect();
    let defaults = [(AvoidCrossings, 100), (ShortenLinks, 25)];
    let available: Vec<(Goal, u8)> = measures
        .keys()
        .map(|goal| {
            let default = defaults.iter().find(|(known, _)| known == goal);
            (*goal, default.map_or(0, |&(_, weight)| weight))
        })
        .collect();
    let frames = crate::network_frames(
        kind,
        has_groups,
        !r.edges.is_empty(),
        input.profile == "sankey",
    )?;
    let (chosen, plan) = crate::intent::choose(input.intent.as_ref(), bytes, &available, &frames)?;
    let mut ranking = rank(chosen.as_ref().unwrap_or(&input.goals), &metrics, &defaults)?;
    let best = ranking.selected;
    let receipt = plan.map(|plan| plan.receipt(&ranking, &metrics[best]));
    // Send full geometry only for the winner, baseline, and the smallest raw
    // score on each active surface. Keep all evaluated scores available for audit.
    let mut show = BTreeSet::from([0, best]);
    for goal in measures.keys() {
        show.insert(
            (0..metrics.len())
                .min_by_key(|&i| metrics[i][goal])
                .unwrap(),
        );
    }
    let rows = g.blocks.iter().map(Vec::len).max().unwrap();
    let visible: Vec<_> = show.into_iter().collect();
    let candidates=visible.iter().map(|&i|->Result<Value,String>{
        let row=ranks(&pool.orders[i],r.nodes.len());
        let plan=routing.as_ref().map(|p|serde_json::to_value(p.plan(&row))).transpose().map_err(|e|e.to_string())?;
        let ids:Vec<Vec<_>>=pool.orders[i].iter().map(|b|b.iter().map(|&j|&r.nodes[j].id).collect()).collect();
        let mut scene=geometry.scene(&r,&row,rows,&input.profile,plan.as_ref());
        if kind == Kind::Process {
            scene["inventory"] = json!(crate::process_inventory::plan(&r, &row));
        }
        Ok(json!({"name":pool.names[i],"metrics":metrics[i],"poolIndex":i,"order":ids,"scene":scene,"routing":plan}))
    }).collect::<Result<Vec<_>,_>>()?;
    ranking.selected = visible.iter().position(|&i| i == best).unwrap();
    ranking.scores = visible.iter().map(|&i| ranking.scores[i]).collect();
    let mut report = json!({"kind":input.profile,"candidates":candidates,"ranking":ranking,"measures":measures,
          "comparison":{"count":metrics.len(),"searchSpace":space,"exhaustive":space==Some(metrics.len() as u64),"metrics":metrics}});
    if let Some(receipt) = receipt {
        report["intent"] = receipt;
    }
    Ok(report)
}
