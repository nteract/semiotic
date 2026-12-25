#![forbid(unsafe_code)]

#[cfg(not(target_arch = "wasm32"))]
pub use semiotic_chart_core::service::{
    ChartEvidence, ChartPage, ChartReading, ChartTable, RenderedChart,
};

/// Render native source JSON in process, with its accessible label and first table page.
#[cfg(not(target_arch = "wasm32"))]
pub fn render_chart(input: &[u8]) -> Result<RenderedChart, String> {
    let bytes = render(input, RenderMode::Evidence).map_err(|error| error.to_string())?;
    serde_json::from_slice(&bytes).map_err(|error| error.to_string())
}

/// Read a bounded page of the same source without generating another SVG.
#[cfg(not(target_arch = "wasm32"))]
pub fn semantic_page(input: &[u8], offset: usize, limit: usize) -> Result<ChartPage, String> {
    let bytes = render(input, RenderMode::Semantics { offset, limit })
        .map_err(|error| error.to_string())?;
    serde_json::from_slice(&bytes).map_err(|error| error.to_string())
}

mod chart;
#[cfg(not(target_arch = "wasm32"))]
mod compiler;
mod live;
mod semantic;
use semiotic_chart_core::object;

pub use live::Session;
pub use semiotic_chart_core::project as project_coordinate;
// Scatterplots that share one WASM instance each keep their owner at a handle of their own.
pub use semiotic_chart_core::{seat, vacate, MAX_CHARTS};
use semiotic_scatter::{prepare_scatter, Coordinate, Error, Plot, Row, Scene};
use serde::Deserialize;
use serde_json::{json, value::RawValue, Value};
use std::fmt::Write as _;

pub const MAX_INPUT_BYTES: usize = 4 * 1024 * 1024;
const MAX_ROWS: usize = 50_000;

#[derive(Deserialize)]
struct Header {
    version: u32,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Request<'a> {
    #[serde(rename = "version")]
    _version: u32,
    source_revision: u32,
    #[serde(borrow, deserialize_with = "object::object")]
    plot: PlotInput<'a>,
    #[serde(borrow, deserialize_with = "object::objects")]
    rows: Vec<RowInput<'a>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PlotInput<'a> {
    #[serde(borrow)]
    width: &'a RawValue,
    #[serde(borrow)]
    height: &'a RawValue,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RowInput<'a, Id = u32> {
    id: Id,
    #[serde(default, borrow)]
    x: Option<&'a RawValue>,
    #[serde(default, borrow)]
    y: Option<&'a RawValue>,
}

impl PlotInput<'_> {
    fn plot(&self) -> Plot {
        Plot {
            width: number(self.width).unwrap_or(f64::NAN),
            height: number(self.height).unwrap_or(f64::NAN),
        }
    }
}

// The JSON reader has validated the token. Only actual JSON number literals
// enter binary64 conversion. Overflow reaches the semantic validator as infinity.
fn number(raw: &RawValue) -> Option<f64> {
    let token = raw.get();
    if matches!(token.as_bytes().first(), Some(b'-' | b'0'..=b'9')) {
        token.parse().ok()
    } else {
        None
    }
}

fn coordinate(raw: Option<&RawValue>) -> Coordinate {
    match raw {
        None => Coordinate::Missing,
        Some(value) => number(value).map_or(Coordinate::Invalid, Coordinate::Number),
    }
}

fn prepare(input: &[u8]) -> Result<Scene, Value> {
    let invalid = |_| json!({"error": "invalidInput"});
    let req: Request = serde_json::from_slice(input).map_err(invalid)?;
    if req.rows.len() > MAX_ROWS {
        return Err(json!({"error": "tooManyRows"}));
    }
    let plot = req.plot.plot();
    let rows: Vec<Row> = req
        .rows
        .into_iter()
        .map(|r| Row {
            id: r.id,
            x: coordinate(r.x),
            y: coordinate(r.y),
        })
        .collect();
    prepare_scatter(&rows, plot, req.source_revision).map_err(|err| match err {
        Error::DuplicateId(id) => json!({"error": "duplicateId", "id": id}),
        Error::InvalidPlot => json!({"error": "invalidPlot"}),
        Error::InvalidCoordinate { id, field } => {
            json!({"error": "invalidCoordinate", "id": id, "field": field})
        }
    })
}

fn scene_json(s: &Scene) -> Value {
    json!({
        "version": 1,
        "sourceRevision": s.source_revision,
        "plot": {"width": s.plot.width, "height": s.plot.height},
        "xDomain": s.x_domain,
        "yDomain": s.y_domain,
        "marks": s.marks,
        "omissions": s.omissions,
        "rows": table_json(&s.rows),
    })
}

fn table_json(rows: &[semiotic_scatter::SemanticRow]) -> Vec<Value> {
    rows.iter()
        .map(|r| json!({"id": r.id, "x": r.x, "y": r.y}))
        .collect()
}

/// Serialize the point-layer projection independently of the v1 scene format.
/// This body is an input for tooling; the delivery manifest is a separate layer.
fn snapshot_body(s: Scene) -> Result<Vec<u8>, Value> {
    let body = semiotic_scatter::projection::project_snapshot(s);
    let layer = body.layer;
    let navigation: Vec<_> = layer.points.iter().map(|point| point.0).collect();
    let value = json!({
        "format": "semiotic-point-body/1",
        "source": {"kind": "native-scatter-v1", "authority": "producer-asserted", "revision": body.source_revision},
        "layer": {
            "clip": {"width": layer.clip.width, "height": layer.clip.height},
            "xDomain": layer.x_domain, "yDomain": layer.y_domain, "points": layer.points
        },
        "semantics": {"table": table_json(&body.semantics.table), "omissions": body.semantics.omissions,
            "navigation": navigation}
    });
    let mut bytes = Vec::new();
    serde_json::to_writer(semiotic_chart_core::BoundedOutput(&mut bytes), &value)
        .map_err(|_| json!({"error":"outputTooLarge"}))?;
    Ok(bytes)
}

fn svg(s: &Scene) -> String {
    // JSON's shortest round-trip spelling of a finite number is valid SVG.
    let width = json!(s.plot.width);
    let height = json!(s.plot.height);
    let mut output = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" role="img" overflow="hidden" viewBox="0 0 {width} {height}" width="{width}" height="{height}" data-source-revision="{}"><title>Scatterplot</title><desc>{} of {} records have both coordinates. {} omitted.</desc><g fill="#2468ac">"##,
        s.source_revision,
        s.marks.len(),
        s.rows.len(),
        s.omissions.len()
    );
    for &(id, x, y) in &s.marks {
        write!(
            output,
            r#"<circle data-record-id="{id}" cx="{}" cy="{}" r="2.5"/>"#,
            json!(x),
            json!(y)
        )
        .unwrap();
    }
    output.push_str("</g></svg>");
    output
}

fn input_version(input: &[u8]) -> Result<u32, Value> {
    if input.len() > MAX_INPUT_BYTES {
        return Err(json!({"error": "inputTooLarge"}));
    }
    let object::Object(header): object::Object<Header> =
        serde_json::from_slice(input).map_err(|_| json!({"error":"invalidInput"}))?;
    Ok(header.version)
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum RenderMode {
    Scene,
    Svg,
    Trace,
    DeltaTrace,
    SnapshotBody,
    Semantics { offset: usize, limit: usize },
    Evidence,
    Compile,
    CompileSvg,
}

/// The native process reads the transport and delegates rendering to this library.
pub fn render(input: &[u8], mode: RenderMode) -> Result<Vec<u8>, Value> {
    if matches!(mode, RenderMode::Compile | RenderMode::CompileSvg) {
        #[cfg(not(target_arch = "wasm32"))]
        return compiler::compile(input, mode == RenderMode::CompileSvg);
        #[cfg(target_arch = "wasm32")]
        return Err(json!({"error":"unsupportedTarget"}));
    }
    match input_version(input)? {
        1 if matches!(mode, RenderMode::Semantics { .. } | RenderMode::Evidence) => {
            let scene = prepare(input)?;
            let (offset, limit) = if let RenderMode::Semantics { offset, limit } = mode {
                (offset, limit)
            } else {
                (0, 100)
            };
            let svg = (mode == RenderMode::Evidence).then(|| svg(&scene));
            semantic::query(
                &scene,
                None,
                |id| id,
                |_| None,
                offset,
                limit,
                svg.as_deref(),
            )
        }
        1 if mode == RenderMode::SnapshotBody => snapshot_body(prepare(input)?),
        3 if mode == RenderMode::SnapshotBody => Err(json!({"error": "unsupportedMode"})),
        1 if matches!(mode, RenderMode::Trace | RenderMode::DeltaTrace) => {
            Err(json!({"error": "unsupportedMode"}))
        }
        1 => {
            let scene = prepare(input)?;
            Ok(if mode == RenderMode::Svg {
                svg(&scene).into_bytes()
            } else {
                scene_json(&scene).to_string().into_bytes()
            })
        }
        3 => live::render(input, mode),
        _ => Err(json!({"error": "unsupportedVersion"})),
    }
}
