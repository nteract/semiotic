#![forbid(unsafe_code)]
pub mod charts;
pub mod feed;
pub mod galton;
mod motion;
mod placement;

use semiotic_chart_core::object::{object, objects, Object};
use serde::{Deserialize, Deserializer, Serialize};
use std::collections::HashSet;

pub const MAX_INPUT_BYTES: usize = 512 * 1024;
pub const MAX_BODIES: usize = 64;
const MAX_TICKS: u32 = 120;
const MAX_EXTENT: i32 = 4096;
const MAX_ALTERNATIVES: usize = 16;
const MAX_EVALUATIONS: u32 = 100_000;

pub use semiotic_chart_core::collection_feed::Refusal;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub enum Chart {
    StreamPhysicsFrame,
    GaltonBoardChart,
    UnitPileChart,
    CollisionSwarmChart,
    EventDropChart,
    PacketFlowChart,
    ProcessFlowChart,
    ChainReactionChart,
    GauntletChart,
    CrucibleChart,
    PhysicsCustomChart,
    FlowCircuitChart,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Priority {
    Separation,
    Fidelity,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Contacts {
    #[default]
    Observe,
    Exchange,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}

impl Point {
    fn squared_distance(self, other: Self) -> u64 {
        let dx = i64::from(self.x) - i64::from(other.x);
        let dy = i64::from(self.y) - i64::from(other.y);
        (dx * dx + dy * dy) as u64
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Rect {
    fn contains(self, p: Point) -> bool {
        (self.left..=self.right).contains(&p.x) && (self.top..=self.bottom).contains(&p.y)
    }

    fn inset(self, radius: i32) -> Self {
        Self {
            left: self.left + radius,
            top: self.top + radius,
            right: self.right - radius,
            bottom: self.bottom - radius,
        }
    }
}

fn supplied_region<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Rect>, D::Error> {
    object(d).map(Some)
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Body {
    pub id: String,
    pub radius: i32,
    #[serde(deserialize_with = "object")]
    pub position: Point,
    #[serde(deserialize_with = "object")]
    pub velocity: Point,
    #[serde(deserialize_with = "object")]
    pub target: Point,
    #[serde(deserialize_with = "objects")]
    pub alternatives: Vec<Point>,
    #[serde(default)]
    pub fixed: bool,
    #[serde(
        default,
        deserialize_with = "supplied_region",
        skip_serializing_if = "Option::is_none"
    )]
    pub region: Option<Rect>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub version: u32,
    pub chart: Chart,
    pub width: i32,
    pub height: i32,
    #[serde(deserialize_with = "object")]
    pub gravity: Point,
    pub ticks: u32,
    pub priority: Priority,
    pub budget: u32,
    #[serde(default)]
    pub contacts: Contacts,
    #[serde(deserialize_with = "objects")]
    pub bodies: Vec<Body>,
}

impl Request {
    fn board(&self) -> Rect {
        Rect {
            left: 0,
            top: 0,
            right: self.width,
            bottom: self.height,
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        self.check().map_err(String::from)
    }

    /// `validate`, telling a request with no bodies yet apart from a wrong one.
    pub fn check(&self) -> Result<(), Refusal> {
        if self.version != 1 {
            return Err("expected physics request version 1".into());
        }
        if !(2..=MAX_EXTENT).contains(&self.width) || !(2..=MAX_EXTENT).contains(&self.height) {
            return Err("board dimensions must be in 2..4096".into());
        }
        if self.ticks > MAX_TICKS || !(1..=MAX_EVALUATIONS).contains(&self.budget) {
            return Err("ticks must be in 0..120 and budget in 1..100000".into());
        }
        if !(-256..=256).contains(&self.gravity.x) || !(-256..=256).contains(&self.gravity.y) {
            return Err("gravity components must be in -256..256".into());
        }
        if self.bodies.is_empty() {
            return Err(Refusal::Empty("expected 1..64 bodies"));
        }
        if self.bodies.len() > MAX_BODIES {
            return Err("expected 1..64 bodies".into());
        }
        let mut ids = HashSet::new();
        let board = self.board();
        for body in &self.bodies {
            if body.id.trim().is_empty()
                || body.id.len() > 128
                || body.id.chars().any(char::is_control)
            {
                return Err(
                    "body id must be nonblank, without control characters, and at most 128 bytes"
                        .into(),
                );
            }
            if !ids.insert(&body.id) {
                return Err(format!("duplicate body id: {}", body.id).into());
            }
            let region = body.region.unwrap_or(board);
            if region.left < 0
                || region.top < 0
                || region.right > self.width
                || region.bottom > self.height
                || region.right < region.left
                || region.bottom < region.top
            {
                return Err(format!("invalid confinement region on {}", body.id).into());
            }
            if !(1..=MAX_EXTENT / 2).contains(&body.radius) {
                return Err(format!("invalid radius on {}", body.id).into());
            }
            let centers = region.inset(body.radius);
            if !centers.contains(body.position)
                || body.alternatives.iter().any(|p| !centers.contains(*p))
            {
                return Err(
                    format!("body center leaves its radius-inset region on {}", body.id).into(),
                );
            }
            if !board.contains(body.target) {
                return Err(format!("target lies outside board on {}", body.id).into());
            }
            if !(-4096..=4096).contains(&body.velocity.x)
                || !(-4096..=4096).contains(&body.velocity.y)
            {
                return Err(format!("invalid velocity on {}", body.id).into());
            }
            if body.alternatives.len() > MAX_ALTERNATIVES
                || body.fixed
                    && (body.velocity != (Point { x: 0, y: 0 }) || !body.alternatives.is_empty())
            {
                return Err(
                    format!("invalid alternatives or fixed body velocity on {}", body.id).into(),
                );
            }
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
pub struct State {
    pub x: i32,
    pub y: i32,
    pub vx: i32,
    pub vy: i32,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize)]
pub struct Score {
    pub overlaps: u64,
    pub penetration: u64,
    pub displacement: u64,
}

impl Score {
    fn key(self, priority: Priority) -> [u64; 3] {
        match priority {
            Priority::Separation => [self.overlaps, self.penetration, self.displacement],
            Priority::Fidelity => [self.displacement, self.overlaps, self.penetration],
        }
    }
}

#[derive(Debug, Serialize)]
pub struct Stage {
    pub positions: Vec<Point>,
    pub score: Score,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub version: u32,
    pub chart: Chart,
    pub priority: Priority,
    pub trace: Vec<Vec<State>>,
    pub authored: Stage,
    pub local: Stage,
    pub optimized: Stage,
    pub status: &'static str,
    pub evaluated: u32,
    pub local_evaluated: u32,
    pub effective_budget: u32,
    pub search_space: Option<u64>,
}

impl Report {
    /// An observed update witnesses simulation even if stationary bodies keep
    /// their positions. A zero-tick placement has no simulated step to inspect.
    pub fn semantic_frames(&self) -> Result<semiotic_chart_core::frames::Report, String> {
        trajectory_frames(&self.trace)
    }
}

fn trajectory_frames(trace: &[Vec<State>]) -> Result<semiotic_chart_core::frames::Report, String> {
    use semiotic_chart_core::frames::{describe_layers, Layer, Origin};
    let facts: &[&str] = if trace.len() > 1 {
        &["simulationRule", "orderedObservations"]
    } else {
        &[]
    };
    describe_layers(Origin::Physics, vec![Layer::new("trajectory", facts)])
}

use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};

impl LayoutKernel for &Request {
    type Geometry = Report;
    type Error = String;

    fn layout(self) -> Result<LayoutResult<Report>, String> {
        self.validate()?;
        let geometry = placement::solve(self, motion::trajectory(self));
        Ok(finish(geometry, |report| {
            let positions = &report.optimized.positions;
            let errors = positions.len().abs_diff(self.bodies.len())
                + self
                    .bodies
                    .iter()
                    .zip(positions)
                    .filter(|(body, p)| {
                        !body
                            .region
                            .unwrap_or_else(|| self.board())
                            .inset(body.radius)
                            .contains(**p)
                            || (body.fixed && **p != body.position)
                    })
                    .count();
            let cost = report.optimized.score.key(self.priority)[0];
            let bound = if report.status == "exhaustive" {
                cost
            } else {
                0
            };
            (
                errors,
                Some(cost.into()),
                bound.into(),
                report.evaluated as usize,
            )
        }))
    }
}

pub fn solve(request: &Request) -> Result<Report, String> {
    request.layout().map(|(geometry, _, _)| geometry)
}

fn parse_request(input: &[u8]) -> Result<Request, String> {
    if input.len() > MAX_INPUT_BYTES {
        return Err("input exceeds 512 KiB".into());
    }
    let Object(request) = serde_json::from_slice(input).map_err(|err| err.to_string())?;
    Ok(request)
}

pub fn solve_json(input: &[u8]) -> Result<Report, String> {
    solve(&parse_request(input)?)
}

/// Observe the trace without searching over alternative terminal placements.
pub fn semantic_frames_json(input: &[u8]) -> Result<semiotic_chart_core::frames::Report, String> {
    let request = parse_request(input)?;
    request.validate()?;
    trajectory_frames(&motion::trajectory(&request))
}
