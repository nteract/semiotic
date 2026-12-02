#![forbid(unsafe_code)]
use semiotic_chart_core::frames::{describe_json, MAX_INPUT_BYTES, VOCABULARY_JSON};
use std::io::{self, Read, Write};
use std::process::ExitCode;

fn run() -> Result<(), String> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let mut out = io::BufWriter::new(io::stdout().lock());
    match args.as_slice() {
        [] => {
            let mut bytes = Vec::new();
            io::stdin()
                .lock()
                .take(MAX_INPUT_BYTES as u64 + 1)
                .read_to_end(&mut bytes)
                .map_err(|e| e.to_string())?;
            serde_json::to_writer(&mut out, &describe_json(&bytes)?).map_err(|e| e.to_string())?;
            writeln!(out).map_err(|e| e.to_string())?;
        }
        [s] if s == "vocabulary" => out
            .write_all(VOCABULARY_JSON.as_bytes())
            .map_err(|e| e.to_string())?,
        _ => return Err("usage: semiotic4-frames [vocabulary]".into()),
    }
    out.flush().map_err(|e| e.to_string())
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
