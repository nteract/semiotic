#![forbid(unsafe_code)]

use semiotic4_static::{render, semantic_frames, Error, Mode, MAX_INPUT_BYTES};
use std::io::{self, Read, Write};
use std::process::ExitCode;

fn run() -> Result<(), Error> {
    let mut args = std::env::args().skip(1);
    let mode = match (args.next().as_deref(), args.next()) {
        (Some("axis-labels"), None) => Some(Mode::AxisLabels),
        (Some("scene"), None) => Some(Mode::Scene),
        (Some("svg"), None) => Some(Mode::Svg),
        (Some("frame"), None) => Some(Mode::Frame),
        (Some("frames"), None) => None,
        _ => return Err("usage"),
    };
    let mut input = Vec::new();
    io::stdin()
        .lock()
        .take(mode.map_or(MAX_INPUT_BYTES, Mode::input_limit) as u64 + 1)
        .read_to_end(&mut input)
        .map_err(|_| "readFailed")?;
    let result = match mode {
        Some(mode) => render(&input, mode)?,
        None => serde_json::to_vec(&semantic_frames(&input)?).map_err(|_| "writeFailed")?,
    };
    let mut out = io::BufWriter::new(io::stdout().lock());
    out.write_all(&result)
        .and_then(|_| writeln!(out))
        .and_then(|_| out.flush())
        .map_err(|_| "writeFailed")
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{}", serde_json::json!({ "error": error }));
            ExitCode::FAILURE
        }
    }
}
