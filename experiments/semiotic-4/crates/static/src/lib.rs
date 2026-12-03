#![forbid(unsafe_code)]

pub mod annotation_placement;
pub mod count;
mod feed;
pub mod time_plot;
pub use feed::RowFeed;
// The WASM entry point uses the same commit boundary as the other chart owners.
pub use semiotic_chart_core::publication::publish;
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
            value: g.y_domain.is_some(),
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
