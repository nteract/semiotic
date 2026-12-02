#![forbid(unsafe_code)]

use semiotic4_static::{render, Error, Mode};
use std::io::{self, Read, Write};
use std::process::ExitCode;

fn run() -> Result<(), Error> {
    let mut args = std::env::args().skip(1);
    let mode = match (args.next().as_deref(), args.next()) {
        (Some("axis-labels"), None) => Mode::AxisLabels,
        (Some("scene"), None) => Mode::Scene,
        (Some("svg"), None) => Mode::Svg,
        (Some("frame"), None) => Mode::Frame,
        _ => return Err("usage"),
    };
    let mut input = Vec::new();
    io::stdin()
        .lock()
        .take(mode.input_limit() as u64 + 1)
        .read_to_end(&mut input)
        .map_err(|_| "readFailed")?;
    let result = render(&input, mode)?;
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
