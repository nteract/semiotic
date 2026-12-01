use semiotic4_physics::{charts, solve_json};
use serde_json::{json, Value};

fn source(chart: &str, spec: Value) -> Value {
    json!({"version":1,"priority":"separation","budget":64,"recipe":{"chart":chart,"spec":spec}})
}
fn project(source: &Value) -> Result<Value, String> {
    charts::project_json(&serde_json::to_vec(source).unwrap())
}

#[test]
fn each_chart_compiles_to_the_public_frame_input() {
    let examples: Value =
        serde_json::from_str(include_str!("../../../fixtures/physics/review.json")).unwrap();
    for entry in examples.as_array().unwrap() {
        let wire = serde_json::to_vec(&entry["source"]).unwrap();
        let projected = project(&entry["source"]).unwrap();
        let request = charts::compile_json(&wire).unwrap();
        assert_eq!(projected["request"], request);
        let result = solve_json(&serde_json::to_vec(&request).unwrap()).unwrap();
        assert_eq!(
            projected["semantics"].as_array().unwrap().len(),
            result.authored.positions.len()
        );
    }
}

#[test]
fn typed_source_rejects_positional_rows_duplicate_fields_and_bad_references() {
    let wrong_row = source(
        "UnitPileChart",
        json!({"unitValue":2,"data":[["first","A",3]]}),
    );
    assert!(project(&wrong_row).is_err());
    let duplicate=br#"{"version":1,"priority":"separation","budget":64,"recipe":{"chart":"UnitPileChart","spec":{"unitValue":1,"data":[{"id":"a","id":"b","category":"x","value":1}]}}}"#;
    assert!(charts::compile_json(duplicate).is_err());
    let bad = source(
        "ProcessFlowChart",
        json!({"stages":["A"],"data":[{"id":"1","stage":"B","work":1}]}),
    );
    assert!(project(&bad).is_err());
    let cycle = source(
        "ChainReactionChart",
        json!({"data":[{"id":"a","lane":"L","done":false,"dependsOn":["b"]},{"id":"b","lane":"L","done":false,"dependsOn":["a"]}]}),
    );
    assert!(project(&cycle).is_err());
}

#[test]
fn source_conservation_and_expansion_limits_hold_at_input_extremes() {
    let many = source(
        "UnitPileChart",
        json!({"unitValue":1,"data":[{"id":"a","category":"c","value":4294967295u32}]}),
    );
    assert!(project(&many).unwrap_err().contains("64 bodies"));
    let amount = source(
        "UnitPileChart",
        json!({"unitValue":4294967295u32,"data":[{"id":"a","category":"c","value":1}]}),
    );
    let view = project(&amount).unwrap();
    assert_eq!(view["semantics"][0]["amount"], 1);
    assert_eq!(view["request"]["bodies"][0]["radius"], 1);
    let combine = source(
        "CrucibleChart",
        json!({"data":[{"id":"a","amount":2},{"id":"b","amount":3}],
        "combines":[{"product":"out","sources":["a","b"],"loss":6}]}),
    );
    assert!(project(&combine).is_err());
    let extremes = source(
        "GaltonBoardChart",
        json!({"bins":2,"extent":[i32::MIN,i32::MAX],
        "data":[{"id":"left","value":i32::MIN},{"id":"right","value":i32::MAX}]}),
    );
    let bins = project(&extremes).unwrap();
    assert_eq!(bins["semantics"][0]["bin"], 0);
    assert_eq!(bins["semantics"][1]["bin"], 1);
}

#[test]
fn sparse_rows_and_routes_count_toward_the_source_limit() {
    let rows: Vec<_> = (0..4096)
        .map(|i| json!({"id":i.to_string(),"category":"A","value":u32::from(i == 0)}))
        .collect();
    let links: Vec<_> = (0..4096)
        .map(|i| json!({"id":i.to_string(),"source":"a","target":"b","value":u32::from(i == 0)}))
        .collect();
    let pile = source("UnitPileChart", json!({"unitValue":1,"data":rows}));
    let packet = source(
        "PacketFlowChart",
        json!({"unitsPerPacket":1,"nodes":[{"id":"a","x":30,"y":60},{"id":"b","x":100,"y":60}],"links":links}),
    );
    for (mut recipe, field) in [(pile, "data"), (packet, "links")] {
        assert_eq!(
            project(&recipe).unwrap()["semantics"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        let records = recipe["recipe"]["spec"][field].as_array_mut().unwrap();
        let mut extra = records.last().unwrap().clone();
        extra["id"] = json!("extra");
        records.push(extra);
        assert!(project(&recipe).unwrap_err().contains("4096"));
    }
}

#[test]
fn zero_value_rows_count_toward_the_category_limit() {
    let rows: Vec<_> = (0..8)
        .map(|i| json!({"id":i.to_string(),"category":i.to_string(),"value":u32::from(i == 0)}))
        .collect();
    let mut pile = source("UnitPileChart", json!({"unitValue":1,"data":rows}));
    assert!(project(&pile).is_ok());
    pile["recipe"]["spec"]["data"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"ninth","category":"ninth","value":0}));
    assert!(project(&pile).unwrap_err().contains("eight categories"));
}
