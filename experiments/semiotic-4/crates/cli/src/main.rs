#![forbid(unsafe_code)]

use semiotic4_scatter::{render, RenderMode, MAX_INPUT_BYTES};
use serde_json::{json, Value};
use std::io::{self, Read, Write};
use std::process::ExitCode;

fn run() -> Result<(), Value> {
    let mut args = std::env::args().skip(1);
    let mode = match (args.next().as_deref(), args.next()) {
        (Some("scene"), None) => RenderMode::Scene,
        (Some("svg"), None) => RenderMode::Svg,
        (Some("trace"), None) => RenderMode::Trace,
        (Some("delta-trace"), None) => RenderMode::DeltaTrace,
        (Some("snapshot-body"), None) => RenderMode::SnapshotBody,
        (Some("compile"), None) => RenderMode::Compile,
        (Some("compile-svg"), None) => RenderMode::CompileSvg,
        _ => {
            return Err(
                json!({"error":"usage","usage":"semiotic4-scatter <scene|svg|trace|delta-trace|snapshot-body|compile|compile-svg> < input.json"}),
            )
        }
    };
    let mut input = Vec::new();
    io::stdin()
        .lock()
        .take(MAX_INPUT_BYTES as u64 + 1)
        .read_to_end(&mut input)
        .map_err(|_| json!({"error": "readFailed"}))?;
    let output = render(&input, mode)?;
    let mut out = io::BufWriter::new(io::stdout().lock());
    out.write_all(&output)
        .map_err(|_| json!({"error":"writeFailed"}))?;
    writeln!(out)
        .and_then(|_| out.flush())
        .map_err(|_| json!({"error": "writeFailed"}))
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(diagnostic) => {
            eprintln!("{diagnostic}");
            ExitCode::FAILURE
        }
    }
}
