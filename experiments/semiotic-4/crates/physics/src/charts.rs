//! Compile measured chart data into the bounded disk model used by the proof checker.
mod programs;
mod routes;
use crate::{
    Body, Chart, Contacts, Point, Priority, Rect, Refusal, Request, MAX_BODIES, MAX_INPUT_BYTES,
};
use semiotic_chart_core::object::{object, objects, Object};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};

const W: i32 = 320;
const H: i32 = 180;
const R: i32 = 9;
const MAX_SOURCE_ROWS: usize = 4096;
fn pt(x: i32, y: i32) -> Point {
    Point { x, y }
}
fn board() -> Rect {
    Rect {
        left: 8,
        top: 14,
        right: W - 8,
        bottom: H - 14,
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Source {
    version: u32,
    priority: Priority,
    budget: u32,
    #[serde(deserialize_with = "object")]
    recipe: Recipe,
}

#[derive(Deserialize)]
#[serde(tag = "chart", content = "spec", deny_unknown_fields)]
#[expect(
    clippy::enum_variant_names,
    reason = "Wire tags use the full public chart names."
)]
enum Recipe {
    UnitPileChart(Object<Pile>),
    GaltonBoardChart(Object<Binned>),
    EventDropChart(Object<Windows>),
    CollisionSwarmChart(Object<Swarm>),
    ProcessFlowChart(Object<Stages>),
    PacketFlowChart(Object<routes::Flow>),
    ChainReactionChart(Object<programs::Chain>),
    GauntletChart(Object<programs::Gates>),
    CrucibleChart(Object<programs::Crucible>),
    FlowCircuitChart(Object<routes::Circuit>),
    PhysicsCustomChart(Object<Custom>),
}

macro_rules! record {
    ($name:ident { $($fields:tt)* }) => {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields, rename_all="camelCase")]
        pub(super) struct $name { $($fields)* }
    }
}
pub(super) use record;
record!(PileRow {
    id: String,
    category: String,
    value: u32
});
record!(Pile {
    unit_value: u32,
    #[serde(deserialize_with = "objects")]
    data: Vec<PileRow>
});
record!(ValueRow {
    id: String,
    value: i32
});
record!(Binned {
    extent: [i32;2],
    bins: usize,
    #[serde(deserialize_with = "objects")]
    data: Vec<ValueRow>
});
record!(Event {
    id: String,
    time: u32,
    watermark_at_arrival: u32
});
record!(Windows {
    width: u32,
    #[serde(deserialize_with = "objects")]
    data: Vec<Event>
});
record!(Observation {
    id: String,
    x: i32,
    group: String
});
record!(Swarm {
    extent: [i32;2],
    #[serde(deserialize_with = "objects")]
    data: Vec<Observation>
});
record!(StageRow {
    id: String,
    stage: String,
    work: u32
});
record!(Stages {
    stages: Vec<String>,
    #[serde(deserialize_with = "objects")]
    data: Vec<StageRow>
});
record!(CustomRow {
    id: String,
    #[serde(deserialize_with = "object")]
    start: Point,
    #[serde(deserialize_with = "object")]
    velocity: Point,
    #[serde(deserialize_with = "object")]
    target: Point,
    radius: i32,
    fixed: bool,
    #[serde(deserialize_with = "objects")]
    sites: Vec<Point>
});
record!(Custom {
    #[serde(deserialize_with = "object")]
    gravity: Point,
    #[serde(deserialize_with = "objects")]
    data: Vec<CustomRow>
});

fn require(condition: bool, message: &str) -> Result<(), Refusal> {
    if condition {
        Ok(())
    } else {
        Err(message.into())
    }
}
/// A list a chart is drawn from must hold something. An empty one is the
/// only refusal a live chart waits out.
fn some(present: bool, message: &'static str) -> Result<(), Refusal> {
    if present {
        Ok(())
    } else {
        Err(Refusal::Empty(message))
    }
}
fn valid_id(id: &str) -> bool {
    !id.trim().is_empty() && id.len() <= 128 && !id.chars().any(char::is_control)
}
fn distinct<'a>(ids: impl Iterator<Item = &'a str>) -> Result<(), Refusal> {
    let mut seen = HashSet::new();
    for id in ids {
        require(
            valid_id(id) && seen.insert(id),
            "invalid or duplicate source identifier",
        )?;
    }
    Ok(())
}
fn names<'a>(values: impl Iterator<Item = &'a str>) -> Result<Vec<String>, Refusal> {
    let mut list = Vec::new();
    for value in values {
        require(valid_id(value), "invalid category")?;
        if !list.iter().any(|v| v == value) {
            require(list.len() < 8, "expected one to eight categories")?;
            list.push(value.to_string());
        }
    }
    some(!list.is_empty(), "expected one to eight categories")?;
    Ok(list)
}
fn slot(names: &[String], id: &str) -> Result<usize, Refusal> {
    names
        .iter()
        .position(|s| s == id)
        .ok_or_else(|| format!("unknown category or endpoint: {id}").into())
}
fn span(extent: [i32; 2]) -> Result<i64, Refusal> {
    let d = i64::from(extent[1]) - i64::from(extent[0]);
    require(d > 0, "extent must be increasing")?;
    Ok(d)
}
fn partition(i: usize, n: usize, vertical: bool) -> Rect {
    let mut b = board();
    let (lo, hi) = if vertical {
        (b.left, b.right)
    } else {
        (b.top, b.bottom)
    };
    let cut = |k: usize| lo + (hi - lo) * k as i32 / n as i32;
    if vertical {
        b.left = cut(i);
        b.right = cut(i + 1);
    } else {
        b.top = cut(i);
        b.bottom = cut(i + 1);
    }
    b
}

struct Projection {
    request: Request,
    zones: Vec<Value>,
    paths: Vec<Value>,
    pins: Vec<Value>,
    labels: BTreeMap<String, String>,
    semantics: Vec<Value>,
}
impl Projection {
    fn new(chart: Chart, priority: Priority, budget: u32) -> Self {
        Self {
            request: Request {
                version: 1,
                chart,
                width: W,
                height: H,
                gravity: pt(0, 2),
                ticks: 16,
                priority,
                budget,
                contacts: Contacts::Observe,
                bodies: vec![],
            },
            zones: vec![],
            paths: vec![],
            pins: vec![],
            labels: BTreeMap::new(),
            semantics: vec![],
        }
    }
    fn zone(&mut self, name: &str, b: Rect) {
        self.zones.push(
            json!({"label":name,"left":b.left,"right":b.right,"top":b.top,"bottom":b.bottom}),
        );
    }
    fn columns(&mut self, labels: &[String]) -> Result<(), Refusal> {
        some(!labels.is_empty(), "expected 1..8 columns")?;
        require(labels.len() <= 8, "expected 1..8 columns")?;
        for (i, label) in labels.iter().enumerate() {
            self.zone(label, partition(i, labels.len(), true));
        }
        Ok(())
    }
    fn add(&mut self, body: Body, label: String, evidence: Value) -> Result<(), Refusal> {
        require(
            self.request.bodies.len() < MAX_BODIES,
            "chart expands beyond 64 bodies",
        )?;
        self.labels.insert(body.id.clone(), label);
        self.semantics.push(evidence);
        self.request.bodies.push(body);
        Ok(())
    }
    fn drop(
        &mut self,
        id: String,
        category: &str,
        region: Rect,
        r: i32,
        evidence: Value,
    ) -> Result<(), Refusal> {
        let x = (region.left + region.right) / 2;
        let y = region.bottom - r;
        let dx = 2 * r;
        let mut sites = vec![pt(x, y), pt(x, y - dx)];
        for xx in [x - dx, x + dx] {
            if xx >= region.left + r && xx <= region.right - r {
                sites.push(pt(xx, y));
            }
        }
        self.add(
            Body {
                id: id.clone(),
                radius: r,
                position: pt(x, region.top + r + 1),
                velocity: pt(0, 0),
                target: pt(x, y),
                alternatives: sites,
                region: Some(region),
                fixed: false,
            },
            format!("{id} · {category}"),
            evidence,
        )
    }
}

impl Recipe {
    fn chart(&self) -> Chart {
        match self {
            Self::UnitPileChart(_) => Chart::UnitPileChart,
            Self::GaltonBoardChart(_) => Chart::GaltonBoardChart,
            Self::EventDropChart(_) => Chart::EventDropChart,
            Self::CollisionSwarmChart(_) => Chart::CollisionSwarmChart,
            Self::ProcessFlowChart(_) => Chart::ProcessFlowChart,
            Self::PacketFlowChart(_) => Chart::PacketFlowChart,
            Self::ChainReactionChart(_) => Chart::ChainReactionChart,
            Self::GauntletChart(_) => Chart::GauntletChart,
            Self::CrucibleChart(_) => Chart::CrucibleChart,
            Self::FlowCircuitChart(_) => Chart::FlowCircuitChart,
            Self::PhysicsCustomChart(_) => Chart::PhysicsCustomChart,
        }
    }
    /// What a source states apart from its rows. A compile stops at the empty
    /// list before it reads these, so a waiting chart checks them on its own.
    fn declared(&self) -> Result<(), Refusal> {
        match self {
            Self::CrucibleChart(Object(s)) => programs::declared_combines(s),
            Self::GauntletChart(Object(s)) => programs::declared_removals(s),
            Self::FlowCircuitChart(Object(s)) => routes::declared_pipes(s),
            _ => Ok(()),
        }
    }
    fn build(self, p: &mut Projection) -> Result<(), Refusal> {
        match self {
            Self::UnitPileChart(Object(s)) => pile(s, p),
            Self::GaltonBoardChart(Object(s)) => galton(s, p),
            Self::EventDropChart(Object(s)) => event_drop(s, p),
            Self::CollisionSwarmChart(Object(s)) => swarm(s, p),
            Self::ProcessFlowChart(Object(s)) => process(s, p),
            Self::PacketFlowChart(Object(s)) => routes::packets(s, p),
            Self::ChainReactionChart(Object(s)) => programs::chain(s, p),
            Self::GauntletChart(Object(s)) => programs::gauntlet(s, p),
            Self::CrucibleChart(Object(s)) => programs::crucible(s, p),
            Self::FlowCircuitChart(Object(s)) => routes::circuit(s, p),
            Self::PhysicsCustomChart(Object(s)) => custom(s, p),
        }
    }
}

/// A chart source compiled to the disk model, with what its drawing shows
/// beside the bodies.
pub struct Projected {
    pub request: Request,
    zones: Vec<Value>,
    paths: Vec<Value>,
    pins: Vec<Value>,
    labels: BTreeMap<String, String>,
    semantics: Vec<Value>,
}

impl Projected {
    /// The wire form: `request`, `semantics` and the drawing `context`.
    pub fn into_json(self) -> Value {
        json!({"request":self.request,"semantics":self.semantics,"context":{"zones":self.zones,"paths":self.paths,"pins":self.pins,"bodyLabels":self.labels}})
    }
}

fn read(bytes: &[u8]) -> Result<Source, Refusal> {
    require(bytes.len() <= MAX_INPUT_BYTES, "source exceeds 512 KiB")?;
    let Object(source): Object<Source> =
        serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    require(source.version == 1, "unknown chart source version")?;
    Ok(source)
}

fn compile(source: Source) -> Result<Projected, Refusal> {
    let mut p = Projection::new(source.recipe.chart(), source.priority, source.budget);
    source.recipe.build(&mut p)?;
    p.request.check()?;
    let Projection {
        request,
        zones,
        paths,
        pins,
        labels,
        semantics,
    } = p;
    Ok(Projected {
        request,
        zones,
        paths,
        pins,
        labels,
        semantics,
    })
}

/// Compile a chart source once. The request it yields is the one `solve` takes.
pub fn project(bytes: &[u8]) -> Result<Projected, Refusal> {
    compile(read(bytes)?)
}

/// Whether a source with no rows yet can become a chart once they arrive.
/// It can when the only thing wrong is that the list it draws from is empty.
/// The lists a compile never reaches without rows are checked here.
pub fn pending(bytes: &[u8]) -> Result<(), Refusal> {
    let source = read(bytes)?;
    let budget = source.budget;
    let declared = source.recipe.declared();
    match compile(source) {
        Ok(_) => Ok(()),
        Err(Refusal::Empty(_)) => {
            require((1..=100_000).contains(&budget), "budget must be 1..100000")?;
            declared
        }
        Err(refusal) => Err(refusal),
    }
}

pub fn project_json(bytes: &[u8]) -> Result<Value, String> {
    Ok(project(bytes)?.into_json())
}
pub fn compile_json(bytes: &[u8]) -> Result<Value, String> {
    Ok(project_json(bytes)?["request"].take())
}

fn pile(s: Pile, p: &mut Projection) -> Result<(), Refusal> {
    require(s.unit_value > 0, "unitValue must be positive")?;
    require(
        s.data.len() <= MAX_SOURCE_ROWS,
        "expected at most 4096 pile rows",
    )?;
    distinct(s.data.iter().map(|v| v.id.as_str()))?;
    let cats = names(s.data.iter().map(|d| d.category.as_str()))?;
    p.columns(&cats)?;
    for d in s.data {
        let region = partition(slot(&cats, &d.category)?, cats.len(), true);
        for i in 0..d.value.div_ceil(s.unit_value) {
            let amount = (d.value - i * s.unit_value).min(s.unit_value);
            // Round an area-proportional radius to the closest positive integer.
            let radius = ((R as f64) * (f64::from(amount) / f64::from(s.unit_value)).sqrt())
                .round()
                .max(1.0) as i32;
            let id = format!("{}-{i}", d.id);
            p.drop(
                id.clone(),
                &d.category,
                region,
                radius,
                json!({"id":id,"sourceId":d.id,"category":d.category,"amount":amount}),
            )?;
        }
    }
    Ok(())
}
fn galton(s: Binned, p: &mut Projection) -> Result<(), Refusal> {
    distinct(s.data.iter().map(|v| v.id.as_str()))?;
    require((2..=8).contains(&s.bins), "expected 2..8 bins")?;
    let range = span(s.extent)?;
    let bins = (0..s.bins)
        .map(|i| format!("Bin {}", i + 1))
        .collect::<Vec<_>>();
    p.columns(&bins)?;
    for d in s.data {
        let offset = (i64::from(d.value) - i64::from(s.extent[0])).clamp(0, range);
        let bin = ((offset * s.bins as i64 / range) as usize).min(s.bins - 1);
        p.drop(
            d.id.clone(),
            &bins[bin],
            partition(bin, bins.len(), true),
            R,
            json!({"id":d.id,"value":d.value,"bin":bin}),
        )?;
    }
    Ok(())
}
fn event_drop(s: Windows, p: &mut Projection) -> Result<(), Refusal> {
    require(s.width > 0, "window width must be positive")?;
    distinct(s.data.iter().map(|v| v.id.as_str()))?;
    let lowest = s
        .data
        .iter()
        .map(|d| d.time / s.width)
        .min()
        .ok_or(Refusal::Empty("expected events"))?;
    let highest = s.data.iter().map(|d| d.time / s.width).max().unwrap();
    let n = u64::from(highest - lowest) + 1;
    require(n <= 7, "more than seven event windows")?;
    let mut labels: Vec<_> = (0..n)
        .map(|i| format!("Window {}", (u64::from(lowest) + i) * u64::from(s.width)))
        .collect();
    labels.push("Late arrivals".into());
    p.columns(&labels)?;
    for d in s.data {
        let window = d.time / s.width;
        let late =
            (u64::from(window) + 1) * u64::from(s.width) <= u64::from(d.watermark_at_arrival);
        let i = if late {
            n as usize
        } else {
            (window - lowest) as usize
        };
        p.drop(
            d.id.clone(),
            &labels[i],
            partition(i, labels.len(), true),
            R,
            json!({"id":d.id,"time":d.time,"window":window,"late":late}),
        )?;
    }
    Ok(())
}
fn swarm(s: Swarm, p: &mut Projection) -> Result<(), Refusal> {
    let range = span(s.extent)?;
    distinct(s.data.iter().map(|d| d.id.as_str()))?;
    let groups = names(s.data.iter().map(|d| d.group.as_str()))?;
    require(groups.len() <= 4, "swarm supports up to four group lanes")?;
    p.request.gravity = pt(0, 0);
    p.request.contacts = Contacts::Exchange;
    for (i, id) in groups.iter().enumerate() {
        p.zone(id, partition(i, groups.len(), false));
    }
    for d in s.data {
        require(
            d.x >= s.extent[0] && d.x <= s.extent[1],
            "swarm value outside extent",
        )?;
        let x = 20 + ((i64::from(d.x) - i64::from(s.extent[0])) * i64::from(W - 40) / range) as i32;
        let mut lane = partition(slot(&groups, &d.group)?, groups.len(), false);
        lane.left = x - R;
        lane.right = x + R;
        let y = (lane.top + lane.bottom) / 2;
        let sites = [y - 2 * R, y + 2 * R]
            .into_iter()
            .filter(|a| *a >= lane.top + R && *a <= lane.bottom - R)
            .map(|yy| pt(x, yy))
            .collect();
        p.add(
            Body {
                id: d.id.clone(),
                radius: R,
                position: pt(x, y),
                target: pt(x, y),
                velocity: pt(0, 0),
                region: Some(lane),
                alternatives: sites,
                fixed: false,
            },
            format!("{} · {} · {}", d.id, d.group, d.x),
            json!({"id":d.id,"group":d.group,"x":d.x}),
        )?;
    }
    Ok(())
}
fn process(s: Stages, p: &mut Projection) -> Result<(), Refusal> {
    // Stages are configuration. A later data batch cannot add a column.
    require(!s.stages.is_empty(), "expected 1..8 columns")?;
    distinct(s.stages.iter().map(String::as_str))?;
    p.columns(&s.stages)?;
    distinct(s.data.iter().map(|d| d.id.as_str()))?;
    for d in s.data {
        let idx = slot(&s.stages, &d.stage)?;
        p.drop(
            d.id.clone(),
            &d.stage,
            partition(idx, s.stages.len(), true),
            R,
            json!({"id":d.id,"stage":d.stage,"work":d.work}),
        )?;
    }
    Ok(())
}
fn custom(s: Custom, p: &mut Projection) -> Result<(), Refusal> {
    p.request.gravity = s.gravity;
    p.request.contacts = Contacts::Exchange;
    for d in s.data {
        let id = d.id.clone();
        p.add(
            Body {
                id: d.id,
                radius: d.radius,
                position: d.start,
                velocity: d.velocity,
                target: d.target,
                alternatives: d.sites,
                region: None,
                fixed: d.fixed,
            },
            id.clone(),
            json!({"id":id,"fixed":d.fixed}),
        )?;
    }
    Ok(())
}
