//! Reproducible native wire cost (parsing + planning + response serialization), no DOM or renderer.
use semiotic_motion::Motion;
use serde_json::{json, Value};
use std::time::Instant;

#[derive(Default)]
struct Timing {
    micros: Vec<f64>,
    bytes: usize,
    input: usize,
}
impl Timing {
    fn call(&mut self, motion: &mut Motion, packet: Value) -> Value {
        let bytes = serde_json::to_vec(&packet).unwrap();
        let start = Instant::now();
        let frame = motion.command(&bytes).unwrap();
        let reply = serde_json::to_vec(&frame).unwrap();
        self.micros.push(start.elapsed().as_secs_f64() * 1e6);
        self.bytes = reply.len();
        self.input = bytes.len();
        serde_json::from_slice(&reply).unwrap()
    }
    fn summary(mut self) -> Value {
        self.micros.sort_by(f64::total_cmp);
        let q = |p: usize| self.micros[(self.micros.len() * p).div_ceil(100) - 1];
        json!({"medianMicros":q(50),"p95Micros":q(95),"samples":self.micros.len(),"lastInputBytes":self.input,"lastReplyBytes":self.bytes})
    }
}

fn measure(size: usize, config: &Value, reduced: bool) -> Value {
    let mut motion = Motion::default();
    let mut rows: Vec<_> = (0..size)
        .map(|id| json!({"id":id.to_string(),"x":id,"y":0}))
        .collect();
    let initial = json!({"op":"open","now":0,"marks":rows,"animation":config,"reduced":reduced});
    let mut sparse_owner = Motion::default();
    Timing::default().call(&mut motion, initial.clone());
    Timing::default().call(&mut sparse_owner, initial);
    let mut sparse_commits = Timing::default();
    let mut commits = Timing::default();
    let mut samples = Timing::default();
    let mut latest = Value::Null;
    const BATCHES: usize = 50;
    for batch in 1..=BATCHES {
        let now = batch * 1000;
        rows[0]["x"] = json!(batch);
        let command = json!({"op":"commit","now":now,"marks":rows});
        let full = commits.call(&mut motion, command);
        let compact = sparse_commits.call(
            &mut sparse_owner,
            json!({"op":"patch","now":now,"upsert":[rows[0]],"remove":[]}),
        );
        assert_eq!(full, compact);
        for i in 1..=12 {
            latest = samples.call(&mut motion, json!({"op":"sample","now":now+i*16}));
        }
    }
    let settled =
        Timing::default().call(&mut motion, json!({"op":"sample","now":(BATCHES+1)*1000}));
    assert!(settled["nextMs"].is_null());
    assert!(latest["marks"].as_array().unwrap().len() <= 1);
    json!({"size":size,"reduced":reduced,"config":config,"fullCommit":commits.summary(),"keyedPatch":sparse_commits.summary(),"frameSample":samples.summary(),
        "lastOverrides":latest["marks"].as_array().unwrap().len(),"settledNextMs":settled["nextMs"]})
}

fn main() {
    let live =
        json!({"transition":{"enter":"none","durationMs":300},"highlight":true,"changes":true});
    let cases = vec![
        measure(128, &live, false),
        measure(50_000, &live, false),
        measure(50_000, &live, true),
        measure(50_000, &json!(false), false),
    ];
    println!("{}",serde_json::to_string_pretty(&json!({
        "clock":"native release per-command wall time including JSON input decode, owner work, and JSON response encode; excludes caller input assembly and all browser work",
        "cases":cases
    })).unwrap());
}
