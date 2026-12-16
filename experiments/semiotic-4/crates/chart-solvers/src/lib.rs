//! Bounded, deterministic geometry for chart authors. Coordinates are CSS pixels,
//! measured from the top-left. The browser and native consumers call the same solver.
mod atlas;
mod cartesian;
mod ordinal;
mod spatial;
#[cfg(target_arch = "wasm32")]
mod wasm;
use serde::{Deserialize, Serialize};
use serde_json::{json, value::RawValue, Value};
use std::collections::BTreeSet;
pub type Result<T> = std::result::Result<T, String>;
type Point = [f64; 2];
pub const MAX_INPUT_BYTES: usize = 2 * 1024 * 1024;
const MAX_KEY_BYTES: usize = 4 * 1024 * 1024;
const MAX_ROWS: usize = 4096;
const MAX_MARKS: usize = 65_536;
fn check(ok: bool, reason: &str) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(reason.to_owned())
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
        check(self.marks.len() < MAX_MARKS, "scene mark limit exceeded")?;
        self.key_bytes += key.iter().map(|part| part.len()).sum::<usize>();
        check(self.key_bytes <= MAX_KEY_BYTES, "scene key budget exceeded")?;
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
fn decode<T: serde::de::DeserializeOwned>(v: &RawValue) -> Result<T> {
    serde_json::from_str(v.get()).map_err(|e| e.to_string())
}
pub fn solve(bytes: &[u8]) -> Result<Scene> {
    check(bytes.len() <= MAX_INPUT_BYTES, "request exceeds 2 MiB")?;
    let Envelope { chart, plot, data } =
        serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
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
    };
    match chart.as_str() {
        "bump" | "area" | "difference" | "stacked-area" | "multi-axis-line" | "radar"
        | "scatterplot-matrix" => cartesian::matrix(&chart, plot, decode(data)?, &mut scene)?,
        "bubble" | "quadrant" => cartesian::points(&chart, plot, decode(data)?, &mut scene)?,
        "candlestick" => cartesian::candles(plot, decode(data)?, &mut scene)?,
        "grouped-bar" | "stacked-bar" | "likert" | "swimlane" => {
            ordinal::bars(&chart, plot, decode(data)?, &mut scene)?
        }
        "box" | "violin" | "swarm" | "dot" => {
            ordinal::samples(&chart, plot, decode(data)?, &mut scene)?
        }
        "pie" | "donut" | "gauge" | "funnel" => {
            ordinal::parts(&chart, plot, decode(data)?, &mut scene)?
        }
        "choropleth"
        | "proportional-symbol-map"
        | "flow-map"
        | "distance-cartogram"
        | "tile-map"
        | "word-cloud" => spatial::solve(&chart, plot, data, &mut scene)?,
        "motif-braid" | "dependency-forest" | "resolution-atlas" | "boundary-loom" => {
            atlas::solve(&chart, plot, data, &mut scene)?
        }
        _ => return Err(format!("unknown chart {chart}")),
    }
    Ok(scene)
}
