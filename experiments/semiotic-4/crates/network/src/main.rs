#![forbid(unsafe_code)]
use std::io::{self, Read};

fn main() {
    let result = run();
    if let Err(message) = result {
        eprintln!("{}", serde_json::json!({"error": message}));
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    if std::env::args_os().len() != 1 {
        return Err("usage: semiotic4-network < request.json".into());
    }
    let mut bytes = Vec::new();
    io::stdin()
        .lock()
        .take(semiotic4_network::MAX_INPUT_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|err| err.to_string())?;
    let result = semiotic4_network::layout_json(&bytes)?;
    println!(
        "{}",
        serde_json::to_string(&result).map_err(|err| err.to_string())?
    );
    Ok(())
}
