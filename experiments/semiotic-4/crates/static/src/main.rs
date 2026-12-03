#![forbid(unsafe_code)]

mod service;

use semiotic4_static::{
    annotation_placement, render, semantic_frames, Error, Mode, MAX_INPUT_BYTES,
};
use std::io::{self, Read, Write};
use std::process::ExitCode;

fn run() -> Result<(), Error> {
    let mut args = std::env::args().skip(1);
    let command = args.next();
    if command.as_deref() == Some("serve") && args.len() == 0 {
        return service::serve(io::stdin().lock(), io::stdout().lock())
            .map_err(|_| "invalidTransport");
    }
    let paging = if command.as_deref() == Some("semantics") {
        let offset = args
            .next()
            .map(|s| s.parse().map_err(|_| "invalidPageOffset"))
            .transpose()?
            .unwrap_or(0);
        let limit = args
            .next()
            .map(|s| s.parse().map_err(|_| "invalidPageSize"))
            .transpose()?
            .unwrap_or(100);
        Some((offset, limit))
    } else {
        None
    };
    let mode = match (command.as_deref(), args.next()) {
        (Some("axis-labels"), None) => Some(Mode::AxisLabels),
        (Some("scene"), None) => Some(Mode::Scene),
        (Some("svg"), None) => Some(Mode::Svg),
        (Some("frame"), None) => Some(Mode::Frame),
        (Some("frames" | "annotation-placement" | "evidence" | "semantics"), None) => None,
        _ => return Err("usage"),
    };
    let mut input = Vec::new();
    io::stdin()
        .lock()
        .take(mode.map_or(MAX_INPUT_BYTES, Mode::input_limit) as u64 + 1)
        .read_to_end(&mut input)
        .map_err(|_| "readFailed")?;
    let result = match (mode, paging) {
        (Some(mode), _) => render(&input, mode)?,
        (None, Some((offset, limit))) => {
            semiotic4_static::semantic::render(&input, offset, limit, false)?
        }
        (None, None) if command.as_deref() == Some("evidence") => {
            semiotic4_static::semantic::render(&input, 0, 100, true)?
        }
        (None, None) if command.as_deref() == Some("annotation-placement") => {
            annotation_placement::solve_json(&input)?
        }
        (None, None) => serde_json::to_vec(&semantic_frames(&input)?).map_err(|_| "writeFailed")?,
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
