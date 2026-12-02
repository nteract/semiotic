#![forbid(unsafe_code)]

pub mod count;
pub mod time_plot;
mod feed;
mod input;
pub use feed::RowFeed;
mod scene;
mod svg;

use semiotic_chart_core::BoundedOutput;
use serde::Serialize;

pub const MAX_INPUT_BYTES: usize = 4 * 1024 * 1024;
pub type Error = &'static str;

#[derive(Clone, Copy)]
pub enum Mode {
    Scene,
    Svg,
    Frame,
}

fn json(out: &mut Vec<u8>, value: &impl Serialize) -> Result<(), Error> {
    serde_json::to_writer(BoundedOutput(out), value).map_err(|_| "outputTooLarge")
}

pub fn render(input: &[u8], mode: Mode) -> Result<Vec<u8>, Error> {
    if input.len() > MAX_INPUT_BYTES {
        return Err("inputTooLarge");
    }
    render_request(&input::parse(input)?, mode)
}

fn render_request(request: &input::Request, mode: Mode) -> Result<Vec<u8>, Error> {
    let scene = scene::prepare(request)?;
    let mut output = Vec::new();
    if matches!(mode, Mode::Scene) {
        json(&mut output, &scene)?;
        return Ok(output);
    }
    svg::write(&mut BoundedOutput(&mut output), &scene).map_err(|_| "outputTooLarge")?;
    if matches!(mode, Mode::Svg) {
        return Ok(output);
    }
    #[derive(Serialize)]
    struct Frame<'a> {
        scene: &'a scene::Scene<'a>,
        svg: &'a str,
    }
    let frame = Frame {
        scene: &scene,
        svg: std::str::from_utf8(&output).expect("SVG writer emits UTF-8"),
    };
    let mut encoded = Vec::new();
    json(&mut encoded, &frame)?;
    Ok(encoded)
}
