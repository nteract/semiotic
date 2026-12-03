//! Native half of https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/compare-stream-updates.mjs. Setup, input
//! generation and the final equivalence check are outside the measured region.
use semiotic4_scatter::Session;
use serde::Deserialize;
use serde_json::{json, value::RawValue};
use sha2::{Digest, Sha256};
use std::io::{self, Read};
use std::time::Instant;

#[derive(Deserialize)]
struct Workload<'a> {
    #[serde(borrow)]
    initial: &'a RawValue,
    #[serde(borrow)]
    commands: Vec<&'a RawValue>,
    delta: bool,
}

fn main() {
    let mut input = Vec::new();
    io::stdin().read_to_end(&mut input).unwrap();
    let task: Workload = serde_json::from_slice(&input).unwrap();
    let mut owner = Session::open(task.initial.get().as_bytes()).unwrap();
    let mut samples = Vec::new();
    for command in task.commands {
        let base = owner.revision();
        let start = Instant::now();
        let revision = owner.dispatch(command.get().as_bytes()).unwrap();
        let committed = Instant::now();
        let output = if task.delta {
            owner.delta(base)
        } else {
            owner.scene_json()
        }
        .unwrap();
        let received = Instant::now();
        assert_eq!(revision, base + 1);
        assert_ne!(output.as_slice(), b"null");
        samples.push(json!({
            "commitMs": (committed - start).as_secs_f64() * 1e3,
            "outputMs": (received - committed).as_secs_f64() * 1e3,
            "outputBytes": output.len()
        }));
    }
    let final_scene = owner.scene_json().unwrap();
    let hash = format!("{:x}", Sha256::digest(final_scene));
    println!("{}", json!({"samples": samples, "hash": hash}));
}
