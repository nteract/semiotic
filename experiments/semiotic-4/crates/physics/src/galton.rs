//! Mechanical Galton mode generates seeded Bernoulli turns before physical replay.
//! Tallying the turns makes an ordinary measured-value Galton chart input.
use crate::{Priority, MAX_INPUT_BYTES};
use semiotic_chart_core::object::Object;
use serde::Deserialize;
use serde_json::{json, Value};

fn default_count() -> u32 {
    64
}
fn default_seed() -> u32 {
    1
}
fn default_probability() -> f64 {
    0.5
}
fn default_budget() -> u32 {
    20_000
}
fn default_priority() -> Priority {
    Priority::Separation
}

fn supplied_rows<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<u32>, D::Error> {
    u32::deserialize(d).map(Some)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Sample {
    version: u32,
    bins: u32,
    #[serde(default, deserialize_with = "supplied_rows")]
    peg_rows: Option<u32>,
    #[serde(default = "default_count")]
    count: u32,
    #[serde(default = "default_seed")]
    seed: u32,
    #[serde(default = "default_probability")]
    branch_probability: f64,
    #[serde(default = "default_priority")]
    priority: Priority,
    #[serde(default = "default_budget")]
    budget: u32,
}

// These wrapping UInt32 operations correspond to the published recipe's
// unsigned shifts, signed wrap on addition, and Math.imul products.
fn next_word(state: &mut u32) -> u32 {
    *state = state.wrapping_add(0x6d2b79f5);
    let a = *state;
    let t = (a ^ (a >> 15)).wrapping_mul(1 | a);
    let t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
    t ^ (t >> 14)
}

pub fn sample_json(bytes: &[u8]) -> Result<Value, String> {
    if bytes.len() > MAX_INPUT_BYTES {
        return Err("input exceeds 512 KiB".into());
    }
    let Object(s): Object<Sample> = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    if s.version != 1 || !(2..=8).contains(&s.bins) {
        return Err("Galton sampling requires version 1 and 2..8 bins".into());
    }
    let rows = s.peg_rows.unwrap_or(s.bins - 1);
    if !(1..=64).contains(&rows)
        || !(1..=64).contains(&s.count)
        || !(1..=100_000).contains(&s.budget)
    {
        return Err("pegRows and count must be in 1..64, and budget in 1..100000".into());
    }
    if !(0.0..=1.0).contains(&s.branch_probability) {
        return Err("branchProbability must be a finite number in [0,1]".into());
    }
    // word / 2^32 < probability iff word < ceil(probability * 2^32).
    // Scaling a binary64 in [0,1] by this power of two is exact.
    let threshold = (s.branch_probability * 4_294_967_296.0).ceil() as u64;
    let mut state = s.seed;
    let mut balls = Vec::new();
    let mut data = Vec::new();
    for i in 0..s.count {
        let id = format!("mechanical-{i}");
        let turns: Vec<bool> = (0..rows)
            .map(|_| u64::from(next_word(&mut state)) < threshold)
            .collect();
        let rights = turns.iter().filter(|turn| **turn).count() as u32;
        let side = match (2 * rights).cmp(&rows) {
            std::cmp::Ordering::Less => "left",
            std::cmp::Ordering::Equal => "center",
            std::cmp::Ordering::Greater => "right",
        };
        let bin = (rights * s.bins / rows).min(s.bins - 1);
        data.push(json!({"id":id,"value":rights}));
        balls.push(json!({"id":id,"turns":turns,"pathRights":rights,"side":side,"bin":bin}));
    }
    Ok(
        json!({"version":1,"seed":s.seed,"bins":s.bins,"pegRows":rows,"count":s.count,
        "threshold":threshold,"branchProbability":s.branch_probability,"balls":balls,
        "source":{"version":1,"priority":s.priority,"budget":s.budget,
            "recipe":{"chart":"GaltonBoardChart","spec":{"extent":[0,rows],"bins":s.bins,"data":data}}}}),
    )
}
