#![forbid(unsafe_code)]

use semiotic4_scatter::{render, RenderMode, MAX_INPUT_BYTES};
use serde_json::{json, Value};
use std::io::{self, Read, Write};
use std::process::ExitCode;

fn run() -> Result<(), Value> {
    let mut args = std::env::args().skip(1);
    let command = args.next();
    if command.as_deref() == Some("serve") && args.len() == 0 {
        return semiotic_chart_core::service::serve(
            io::stdin().lock(),
            io::stdout().lock(),
            MAX_INPUT_BYTES,
            |input| {
                render(input, RenderMode::Evidence)
                    .unwrap_or_else(|error| serde_json::to_vec(&error).unwrap())
            },
        )
        .map_err(|_| json!({"error":"invalidTransport"}));
    }
    let semantic = if command.as_deref() == Some("semantics") {
        let offset = args
            .next()
            .map(|s| s.parse().map_err(|_| json!({"error":"invalidPageOffset"})))
            .transpose()?
            .unwrap_or(0);
        let limit = args
            .next()
            .map(|s| s.parse().map_err(|_| json!({"error":"invalidPageSize"})))
            .transpose()?
            .unwrap_or(100);
        Some(RenderMode::Semantics { offset, limit })
    } else {
        None
    };
    let mode = match (command.as_deref(), args.next()) {
        (Some("semantics"), None) => semantic.unwrap(),
        (Some("evidence"), None) => RenderMode::Evidence,
        (Some("scene"), None) => RenderMode::Scene,
        (Some("svg"), None) => RenderMode::Svg,
        (Some("trace"), None) => RenderMode::Trace,
        (Some("delta-trace"), None) => RenderMode::DeltaTrace,
        (Some("snapshot-body"), None) => RenderMode::SnapshotBody,
        (Some("compile"), None) => RenderMode::Compile,
        (Some("compile-svg"), None) => RenderMode::CompileSvg,
        _ => {
            return Err(
                json!({"error":"usage","usage":"semiotic4-scatter <serve|scene|svg|evidence|semantics [offset limit]|trace|delta-trace|snapshot-body|compile|compile-svg> < input.json"}),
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
