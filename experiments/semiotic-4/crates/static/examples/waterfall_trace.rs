//! Emit the native waterfall scene at open and after each push for the Lean replay.
use semiotic4_static::{time_plot::TimePlot, Error, MAX_INPUT_BYTES};
use serde::Deserialize;
use serde_json::value::RawValue;
use std::io::{self, Read, Write};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Trace<'a> {
    #[serde(borrow)]
    initial: &'a RawValue,
    #[serde(borrow)]
    pushes: Vec<&'a RawValue>,
}

fn run() -> Result<(), Error> {
    let mut bytes = Vec::new();
    io::stdin()
        .take(MAX_INPUT_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "readFailed")?;
    if bytes.len() > MAX_INPUT_BYTES {
        return Err("inputTooLarge");
    }
    let request: Trace = serde_json::from_slice(&bytes).map_err(|_| "invalidInput")?;
    let mut chart = TimePlot::open(request.initial.get().as_bytes())?;
    let mut output = Vec::new();
    let mut sink = semiotic_chart_core::BoundedOutput(&mut output);
    sink.write_all(b"[")
        .and_then(|()| sink.write_all(chart.snapshot()))
        .map_err(|_| "outputTooLarge")?;
    for batch in request.pushes {
        chart.push(batch.get().as_bytes())?;
        sink.write_all(b",")
            .and_then(|()| sink.write_all(chart.snapshot()))
            .map_err(|_| "outputTooLarge")?;
    }
    sink.write_all(b"]").map_err(|_| "outputTooLarge")?;
    io::stdout().write_all(&output).map_err(|_| "writeFailed")
}

fn main() {
    if let Err(error) = run() {
        eprintln!("{}", serde_json::json!({"error": error}));
        std::process::exit(1);
    }
}
