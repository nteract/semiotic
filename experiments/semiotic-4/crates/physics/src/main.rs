#![forbid(unsafe_code)]
use semiotic4_physics::{charts, galton, solve_json, MAX_INPUT_BYTES};
use std::io::{self, Read, Write};

fn main() {
    if let Err(message) = run() {
        eprintln!("{}", serde_json::json!({ "error": message }));
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let mode = match args.as_slice() {
        [] => "frame",
        [s] if s == "chart" => "chart",
        [s] if s == "project" => "project",
        [s] if s == "frames" => "frames",
        [s] if s == "galton-sample" => "galton-sample",
        _ => {
            return Err(
                "usage: semiotic4-physics [chart|project|galton-sample|frames] < request.json"
                    .into(),
            )
        }
    };
    let mut input = Vec::new();
    io::stdin()
        .lock()
        .take(MAX_INPUT_BYTES as u64 + 1)
        .read_to_end(&mut input)
        .map_err(|err| err.to_string())?;
    if input.len() > MAX_INPUT_BYTES {
        return Err("input exceeds 512 KiB".into());
    }
    let out = io::stdout();
    let mut out = out.lock();
    match mode {
        "galton-sample" => serde_json::to_writer(&mut out, &galton::sample_json(&input)?),
        "chart" => serde_json::to_writer(&mut out, &charts::compile_json(&input)?),
        "project" => serde_json::to_writer(&mut out, &charts::project_json(&input)?),
        "frames" => {
            serde_json::to_writer(&mut out, &semiotic4_physics::semantic_frames_json(&input)?)
        }
        _ => serde_json::to_writer(&mut out, &solve_json(&input)?),
    }
    .map_err(|err| err.to_string())?;
    writeln!(out).map_err(|err| err.to_string())
}
