#![forbid(unsafe_code)]
mod delivery;
use std::io::{self, Read, Write};

fn main() {
    if let Err(error) = run() {
        eprintln!("{}", serde_json::json!({"error":error}));
        std::process::exit(1);
    }
}
fn run() -> Result<(), String> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    if let Some(op) = args.first().and_then(|arg| arg.to_str()) {
        if matches!(op, "svg" | "semantics" | "evidence" | "serve") {
            return delivery::command(op, &args[1..]).and_then(|bytes| {
                io::stdout()
                    .lock()
                    .write_all(&bytes)
                    .map_err(|e| e.to_string())
            });
        }
    }
    let command = match args.as_slice() {
        [] => "",
        [c] => c.to_str().ok_or("command must be UTF-8")?,
        _ => return Err(
            "usage: semiotic4-network [author|PROFILE-optimal|returns|family|rank|frames|svg|semantics [offset limit]|evidence|serve] < input.json"
                .into(),
        ),
    };
    let mut input = Vec::new();
    io::stdin()
        .lock()
        .take(semiotic4_network::MAX_INPUT_BYTES as u64 + 1)
        .read_to_end(&mut input)
        .map_err(|e| e.to_string())?;
    let output = match command {
        "" => {
            let reported = semiotic4_network::reported_layout_json(&input)?;
            // Without an intent the layout is written as it always was.
            match reported.intent {
                None => serde_json::to_string(&reported.layout),
                Some(_) => serde_json::to_string(&reported),
            }
            .map_err(|e| e.to_string())?
        }
        kind if kind.ends_with("-optimal") => {
            semiotic4_network::author::named_optimal_json(kind, &input)?.to_string()
        }
        "returns" => semiotic4_network::returns_json(&input)?.to_string(),
        "rank" => semiotic4_network::families::compare_supplied_json(&input)?.to_string(),
        "family" => semiotic4_network::families::family_json(&input)?.to_string(),
        "author" => semiotic4_network::author::author_json(&input)?.to_string(),
        "frames" => serde_json::to_string(&semiotic4_network::semantic_frames_json(&input)?)
            .map_err(|e| e.to_string())?,
        _ => return Err("unknown network command".into()),
    };
    println!("{output}");
    Ok(())
}
