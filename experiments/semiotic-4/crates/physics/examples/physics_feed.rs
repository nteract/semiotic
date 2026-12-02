//! Browser owner for the same chart recipes and canonical frames as the native compiler.
use semiotic4_physics::{charts, solve_json, MAX_INPUT_BYTES};
use semiotic_chart_core::collection_feed::SourceFeed;
use serde_json::{json, Value};

fn open(bytes: &[u8]) -> Result<SourceFeed, String> {
    let input: Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    let (path, keys, primary): (&[&str], &[&str], &str) =
        match input.pointer("/recipe/chart").and_then(Value::as_str) {
            Some("PacketFlowChart") => (&["recipe", "spec"], &["nodes", "links"], "links"),
            Some("FlowCircuitChart") => (&["recipe", "spec"], &["modules", "pipes"], "modules"),
            Some("CrucibleChart") => (&["recipe", "spec"], &["data", "combines"], "data"),
            Some("GauntletChart") => (&["recipe", "spec"], &["data", "remove"], "data"),
            Some(_) => (&["recipe", "spec"], &["data"], "data"),
            None => (&[], &["bodies"], "bodies"),
        };
    SourceFeed::new(bytes, path, keys, primary)
}

fn present(bytes: &[u8]) -> Result<Value, String> {
    let input: Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    if input.get("recipe").is_some() {
        let projection = charts::project_json(bytes)?;
        let request = serde_json::to_vec(&projection["request"]).map_err(|e| e.to_string())?;
        let report = solve_json(&request)?;
        Ok(json!({"projection":projection,"report":report}))
    } else {
        Ok(json!({"projection":null,"report":solve_json(bytes)?}))
    }
}
semiotic_chart_core::export_layout_feed!(open, present, MAX_INPUT_BYTES);
