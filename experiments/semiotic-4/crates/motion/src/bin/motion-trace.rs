use semiotic_motion::{Motion, MAX_INPUT_BYTES};
use serde_json::value::RawValue;
use std::io::{self, Read, Write};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut input = Vec::new();
    io::stdin()
        .take((MAX_INPUT_BYTES + 1) as u64)
        .read_to_end(&mut input)?;
    if input.len() > MAX_INPUT_BYTES {
        return Err("trace too large".into());
    }
    // Preserve the original command text, including duplicate keys for admission checks.
    let commands: Vec<&RawValue> = serde_json::from_slice(&input)?;
    let mut motion = Motion::default();
    let mut output = vec![b'['];
    for (i, cmd) in commands.into_iter().enumerate() {
        if i > 0 {
            output.push(b',');
        }
        serde_json::to_writer(&mut output, &motion.command(cmd.get().as_bytes())?)?;
        if output.len() > 64 * 1024 * 1024 {
            return Err("trace output too large".into());
        }
    }
    output.push(b']');
    io::stdout().lock().write_all(&output)?;
    Ok(())
}
