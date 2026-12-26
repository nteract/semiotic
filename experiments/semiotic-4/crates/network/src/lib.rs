#![forbid(unsafe_code)]

#[cfg(not(target_arch = "wasm32"))]
pub mod delivery;
#[cfg(not(target_arch = "wasm32"))]
pub use semiotic_chart_core::service::{
    ChartEvidence, ChartPage, ChartReading, ChartTable, RenderedChart,
};

/// Render native source JSON in process, with its accessible label and first table page.
#[cfg(not(target_arch = "wasm32"))]
pub fn render_chart(input: &[u8]) -> Result<RenderedChart, String> {
    let bytes = delivery::render(input, delivery::Output::Evidence)?;
    serde_json::from_slice(&bytes).map_err(|error| error.to_string())
}

/// Read a bounded page of the same source without generating another SVG.
#[cfg(not(target_arch = "wasm32"))]
pub fn semantic_page(input: &[u8], offset: usize, limit: usize) -> Result<ChartPage, String> {
    let bytes = delivery::render(input, delivery::Output::Page(offset, limit))?;
    serde_json::from_slice(&bytes).map_err(|error| error.to_string())
}
pub use semiotic_chart_core::collection_feed::Refusal;
pub mod author;
pub mod circlepack_optimal;
pub mod circular_optimal;
pub mod dag_optimal;
pub mod families;
mod flow_scene;
pub mod goals;
mod graph;
mod intent;
mod motion_routes;
mod process_components;
pub mod process_dp;
mod process_hub;
mod process_inventory;
pub mod process_optimal;
mod process_paths;
pub mod returns;
mod search;
mod transfer_totals;
pub use returns::returns_json;
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use semiotic_chart_core::object::{objects, Object};
use serde::{Deserialize, Deserializer, Serialize};

/// Sort with one compiled copy of the sort for each element type. The
/// standard sort is compiled again for every closure it is given, about 9 KB
/// each time. These hand the closure over by reference, so every caller that
/// orders node indices shares one copy. The order is the standard stable
/// sort's: the same comparisons decide it.
pub(crate) fn sort_by<T>(items: &mut [T], mut order: impl FnMut(&T, &T) -> std::cmp::Ordering) {
    #[inline(never)]
    fn shared<T>(items: &mut [T], order: &mut dyn FnMut(&T, &T) -> std::cmp::Ordering) {
        items.sort_by(order)
    }
    shared(items, &mut order)
}

/// `sort_by` for a key read from each item.
pub(crate) fn sort_by_key<T, K: Ord>(items: &mut [T], mut key: impl FnMut(&T) -> K) {
    sort_by(items, |a, b| key(a).cmp(&key(b)))
}

pub const MAX_INPUT_BYTES: usize = 512 * 1024;
const MAX_NODES: usize = 128;
const MAX_EDGES: usize = 256;
const MAX_BUDGET: u32 = 100_000;
const MAX_TERM_VISITS: usize = 10_000_000;
const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;
const fn default_budget() -> u32 {
    20_000
}

/// Decode the same bounded object envelope for each network optimization profile.
fn solve_kernel_json<K>(bytes: &[u8]) -> Result<LayoutResult<serde_json::Value>, Refusal>
where
    K: serde::de::DeserializeOwned + LayoutKernel<Geometry = serde_json::Value, Error = Refusal>,
{
    if bytes.len() > MAX_INPUT_BYTES {
        return Err("input exceeds 512 KiB".into());
    }
    let Object(input): Object<K> = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    input.layout()
}

fn permutation_errors(order: impl IntoIterator<Item = usize>, len: usize) -> usize {
    let mut seen = vec![false; len];
    let mut invalid = 0;
    for node in order {
        match seen.get_mut(node) {
            Some(slot) if !*slot => *slot = true,
            _ => invalid += 1,
        }
    }
    invalid + seen.iter().filter(|&&present| !present).count()
}

// Optional wire fields may be omitted. A present field must have its declared type.
fn present<'de, T: Deserialize<'de>, D: Deserializer<'de>>(d: D) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

/// Fixed-unit prices shared by the additional network optimality profiles.
pub(crate) fn algorithm_price<'de, D: serde::Deserializer<'de>>(d: D) -> Result<u64, D::Error> {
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
            "expected boolean or integer price in 0..1000",
        )),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Process,
    Circular,
    Dag,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Priority {
    #[default]
    Crossings,
    Groups,
    Clearance,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    #[default]
    Top,
    Bottom,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Node {
    pub id: String,
    #[serde(default, deserialize_with = "present")]
    pub label: Option<String>,
    #[serde(default, deserialize_with = "present")]
    pub group: Option<String>,
    #[serde(default, deserialize_with = "present")]
    pub layer: Option<u32>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Edge {
    pub id: String,
    pub source: String,
    pub target: String,
    pub value: u32,
    #[serde(default, deserialize_with = "present")]
    pub start_time: Option<u32>,
    #[serde(default, deserialize_with = "present")]
    pub end_time: Option<u32>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Request {
    pub version: u32,
    pub kind: Kind,
    #[serde(default)]
    pub priority: Priority,
    #[serde(deserialize_with = "objects")]
    pub nodes: Vec<Node>,
    #[serde(deserialize_with = "objects")]
    pub edges: Vec<Edge>,
    #[serde(default, deserialize_with = "present")]
    pub overflow_side: Option<Side>,
    #[serde(default, deserialize_with = "present")]
    pub overflow_gap: Option<u32>,
    #[serde(default = "default_budget")]
    pub budget: u32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Score {
    pub crossings: u64,
    pub grouping: u64,
    pub obstructions: u64,
    pub span: u64,
}
impl Score {
    fn key(self, priority: Priority) -> [u64; 4] {
        match priority {
            Priority::Crossings => [self.crossings, self.grouping, self.obstructions, self.span],
            Priority::Groups => [self.grouping, self.crossings, self.obstructions, self.span],
            Priority::Clearance => [self.obstructions, self.crossings, self.grouping, self.span],
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stage {
    pub order: Vec<Vec<String>>,
    pub score: Score,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkNode {
    pub id: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    pub layer: usize,
    pub incoming: u64,
    pub outgoing: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkEdge {
    pub id: String,
    pub source: String,
    pub target: String,
    pub value: u32,
    pub route: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_time: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_time: Option<u32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkFrame {
    pub nodes: Vec<NetworkNode>,
    pub edges: Vec<NetworkEdge>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overflow_side: Option<Side>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overflow_gap: Option<u32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    pub version: u32,
    pub kind: Kind,
    pub priority: Priority,
    pub graph: NetworkFrame,
    pub blocks: Vec<Vec<String>>,
    pub status: &'static str,
    pub evaluated: u32,
    pub local_evaluated: u32,
    pub effective_budget: u32,
    pub search_space: Option<u64>,
    pub authored: Stage,
    pub local: Stage,
    pub optimized: Stage,
}

impl Layout {
    /// Describe the normalized graph. DAG edge weights alone do not establish
    /// a transferred quantity. Node categories and edge facts have separate witnesses.
    pub fn semantic_frames(&self) -> Result<semiotic_chart_core::frames::Report, String> {
        network_frames(
            self.kind,
            self.graph.nodes.iter().any(|node| node.group.is_some()),
            !self.graph.edges.is_empty(),
            false,
        )
    }
}

fn network_frames(
    kind: Kind,
    has_groups: bool,
    has_edges: bool,
    sankey: bool,
) -> Result<semiotic_chart_core::frames::Report, String> {
    use semiotic_chart_core::frames::{describe_layers, Layer, Origin};
    let nodes: &[&str] = if has_groups {
        &["categoryMembership"]
    } else {
        &[]
    };
    let edges: &[&str] = match (kind, has_edges) {
        (_, false) => &[],
        // A process models each transfer as a strictly ordered start and end.
        (Kind::Process, true) => &[
            "linkedItems",
            "directedLinks",
            "transferAmounts",
            "encodedValue",
            "orderedObservations",
        ],
        (Kind::Dag, true) if !sankey => &["linkedItems", "directedLinks"],
        (_, true) => &[
            "linkedItems",
            "directedLinks",
            "transferAmounts",
            "encodedValue",
        ],
    };
    describe_layers(
        Origin::Network,
        vec![Layer::new("nodes", nodes), Layer::new("edges", edges)],
    )
}

impl LayoutKernel for &Request {
    type Geometry = Layout;
    type Error = String;

    fn layout(self) -> Result<LayoutResult<Layout>, String> {
        let graph = graph::Graph::admit(self)?;
        Ok(finish(search::solve(self, &graph), |layout| {
            let mut errors = layout.blocks.len().abs_diff(layout.optimized.order.len());
            for (expected, actual) in layout.blocks.iter().zip(&layout.optimized.order) {
                let mut want: Vec<_> = expected.iter().collect();
                let mut got: Vec<_> = actual.iter().collect();
                want.sort_unstable();
                got.sort_unstable();
                errors += usize::from(got != want);
            }
            let cost = layout.optimized.score.key(self.priority)[0];
            let bound = if layout.status == "exhaustive" {
                cost
            } else {
                0
            };
            (
                errors,
                Some(cost.into()),
                bound.into(),
                layout.evaluated as usize,
            )
        }))
    }
}

pub fn layout(request: &Request) -> Result<Layout, String> {
    request.layout().map(|(geometry, _, _)| geometry)
}

/// A version 1 request as the wire carries it. `Request` is what the solver
/// reads: the same members with the priority decided and no intent.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct WireRequest {
    version: u32,
    kind: Kind,
    #[serde(default, deserialize_with = "present")]
    priority: Option<Priority>,
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Node>,
    #[serde(deserialize_with = "objects")]
    edges: Vec<Edge>,
    #[serde(default, deserialize_with = "present")]
    overflow_side: Option<Side>,
    #[serde(default, deserialize_with = "present")]
    overflow_gap: Option<u32>,
    #[serde(default = "default_budget")]
    budget: u32,
    #[serde(default, deserialize_with = "present")]
    intent: Option<semiotic_chart_core::intent::Intent>,
}

/// What a version 1 request says about intent: the intent, the layer facts
/// its aims are checked against, and whether the request set `priority`.
struct Stated {
    intent: semiotic_chart_core::intent::Intent,
    frames: semiotic_chart_core::frames::Report,
    authored: bool,
}

fn parse_wire(input: &[u8]) -> Result<(Request, Option<Stated>), String> {
    if input.len() > MAX_INPUT_BYTES {
        return Err("input exceeds 512 KiB".into());
    }
    let Object(wire): Object<WireRequest> =
        serde_json::from_slice(input).map_err(|err| err.to_string())?;
    let stated = match wire.intent {
        None => None,
        Some(intent) => Some(Stated {
            frames: network_frames(
                wire.kind,
                wire.nodes.iter().any(|node| node.group.is_some()),
                !wire.edges.is_empty(),
                false,
            )?,
            authored: wire.priority.is_some(),
            intent,
        }),
    };
    // A stated priority stands. Without one the first aim that has a
    // priority chooses it, and without that the default applies as before.
    let chosen = || {
        let stated = stated.as_ref()?;
        intent::priority(&stated.intent, wire.kind, &stated.frames)
    };
    let priority = wire.priority.or_else(chosen).unwrap_or_default();
    let request = Request {
        version: wire.version,
        kind: wire.kind,
        priority,
        nodes: wire.nodes,
        edges: wire.edges,
        overflow_side: wire.overflow_side,
        overflow_gap: wire.overflow_gap,
        budget: wire.budget,
    };
    Ok((request, stated))
}

fn parse_request(input: &[u8]) -> Result<Request, String> {
    parse_wire(input).map(|(request, _)| request)
}

/// A layout beside what it did with the request's intent.
#[derive(Debug, Serialize)]
pub struct Reported {
    #[serde(flatten)]
    pub layout: Layout,
    /// Present when the request stated an intent.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intent: Option<serde_json::Value>,
}

/// Lay out a version 1 request. An `intent` in the request chooses the
/// priority when the request states none. `reported_layout_json` also
/// returns what each aim chose.
pub fn layout_json(input: &[u8]) -> Result<Layout, String> {
    layout(&parse_request(input)?)
}

pub fn reported_layout_json(input: &[u8]) -> Result<Reported, String> {
    let (request, stated) = parse_wire(input)?;
    let layout = layout(&request)?;
    let intent = stated.map(|stated| {
        intent::priority_receipt(&stated.intent, &stated.frames, stated.authored, &layout)
    });
    Ok(Reported { layout, intent })
}

/// Query the same admitted wire data without scoring layout candidates.
pub fn semantic_frames_json(input: &[u8]) -> Result<semiotic_chart_core::frames::Report, String> {
    let tag = author::profile(input)?;
    if tag.version.is_none() {
        return match tag.kind.as_str() {
            "process" | "sankey" | "circular" | "dag" => author::semantic_frames_json(input),
            _ => families::semantic_frames_json(input),
        };
    }
    let request = parse_request(input)?;
    let ends = graph::indexed_edges(&request)?;
    graph::layer_blocks(&request, &ends, false)?;
    network_frames(
        request.kind,
        request.nodes.iter().any(|node| node.group.is_some()),
        !ends.is_empty(),
        false,
    )
}
