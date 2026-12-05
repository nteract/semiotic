#![forbid(unsafe_code)]
use semiotic_chart_core::intent::recommend::{
    explain_json, recommend_json, CAPABILITIES_JSON, MAX_INPUT_BYTES,
};
use semiotic_chart_core::intent::VOCABULARY_JSON;
use std::io::{self, Read, Write};
use std::process::ExitCode;

const USAGE: &str = "usage: semiotic4-intent vocabulary|capabilities|recommend|explain";

fn run() -> Result<(), String> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let mut out = io::BufWriter::new(io::stdout().lock());
    let [command] = args.as_slice() else {
        return Err(USAGE.into());
    };
    let answer = match command.to_str() {
        Some("vocabulary") => VOCABULARY_JSON.to_owned(),
        Some("capabilities") => CAPABILITIES_JSON.to_owned(),
        Some(name @ ("recommend" | "explain")) => {
            let mut bytes = Vec::new();
            io::stdin()
                .lock()
                .take(MAX_INPUT_BYTES as u64 + 1)
                .read_to_end(&mut bytes)
                .map_err(|e| e.to_string())?;
            let answer = match name {
                "recommend" => recommend_json(&bytes)?,
                _ => explain_json(&bytes)?,
            };
            format!("{answer}\n")
        }
        _ => return Err(USAGE.into()),
    };
    out.write_all(answer.as_bytes())
        .map_err(|e| e.to_string())?;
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
