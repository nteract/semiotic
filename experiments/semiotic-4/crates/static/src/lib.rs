#![forbid(unsafe_code)]

#[cfg(not(target_arch = "wasm32"))]
pub mod service;
#[cfg(not(target_arch = "wasm32"))]
mod solver;
#[cfg(not(target_arch = "wasm32"))]
pub use semiotic_chart_core::service::{
    ChartEvidence, ChartPage, ChartReading, ChartTable, RenderedChart,
};

/// Render native source JSON in process, with its accessible label and first table page.
#[cfg(not(target_arch = "wasm32"))]
pub fn render_chart(input: &[u8]) -> Result<RenderedChart, String> {
    let bytes = service::render(input, service::Output::Evidence)?;
    serde_json::from_slice(&bytes).map_err(|error| error.to_string())
}

/// Read a bounded page of the same source without generating another SVG.
#[cfg(not(target_arch = "wasm32"))]
pub fn semantic_page(input: &[u8], offset: usize, limit: usize) -> Result<ChartPage, String> {
    let bytes = service::render(input, service::Output::Semantics { offset, limit })?;
    serde_json::from_slice(&bytes).map_err(|error| error.to_string())
}

pub mod annotation_placement;
pub mod count;
mod feed;
pub mod time_plot;
pub use feed::RowFeed;
// The WASM entry point uses the same commit boundary as the other chart owners.
pub use semiotic_chart_core::publication::publish;
// A WASM host built on this crate lets go of its buffers the same way.
pub use semiotic_chart_core::{release_input, KEPT_INPUT_BYTES};
// Charts that share one instance each keep their rows at a handle of their own.
pub use semiotic_chart_core::{seat, vacate};
mod input;
mod line_stream;
mod row_window;
mod scene;
mod svg;
mod transaction;

use semiotic_chart_core::frames::{describe_layers, Layer, Origin, Report};
use semiotic_chart_core::BoundedOutput;
use serde::Serialize;

pub const MAX_INPUT_BYTES: usize = 4 * 1024 * 1024;
pub type Error = &'static str;

#[derive(Clone, Copy)]
pub enum Mode {
    Scene,
    Svg,
    Frame,
    AxisLabels,
}

impl Mode {
    pub fn input_limit(self) -> usize {
        match self {
            Self::AxisLabels => semiotic_chart_core::axis_labels::MAX_INPUT_BYTES,
            _ => MAX_INPUT_BYTES,
        }
    }
}

fn json(out: &mut Vec<u8>, value: &impl Serialize) -> Result<(), Error> {
    serde_json::to_writer(BoundedOutput(out), value).map_err(|_| "outputTooLarge")
}

pub fn render(input: &[u8], mode: Mode) -> Result<Vec<u8>, Error> {
    if input.len() > mode.input_limit() {
        return Err("inputTooLarge");
    }
    if matches!(mode, Mode::AxisLabels) {
        return semiotic_chart_core::axis_labels::solve_json(input).map_err(|error| error.code());
    }
    let request = input::parse(input)?;
    render_scene(&scene::prepare(&request)?, mode)
}

/// Resolve a theme, and optionally style rules, without drawing a chart.
///
/// The input is `{ "theme"?, "styleRules"?, "chart"? }`; `chart` names the
/// record fields the rules may test and defaults to `line`. The output is
/// `{ "theme": <resolved theme> }`. A refusal is the same JSON a render
/// reports, with the `path` and `detail` a render leaves out.
pub fn resolve_theme(input: &[u8]) -> Result<Vec<u8>, Vec<u8>> {
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Query<'a> {
        #[serde(default, borrow)]
        theme: Option<&'a serde_json::value::RawValue>,
        #[serde(default, borrow, rename = "styleRules")]
        style_rules: Option<&'a serde_json::value::RawValue>,
        #[serde(default)]
        chart: Option<input::Chart>,
    }
    if input.len() > MAX_INPUT_BYTES {
        return Err(refuse("inputTooLarge"));
    }
    let query: Query = serde_json::from_slice(input).map_err(|_| refuse("invalidInput"))?;
    let (theme, _) = input::Appearance {
        theme: query.theme,
        style_rules: query.style_rules,
    }
    .resolve(query.chart.unwrap_or(input::Chart::Line))
    .map_err(explain)?;
    let theme = theme
        .as_ref()
        .unwrap_or_else(|| semiotic_chart_core::theme::default_theme());
    let mut report = serde_json::Map::new();
    report.insert("theme".into(), theme.report());
    let mut output = Vec::new();
    json(&mut output, &report).map_err(refuse)?;
    Ok(output)
}

fn refuse(code: Error) -> Vec<u8> {
    serde_json::json!({ "error": code })
        .to_string()
        .into_bytes()
}

fn explain(refusal: input::Refusal) -> Vec<u8> {
    serde_json::json!({
        "error": refusal.code,
        "code": refusal.reason.code,
        "path": refusal.reason.path,
        "detail": refusal.reason.detail,
    })
    .to_string()
    .into_bytes()
}

/// Why a chart request's theme, style rules or intent are refused, or `None`
/// when they are acceptable. A render reports the one-word error every other
/// refusal has; this reads the same request again for the path and reason.
pub fn appearance_refusal(request: &[u8]) -> Option<Vec<u8>> {
    #[derive(serde::Deserialize)]
    struct Appearance<'a> {
        #[serde(default, borrow)]
        theme: Option<&'a serde_json::value::RawValue>,
        #[serde(default, borrow, rename = "styleRules")]
        style_rules: Option<&'a serde_json::value::RawValue>,
        #[serde(default, borrow, deserialize_with = "input::present")]
        intent: Option<&'a serde_json::value::RawValue>,
        chart: input::Chart,
    }
    let request: Appearance = serde_json::from_slice(request).ok()?;
    let appearance = input::Appearance {
        theme: request.theme,
        style_rules: request.style_rules,
    }
    .resolve(request.chart);
    if let Err(refusal) = appearance {
        return Some(explain(refusal));
    }
    let refused = request.intent.map(input::read_intent)?.err()?;
    Some(explain(input::Refusal {
        code: "invalidIntent",
        // An intent refusal has the three members a theme refusal has.
        reason: semiotic_chart_core::theme::ThemeError {
            code: refused.code,
            path: refused.path,
            detail: refused.detail,
        },
    }))
}

/// Inspect the same prepared scene used by the SVG host, including retention
/// and omissions. A line has order evidence when two points share a segment.
pub fn semantic_frames(input: &[u8]) -> Result<Report, Error> {
    if input.len() > MAX_INPUT_BYTES {
        return Err("inputTooLarge");
    }
    let request = input::parse(input)?;
    FrameEvidence::from_scene(&scene::prepare(&request)?).report()
}

struct FrameEvidence {
    horizontal_margin: f64,
    chart: input::Chart,
    value: bool,
    categories: bool,
    sequence: bool,
}

impl FrameEvidence {
    fn from_scene(scene: &scene::Scene) -> Self {
        let g = &scene.geometry;
        Self {
            chart: scene.chart,
            horizontal_margin: scene.horizontal_margin,
            value: g.y_domain.is_some() || g.x_domain.is_some(),
            categories: !g.categories.is_empty(),
            // Every drawable point belongs to one nonempty line segment.
            // A segment contains a pair exactly when there are more points than segments.
            sequence: matches!(scene.chart, input::Chart::Line)
                && g.navigation.len() > g.segments.len(),
        }
    }

    fn report(&self) -> Result<Report, Error> {
        let mut facts = Vec::new();
        if self.value {
            facts.push("encodedValue");
        }
        if self.categories {
            facts.push("categoryMembership");
        }
        if self.sequence {
            facts.push("orderedObservations");
        }
        let layer = match self.chart {
            input::Chart::Line => "series",
            input::Chart::Bar => "bars",
        };
        describe_layers(Origin::Static, vec![Layer::new(layer, &facts)])
            .map_err(|_| "invalidFrameVocabulary")
    }
}

/// How each stated aim stands on a line or a bar chart. Neither has a setting
/// an aim chooses, so a reading the chart shows is fixed and the rest absent.
pub(crate) fn intent_receipt(
    scene: &scene::Scene,
    intent: &semiotic_chart_core::intent::Intent,
) -> serde_json::Value {
    use semiotic_chart_core::intent::{receipt, Entry};
    let report = FrameEvidence::from_scene(scene).report();
    let entries: Vec<Entry> = intent
        .aims()
        .iter()
        .map(|stated| {
            let matches = report.as_ref().map(|report| report.matches.as_slice());
            let witnessed =
                matches.is_ok_and(|found| found.iter().any(|m| m.frame == stated.aim.id()));
            Entry::unserved(
                stated,
                witnessed,
                "No layer of this chart carries this reading.",
            )
        })
        .collect();
    receipt(intent, &entries)
}

fn render_scene(scene: &scene::Scene, mode: Mode) -> Result<Vec<u8>, Error> {
    let mut output = Vec::new();
    if matches!(mode, Mode::Scene) {
        json(&mut output, scene)?;
        return Ok(output);
    }
    svg::write(&mut BoundedOutput(&mut output), scene).map_err(|_| "outputTooLarge")?;
    if matches!(mode, Mode::Svg) {
        return Ok(output);
    }
    #[derive(Serialize)]
    struct Frame<'a> {
        scene: &'a scene::Scene<'a>,
        svg: &'a str,
    }
    let frame = Frame {
        scene,
        svg: std::str::from_utf8(&output).expect("SVG writer emits UTF-8"),
    };
    let mut encoded = Vec::new();
    json(&mut encoded, &frame)?;
    Ok(encoded)
}

pub mod semantic;

pub mod interaction;
