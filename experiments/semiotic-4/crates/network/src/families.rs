//! Finite comparisons of authored and alternative layouts. Shapes preserve each
//! family's data encoding while order and relationships determine reading costs.
mod disk_clearance;
pub use disk_clearance::solve_json as clearance_optimal_json;
pub(crate) use disk_clearance::solve_layout as clearance_layout;
mod geometry;
mod hierarchy;
mod hierarchy_optimal;
mod treemap_adaptive;
mod treemap_optimal;
pub use hierarchy_optimal::solve_json as hierarchy_optimal_json;
pub(crate) use hierarchy_optimal::solve_layout as hierarchy_layout;
pub use treemap_optimal::solve_json as treemap_optimal_json;
pub(crate) use treemap_optimal::solve_layout as treemap_layout;
mod measure;
mod orders_optimal;
mod supplied;
use crate::goals::{rank, Goal, Goals, Metrics};
use crate::transfer_totals::TransferTotals;
use crate::{present, Refusal, MAX_INPUT_BYTES};
use geometry::{Geometry, Scene};
pub use orders_optimal::solve_json as orders_optimal_json;
pub(crate) use orders_optimal::solve_layout as orders_layout;
use semiotic_chart_core::intent::Intent;
use semiotic_chart_core::object::{objects, Object};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};
pub(crate) use supplied::compare_supplied;
pub use supplied::compare_supplied_json;

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Force,
    Chord,
    Arc,
    Radial,
    Matrix,
    Orbit,
    Tree,
    Cluster,
    Treemap,
    Circlepack,
    Partition,
}

impl Kind {
    fn hierarchy(self) -> bool {
        matches!(
            self,
            Self::Orbit
                | Self::Tree
                | Self::Cluster
                | Self::Treemap
                | Self::Circlepack
                | Self::Partition
        )
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    kind: Kind,
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Node>,
    #[serde(default, deserialize_with = "objects")]
    edges: Vec<WireEdge>,
    #[serde(default)]
    goals: Goals,
    #[serde(default, rename = "branchPlacement", deserialize_with = "present")]
    branch_placement: Option<BranchPolicy>,
    #[serde(default, deserialize_with = "present")]
    orientation: Option<Orientation>,
    #[serde(default, rename = "edgeStyle", deserialize_with = "present")]
    edge_style: Option<EdgeStyle>,
    #[serde(default, rename = "padAngle", deserialize_with = "present")]
    pad_angle: Option<f64>,
    #[serde(default, rename = "groupWidth", deserialize_with = "present")]
    group_width: Option<f64>,
    #[serde(default, deserialize_with = "present")]
    intent: Option<Intent>,
    #[serde(default, deserialize_with = "present")]
    tiling: Option<Object<treemap_adaptive::Config>>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum BranchPolicy {
    #[default]
    ShortestHorizontal,
    Centered,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Node {
    id: String,
    #[serde(default, deserialize_with = "present")]
    label: Option<String>,
    #[serde(default, deserialize_with = "present")]
    group: Option<String>,
    #[serde(default, deserialize_with = "present")]
    parent: Option<String>,
    #[serde(default, deserialize_with = "present")]
    value: Option<u32>,
}
fn one() -> u32 {
    1
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WireEdge {
    id: String,
    source: String,
    target: String,
    #[serde(default = "one")]
    value: u32,
}

#[derive(Clone)]
struct Link {
    id: String,
    a: usize,
    b: usize,
    value: u32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Orientation {
    #[default]
    Vertical,
    Horizontal,
    Radial,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum EdgeStyle {
    #[default]
    Line,
    Curve,
}

struct Graph<'a> {
    nodes: &'a [Node],
    links: Vec<Link>,
    chord_totals: Option<Vec<TransferTotals>>,
    children: Vec<Vec<usize>>,
    root: Option<usize>,
    branch_policy: BranchPolicy,
    orientation: Orientation,
    edge_style: EdgeStyle,
    pad_angle: f64,
    group_width: Option<f64>,
    values: Vec<u64>,
}

const MAX_FAMILY_NODES: usize = 64;

fn identifier(s: &str) -> bool {
    !s.trim().is_empty() && s.len() <= 128 && !s.chars().any(char::is_control)
}
impl<'a> Graph<'a> {
    fn from_input(input: &'a Input) -> Result<Self, Refusal> {
        if input.branch_placement.is_some() && !matches!(input.kind, Kind::Tree | Kind::Cluster) {
            return Err("branchPlacement applies only to tree and cluster".into());
        }
        if (input.orientation.is_some() || input.edge_style.is_some())
            && !matches!(input.kind, Kind::Tree | Kind::Cluster)
        {
            return Err("orientation and edgeStyle apply only to tree and cluster".into());
        }
        if (input.pad_angle.is_some() || input.group_width.is_some()) && input.kind != Kind::Chord {
            return Err("padAngle and groupWidth apply only to chord".into());
        }
        let n = input.nodes.len();
        let pad_angle = input.pad_angle.unwrap_or(0.025);
        if pad_angle <= 0. || pad_angle * n.max(1) as f64 >= std::f64::consts::TAU {
            return Err("padAngle must be positive and leave room for the groups".into());
        }
        if input.group_width.is_some_and(|w| w <= 0. || w >= 165.) {
            return Err(
                "groupWidth must be positive and smaller than the outer radius (165)".into(),
            );
        }
        const LIMITS: &str = "use 1..64 nodes and at most 256 edges";
        if n > MAX_FAMILY_NODES || input.edges.len() > crate::MAX_EDGES {
            return Err(LIMITS.into());
        }
        if n == 0 {
            input
                .goals
                .weights_for(measure::rules(input.kind).keys().copied(), &[])?;
        }
        let mut ids = BTreeMap::new();
        for (i, node) in input.nodes.iter().enumerate() {
            if !identifier(&node.id)
                || node.label.as_deref().is_some_and(|s| !identifier(s))
                || node.group.as_deref().is_some_and(|s| !identifier(s))
                || ids.insert(node.id.as_str(), i).is_some()
            {
                return Err("invalid or duplicate node identity, label or group".into());
            }
            if node.value.is_some_and(|v| !(1..=1_000_000).contains(&v)) {
                return Err("node value must be in 1..1000000".into());
            }
        }
        let mut g = Graph {
            nodes: &input.nodes,
            children: vec![vec![]; n],
            root: None,
            branch_policy: input.branch_placement.unwrap_or_default(),
            orientation: input.orientation.unwrap_or_default(),
            edge_style: input.edge_style.unwrap_or_default(),
            pad_angle,
            group_width: input.group_width,
            links: vec![],
            chord_totals: (input.kind == Kind::Chord).then(|| vec![TransferTotals::default(); n]),
            values: input
                .nodes
                .iter()
                .map(|a| u64::from(a.value.unwrap_or(1)))
                .collect(),
        };
        if input.kind.hierarchy() {
            if !input.edges.is_empty() {
                return Err("hierarchies derive edges from parent IDs".into());
            }
            if n == 0 {
                return Err(Refusal::Empty(LIMITS));
            }
            for (i, node) in input.nodes.iter().enumerate() {
                if let Some(parent) = &node.parent {
                    let a = *ids.get(parent.as_str()).ok_or("unknown parent")?;
                    g.children[a].push(i);
                    g.links.push(Link {
                        id: format!("parent/{a}/{i}"),
                        a,
                        b: i,
                        value: 1,
                    });
                } else if g.root.replace(i).is_some() {
                    return Err("hierarchy requires one root".into());
                }
            }
            let root = g.root.ok_or("hierarchy requires one root")?;
            let mut traversal = vec![root];
            let mut at = 0;
            while at < traversal.len() {
                traversal.extend(&g.children[traversal[at]]);
                at += 1;
            }
            if traversal.len() != n {
                return Err("unreachable nodes or cycle in hierarchy".into());
            }
            for i in traversal.into_iter().rev() {
                if !g.children[i].is_empty() {
                    if g.nodes[i].value.is_some() {
                        return Err(
                            "put measured values on leaves; branch values are computed totals"
                                .into(),
                        );
                    }
                    g.values[i] = g.children[i].iter().map(|&c| g.values[c]).sum();
                }
            }
        } else {
            if g.nodes.iter().any(|n| n.parent.is_some()) {
                return Err("graph nodes do not take hierarchy parents".into());
            }
            let mut seen = BTreeSet::new();
            for e in &input.edges {
                if !identifier(&e.id)
                    || !seen.insert(e.id.as_str())
                    || !(1..=1_000_000).contains(&e.value)
                {
                    return Err("invalid or duplicate edge ID or value".into());
                }
                if n == 0 {
                    if !identifier(&e.source) || !identifier(&e.target) {
                        return Err("invalid pending edge endpoint".into());
                    }
                    continue;
                }
                let a = *ids.get(e.source.as_str()).ok_or("unknown edge source")?;
                let b = *ids.get(e.target.as_str()).ok_or("unknown edge target")?;
                if let Some(totals) = &mut g.chord_totals {
                    TransferTotals::record(totals, a, b, u64::from(e.value));
                }
                g.links.push(Link {
                    id: e.id.clone(),
                    a,
                    b,
                    value: e.value,
                });
            }
        }
        if n == 0 {
            return Err(Refusal::Empty(LIMITS));
        }
        Ok(g)
    }
}

fn orders(graph: &Graph) -> Vec<(&'static str, Vec<usize>)> {
    let n = graph.nodes.len();
    let input: Vec<_> = (0..n).collect();
    let mut candidates = vec![("Authored order", input.clone())];
    let mut add = |name, order: Vec<usize>| {
        if !candidates.iter().any(|(_, existing)| existing == &order) {
            candidates.push((name, order));
        }
    };
    let mut neighbors = vec![BTreeMap::<usize, u64>::new(); n];
    for e in &graph.links {
        *neighbors[e.a].entry(e.b).or_default() += u64::from(e.value);
        *neighbors[e.b].entry(e.a).or_default() += u64::from(e.value);
    }
    let degree: Vec<u64> = neighbors.iter().map(|n| n.values().sum()).collect();
    let mut groups = input.clone();
    crate::sort_by_key(&mut groups, |&i| (&graph.nodes[i].group, i));
    add("Group neighbors", groups.clone());
    crate::sort_by_key(&mut groups, |&i| {
        (&graph.nodes[i].group, Reverse(degree[i]), i)
    });
    add("Group and connection strength", groups);
    let mut connected = input.clone();
    crate::sort_by_key(&mut connected, |&i| (Reverse(degree[i]), i));
    add("Most connected first", connected.clone());
    let mut route = Vec::new();
    let mut used = vec![false; n];
    while route.len() < n {
        let current = route.last().copied().map(|i: usize| &neighbors[i]);
        let next = *connected
            .iter()
            .filter(|&&i| !used[i])
            .min_by_key(|&&i| {
                (
                    Reverse(current.and_then(|m| m.get(&i)).copied().unwrap_or(0)),
                    Reverse(degree[i]),
                    i,
                )
            })
            .unwrap();
        route.push(next);
        used[next] = true;
    }
    add("Follow strong connections", route);
    let mut mass = input.clone();
    crate::sort_by_key(&mut mass, |&i| (Reverse(graph.values[i]), i));
    add("Largest values first", mass);
    add("Reverse authored order", input.into_iter().rev().collect());
    candidates
}

#[derive(Serialize)]
struct Candidate<'a> {
    name: String,
    order: Vec<&'a str>,
    metrics: Metrics,
    scene: Scene,
}

fn parse_input(bytes: &[u8]) -> Result<Input, String> {
    if bytes.len() > MAX_INPUT_BYTES {
        return Err("input exceeds 512 KiB".into());
    }
    let Object(input): Object<Input> = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    if let Some(Object(cfg)) = &input.tiling {
        cfg.validate(&input)?;
    }
    Ok(input)
}

/// Derive layer facts from the same admitted data and encodings as the family
/// renderer. Frame inspection does not build or rank candidate drawings.
pub(crate) fn semantic_frames_json(
    bytes: &[u8],
) -> Result<semiotic_chart_core::frames::Report, String> {
    let input = parse_input(bytes)?;
    let graph = Graph::from_input(&input)?;
    input
        .goals
        .weights_for(measure::rules(input.kind).keys().copied(), &[])?;
    frames(&input, &graph)
}

/// The layer facts of a family drawing. The frame report and the intent
/// receipt read the same evidence.
fn frames(input: &Input, graph: &Graph) -> Result<semiotic_chart_core::frames::Report, String> {
    layers(
        input.kind,
        graph.nodes.iter().any(|node| node.group.is_some()),
        !graph.links.is_empty(),
        graph.nodes.len() > 1,
    )
}

/// The frame report of the family an exact profile arranges, from the facts
/// a family drawing of the same data states.
pub(crate) fn profile_frames(
    family: &str,
    has_groups: bool,
    has_links: bool,
    several: bool,
) -> Result<semiotic_chart_core::frames::Report, String> {
    let kind = serde_json::from_value(family.into()).map_err(|e| e.to_string())?;
    layers(kind, has_groups, has_links, several)
}

fn layers(
    kind: Kind,
    has_groups: bool,
    has_links: bool,
    several: bool,
) -> Result<semiotic_chart_core::frames::Report, String> {
    use semiotic_chart_core::frames::{describe_layers, Layer, Origin};
    let mut layers = vec![];
    let mut node_facts = vec![];
    if has_groups {
        node_facts.push("categoryMembership");
    }
    let mut connections = |id, facts: &[&str]| {
        layers.push(Layer::new(id, if has_links { facts } else { &[] }));
    };
    let marks = match kind {
        Kind::Tree | Kind::Cluster => {
            connections("branches", &["parentChild", "linkedItems"]);
            "nodes"
        }
        Kind::Partition | Kind::Treemap | Kind::Circlepack => {
            if has_links {
                node_facts.extend(["parentChild", "encodedValue"]);
                if kind != Kind::Circlepack {
                    node_facts.push("commonWhole");
                }
            }
            if kind == Kind::Circlepack {
                "disks"
            } else {
                "rectangles"
            }
        }
        Kind::Orbit => {
            connections("orbits", &["parentChild"]);
            connections("branches", &["parentChild", "linkedItems"]);
            "nodes"
        }
        Kind::Chord => {
            connections(
                "ribbons",
                &[
                    "encodedValue",
                    "linkedItems",
                    "directedLinks",
                    "transferAmounts",
                ],
            );
            if has_links {
                node_facts.extend(["encodedValue", "commonWhole"]);
            }
            "outgoing-arcs"
        }
        Kind::Matrix => {
            connections("cells", &["encodedValue", "linkedItems"]);
            "nodes"
        }
        Kind::Force | Kind::Radial | Kind::Arc => {
            connections("links", &["linkedItems"]);
            if kind == Kind::Force {
                if several {
                    node_facts.push("simulationRule");
                }
                "bodies"
            } else {
                "nodes"
            }
        }
    };
    layers.push(Layer::new(marks, &node_facts));
    describe_layers(Origin::Network, layers)
}

pub fn family_json(bytes: &[u8]) -> Result<Value, String> {
    family(bytes).map_err(String::from)
}

pub(crate) fn family(bytes: &[u8]) -> Result<Value, Refusal> {
    let input = parse_input(bytes)?;
    let graph = Graph::from_input(&input)?;
    let theory = measure::rules(input.kind);
    let (candidates, tiling) = match &input.tiling {
        Some(Object(cfg)) => {
            let (pool, report) = treemap_adaptive::generate(&graph, cfg)?;
            (pool, Some(report))
        }
        None => (legacy_candidates(&graph, input.kind, &theory), None),
    };
    let costs = candidates
        .iter()
        .map(|c| c.metrics.clone())
        .collect::<Vec<_>>();
    let defaults = theory
        .iter()
        .map(|(&k, (weight, _))| (k, *weight))
        .collect::<Vec<_>>();
    let evidence = match &input.intent {
        Some(_) => Some(frames(&input, &graph)?),
        None => None,
    };
    let (chosen, plan) = match &evidence {
        Some(evidence) => crate::intent::choose(input.intent.as_ref(), bytes, &defaults, evidence)?,
        None => (None, None),
    };
    let ranking = rank(chosen.as_ref().unwrap_or(&input.goals), &costs, &defaults)?;
    let receipt = plan.map(|plan| plan.receipt(&ranking, &costs[ranking.selected]));
    let measures = theory
        .into_iter()
        .map(|(k, (_, definition))| (k, definition))
        .collect::<BTreeMap<_, _>>();
    let mut report =
        json!({"kind":input.kind,"candidates":candidates,"ranking":ranking,"measures":measures});
    if let Some(receipt) = receipt {
        report["intent"] = receipt;
    }
    if let Some(mut tiling) = tiling {
        let selected = ranking.selected;
        tiling["selectedPlan"] = json!(candidates[selected].name);
        tiling["planType"] = tiling["planTypes"][selected].clone();
        tiling["selectedCosts"] = json!(costs[selected]);
        report["tilingReport"] = tiling;
    }
    Ok(report)
}

fn legacy_candidates<'a>(
    graph: &Graph<'a>,
    kind: Kind,
    theory: &measure::Rules,
) -> Vec<Candidate<'a>> {
    let mut candidates = vec![];
    let mut seen = BTreeSet::new();
    let mut baseline = None;
    for (name, order) in orders(graph) {
        let geometry = Geometry::build(graph, kind, order);
        if !seen.insert(geometry.order.clone()) {
            continue;
        }
        let authored = baseline.get_or_insert_with(|| geometry.marks.clone());
        let metrics = measure::score(kind, graph, &geometry, authored, theory);
        candidates.push(Candidate {
            name: name.into(),
            order: geometry
                .order
                .iter()
                .map(|&i| graph.nodes[i].id.as_str())
                .collect(),
            metrics,
            scene: geometry.scene(graph),
        });
    }
    candidates
}
