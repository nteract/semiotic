//! Bounded, deterministic geometry for chart authors. Coordinates are CSS pixels,
//! measured from the top-left. The browser and native consumers call the same solver.
mod atlas;
mod cartesian;
pub use ordinal::gauge;
mod ordinal;
mod spatial;
#[cfg(target_arch = "wasm32")]
mod wasm;
use serde::{Deserialize, Serialize};
use serde_json::{json, value::RawValue, Value};
use std::borrow::Cow;
use std::collections::BTreeSet;
use std::fmt;
/// The kind of refusal a solve ended in, for a caller that branches on it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The request is larger than [`MAX_INPUT_BYTES`].
    InputTooLarge,
    /// The request is not the JSON its chart reads.
    Malformed,
    /// The chart name is not one this crate solves.
    UnknownChart,
    /// A bound on rows, marks, keys or placement work was passed.
    Limit,
    /// A measured mark has no place in the plot.
    DoesNotFit,
    /// A value is outside what the chart admits.
    Invalid,
}
/// A refused solve. `Display` gives the sentence the browser mount reports,
/// and [`SolveError::refusal`] the kind, so no caller has to read the sentence.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SolveError {
    refusal: Refusal,
    reason: Cow<'static, str>,
}
impl SolveError {
    fn new(refusal: Refusal, reason: impl Into<Cow<'static, str>>) -> Self {
        Self {
            refusal,
            reason: reason.into(),
        }
    }
    pub fn refusal(&self) -> Refusal {
        self.refusal
    }
}
impl fmt::Display for SolveError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.reason)
    }
}
impl std::error::Error for SolveError {}
/// A bare reason is a value the chart does not admit.
impl From<&'static str> for SolveError {
    fn from(reason: &'static str) -> Self {
        Self::new(Refusal::Invalid, reason)
    }
}
pub type Result<T> = std::result::Result<T, SolveError>;
type Point = [f64; 2];
pub const MAX_INPUT_BYTES: usize = 2 * 1024 * 1024;
const MAX_KEY_BYTES: usize = 4 * 1024 * 1024;
const MAX_ROWS: usize = 4096;
const MAX_MARKS: usize = 65_536;
fn check(ok: bool, reason: &'static str) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(reason.into())
    }
}
/// Refuse a request that passes one of the solver's bounds.
fn within(ok: bool, reason: &'static str) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(SolveError::new(Refusal::Limit, reason))
    }
}
fn number(n: f64) -> Result<()> {
    check(
        n.is_finite() && n.abs() <= 1e100,
        "expected a finite number of magnitude at most 1e100",
    )
}
fn names<'a>(items: impl Iterator<Item = &'a str>) -> Result<()> {
    let mut seen = BTreeSet::new();
    for name in items {
        check(
            !name.is_empty() && name.len() <= 256 && seen.insert(name),
            "expected distinct nonempty IDs of at most 256 bytes",
        )?;
    }
    Ok(())
}
#[derive(Deserialize, Clone, Copy)]
#[serde(deny_unknown_fields)]
pub struct Plot {
    pub width: f64,
    pub height: f64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope<'a> {
    plot: Plot,
    chart: String,
    // Decode the selected chart's rows directly from the input. Retaining the
    // raw slice avoids building a second tree of keys, strings and values.
    #[serde(borrow)]
    data: &'a RawValue,
}
#[derive(Serialize)]
pub struct Scene {
    version: u8,
    width: f64,
    height: f64,
    #[serde(skip)]
    key_bytes: usize,
    pub marks: Vec<Mark>,
    pub scales: Vec<Value>,
    pub readings: Vec<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gauge: Option<gauge::Layout>,
}
#[derive(Serialize)]
pub struct Mark {
    pub key: Vec<String>,
    pub role: &'static str,
    #[serde(flatten)]
    pub shape: Shape,
}
#[derive(Serialize)]
#[serde(tag = "shape", rename_all = "camelCase")]
pub enum Shape {
    Path {
        points: Vec<Point>,
        closed: bool,
    },
    Rect {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
    },
    Point {
        x: f64,
        y: f64,
        radius: f64,
    },
    Sector {
        center: Point,
        inner: f64,
        outer: f64,
        start: f64,
        end: f64,
    },
    Text {
        center: Point,
        text: String,
        size: f64,
        width: f64,
        height: f64,
    },
    Polygon {
        rings: Vec<Vec<Point>>,
    },
}
impl Scene {
    fn add(&mut self, role: &'static str, key: &[&str], shape: Shape) -> Result<()> {
        within(self.marks.len() < MAX_MARKS, "scene mark limit exceeded")?;
        self.key_bytes += key.iter().map(|part| part.len()).sum::<usize>();
        within(self.key_bytes <= MAX_KEY_BYTES, "scene key budget exceeded")?;
        self.marks.push(Mark {
            key: key.iter().map(|s| s.to_string()).collect(),
            role,
            shape,
        });
        Ok(())
    }
    fn path(
        &mut self,
        role: &'static str,
        key: &[&str],
        points: Vec<Point>,
        closed: bool,
    ) -> Result<()> {
        self.add(role, key, Shape::Path { points, closed })
    }
    fn point(&mut self, role: &'static str, key: &[&str], p: Point, r: f64) -> Result<()> {
        self.add(
            role,
            key,
            Shape::Point {
                x: p[0],
                y: p[1],
                radius: r,
            },
        )
    }
    fn rect(&mut self, role: &'static str, key: &[&str], a: Point, b: Point) -> Result<()> {
        self.add(
            role,
            key,
            Shape::Rect {
                x: a[0].min(b[0]),
                y: a[1].min(b[1]),
                width: (a[0] - b[0]).abs(),
                height: (a[1] - b[1]).abs(),
            },
        )
    }
    fn scale(&mut self, id: &str, domain: [f64; 2], range: [f64; 2]) -> Scale {
        self.scales
            .push(json!({"id":id,"domain":domain,"range":range}));
        Scale { domain, range }
    }
}
#[derive(Copy, Clone)]
struct Scale {
    domain: [f64; 2],
    range: [f64; 2],
}
impl Scale {
    fn at(self, v: f64) -> f64 {
        let [lo, hi] = self.domain;
        let [a, b] = self.range;
        if hi == lo {
            (a + b) / 2.
        } else {
            a + (v - lo) / (hi - lo) * (b - a)
        }
    }
}
fn extent(values: impl Iterator<Item = f64>) -> [f64; 2] {
    let mut bounds = [f64::INFINITY, f64::NEG_INFINITY];
    for n in values {
        bounds = [bounds[0].min(n), bounds[1].max(n)];
    }
    if bounds[0] > bounds[1] {
        [0., 1.]
    } else {
        bounds
    }
}
fn malformed(error: serde_json::Error) -> SolveError {
    SolveError::new(Refusal::Malformed, error.to_string())
}
fn decode<T: serde::de::DeserializeOwned>(v: &RawValue) -> Result<T> {
    serde_json::from_str(v.get()).map_err(malformed)
}
pub fn solve(bytes: &[u8]) -> Result<Scene> {
    if bytes.len() > MAX_INPUT_BYTES {
        return Err(SolveError::new(
            Refusal::InputTooLarge,
            "request exceeds 2 MiB",
        ));
    }
    let Envelope { chart, plot, data } = serde_json::from_slice(bytes).map_err(malformed)?;
    check(
        [plot.width, plot.height]
            .iter()
            .all(|n| (1.0..=16384.).contains(n)),
        "invalid viewport",
    )?;
    let mut scene = Scene {
        version: 1,
        width: plot.width,
        height: plot.height,
        key_bytes: 0,
        marks: Vec::new(),
        scales: Vec::new(),
        readings: Vec::new(),
        gauge: None,
    };
    match dispatch(chart, plot, data, &mut scene) {
        Ok(drawn) => drawn?,
        Err(unknown) => return Err(SolveError::new(Refusal::UnknownChart, unknown)),
    }
    Ok(scene)
}
/// Draw one chart into the scene. The outer error is a chart name this crate
/// does not solve, and the inner one is the chart's own refusal. The graduation
/// policy reads this dispatch as text to hold it to the measured corpus, so each
/// arm is a list of names and the last line keeps its form.
fn dispatch(
    chart: String,
    plot: Plot,
    data: &RawValue,
    scene: &mut Scene,
) -> std::result::Result<Result<()>, String> {
    Ok(match chart.as_str() {
        "bump" | "area" | "difference" | "stacked-area" | "multi-axis-line" | "radar"
        | "scatterplot-matrix" => {
            decode(data).and_then(|data| cartesian::matrix(&chart, plot, data, scene))
        }
        "bubble" | "quadrant" => {
            decode(data).and_then(|data| cartesian::points(&chart, plot, data, scene))
        }
        "candlestick" => cartesian::candles(plot, data, scene),
        "grouped-bar" | "stacked-bar" | "likert" | "swimlane" => {
            decode(data).and_then(|data| ordinal::bars(&chart, plot, data, scene))
        }
        "box" | "violin" | "swarm" | "dot" => {
            decode(data).and_then(|data| ordinal::samples(&chart, plot, data, scene))
        }
        "gauge" => decode(data).and_then(|data| gauge::solve(plot, data, scene)),
        "pie" | "donut" | "funnel" => {
            decode(data).and_then(|data| ordinal::parts(&chart, plot, data, scene))
        }
        "choropleth"
        | "proportional-symbol-map"
        | "flow-map"
        | "distance-cartogram"
        | "tile-map"
        | "word-cloud" => spatial::solve(&chart, plot, data, scene),
        "motif-braid" | "dependency-forest" | "resolution-atlas" | "boundary-loom" => {
            atlas::solve(&chart, plot, data, scene)
        }
        _ => return Err(format!("unknown chart {chart}")),
    })
}
