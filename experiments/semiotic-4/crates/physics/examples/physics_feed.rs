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
fn pending(bytes: &[u8]) -> Result<(), String> {
    let input: Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    if input.get("recipe").is_none() {
        // Request::validate checks board, budget, gravity and ticks before
        // requiring the first body.
        let request: semiotic_chart_core::object::Object<semiotic4_physics::Request> =
            serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
        return match request.0.validate() {
            Err(e) if e == "expected 1..64 bodies" => Ok(()),
            result => result,
        };
    }
    // Projecting parses the complete typed recipe and checks pending packet
    // endpoints, including duplicate IDs and valid board coordinates. Waiting
    // for primary records is the only reason to return a pending scene.
    match charts::project_json(bytes) {
        Ok(_) => return Ok(()),
        Err(e)
            if matches!(
                e.as_str(),
                "expected one to eight categories"
                    | "expected 1..64 bodies"
                    | "expected events"
                    | "expected 1..64 tasks"
                    | "expected bounded ingredient and event lists"
                    | "expected 1..8 columns"
            ) => {}
        Err(e) => return Err(e),
    }
    if !(1..=100_000).contains(&input["budget"].as_u64().unwrap_or(0)) {
        return Err("budget must be 1..100000".into());
    }
    let spec = &input["recipe"]["spec"];
    let valid_id = |s: &Value| {
        s.as_str().is_some_and(|s| {
            !s.trim().is_empty() && s.len() <= 128 && !s.chars().any(char::is_control)
        })
    };
    if let Some(events) = spec["combines"].as_array() {
        if events.len() > 64 {
            return Err("expected bounded ingredient and event lists".into());
        }
        let mut products = std::collections::BTreeSet::new();
        for event in events {
            let sources = event["sources"]
                .as_array()
                .ok_or("expected combine sources")?;
            let mut seen = std::collections::BTreeSet::new();
            if !valid_id(&event["product"])
                || !products.insert(event["product"].as_str())
                || sources.len() < 2
                || !sources
                    .iter()
                    .all(|s| valid_id(s) && seen.insert(s.as_str()))
            {
                return Err("invalid pending combine".into());
            }
        }
    }
    if spec["remove"]
        .as_array()
        .is_some_and(|rows| rows.len() > 64)
    {
        return Err("invalid property inventory".into());
    }
    if let Some(pipes) = spec["pipes"].as_array() {
        if pipes
            .iter()
            .any(|p| !valid_id(&p["source"]) || !valid_id(&p["target"]))
        {
            return Err("invalid pending pipe endpoint".into());
        }
    }
    Ok(())
}

semiotic_chart_core::export_layout_feed!(open, present, pending, MAX_INPUT_BYTES);
