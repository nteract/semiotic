//! Emit native count snapshots and patches for the independent fixture oracle.
use semiotic4_static::count::{CountFeed, Patch, Snapshot};
use serde::{Deserialize, Serialize};
use serde_json::{json, value::RawValue};
use std::io::{self, Read};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Trace<'a> {
    #[serde(borrow)]
    initial: &'a RawValue,
    #[serde(borrow)]
    pushes: Vec<&'a RawValue>,
}

#[derive(Serialize)]
struct Step<'a> {
    patch: Patch,
    scene: Snapshot<'a>,
}

fn run() -> Result<(), &'static str> {
    let mut input = Vec::new();
    io::stdin()
        .take((semiotic4_static::MAX_INPUT_BYTES + 1) as u64)
        .read_to_end(&mut input)
        .map_err(|_| "readFailed")?;
    if input.len() > semiotic4_static::MAX_INPUT_BYTES {
        return Err("inputTooLarge");
    }
    let trace: Trace = serde_json::from_slice(&input).map_err(|_| "invalidInput")?;
    let mut feed = CountFeed::open(trace.initial.get().as_bytes())?;
    let mut output = Vec::new();
    let mut sink = semiotic_chart_core::BoundedOutput(&mut output);
    use std::io::Write;
    sink.write_all(b"{\"initial\":")
        .map_err(|_| "outputTooLarge")?;
    serde_json::to_writer(&mut sink, &feed.snapshot()).map_err(|_| "outputTooLarge")?;
    sink.write_all(b",\"steps\":[")
        .map_err(|_| "outputTooLarge")?;
    for (i, command) in trace.pushes.into_iter().enumerate() {
        let patch = feed.push(command.get().as_bytes())?;
        if i != 0 {
            sink.write_all(b",").map_err(|_| "outputTooLarge")?;
        }
        serde_json::to_writer(
            &mut sink,
            &Step {
                patch,
                scene: feed.snapshot(),
            },
        )
        .map_err(|_| "outputTooLarge")?;
    }
    sink.write_all(b"]}").map_err(|_| "outputTooLarge")?;
    io::stdout().write_all(&output).map_err(|_| "writeFailed")
}

fn main() {
    if let Err(error) = run() {
        eprintln!("{}", json!({"error":error}));
        std::process::exit(1);
    }
}
