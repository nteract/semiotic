//! Intent as the scatterplot engine accepts and reports it. The scatterplot
//! has no setting an aim chooses, so intent never moves a point.
use semiotic4_scatter::{render, RenderMode};
use serde_json::{json, Value};

fn request(rows: Value, extra: Value) -> Vec<u8> {
    let mut request = json!({
        "version": 2,
        "capacity": 8,
        "idType": "string",
        "plot": { "width": 300, "height": 200 },
        "commands": [{ "op": "appendBatch", "expectedRevision": 0, "rows": rows }]
    });
    request
        .as_object_mut()
        .unwrap()
        .extend(extra.as_object().unwrap().clone());
    serde_json::to_vec(&request).unwrap()
}

fn rows() -> Value {
    json!([
        { "id": "A", "x": 1, "y": 2, "category": "north" },
        { "id": "B", "x": 3, "y": 5, "category": "south" }
    ])
}

/// Members to add to a request, with or without a color for each category.
fn with(mut extra: Value, colored: bool) -> Value {
    if colored {
        extra["points"] = json!({ "colors": { "north": "#1b6ca8", "south": "#b8531b" } });
    }
    extra
}

fn scene(extra: Value) -> Value {
    serde_json::from_slice(&render(&request(rows(), extra), RenderMode::Scene).expect("renders"))
        .unwrap()
}

fn svg(extra: Value) -> String {
    String::from_utf8(render(&request(rows(), extra), RenderMode::Svg).expect("renders")).unwrap()
}

fn statuses(scene: &Value) -> Vec<(String, String)> {
    scene["intent"]["aims"]
        .as_array()
        .expect("aims")
        .iter()
        .map(|aim| {
            (
                aim["aim"].as_str().unwrap().to_owned(),
                aim["status"].as_str().unwrap().to_owned(),
            )
        })
        .collect()
}

#[test]
fn a_request_without_intent_reports_none_and_draws_the_same_chart() {
    let intent = json!({ "intent": { "priorities": ["groups", "measurements", "flows"] } });
    for colored in [false, true] {
        let without = scene(with(json!({}), colored));
        assert!(without.get("intent").is_none());
        let mut stated = scene(with(intent.clone(), colored));
        stated
            .as_object_mut()
            .unwrap()
            .remove("intent")
            .expect("a receipt");
        assert_eq!(stated, without);
        assert_eq!(
            svg(with(intent.clone(), colored)),
            svg(with(json!({}), colored))
        );
    }
}

#[test]
fn readings_the_points_carry_are_fixed_and_the_rest_absent() {
    let intent = json!({ "intent": { "priorities": ["groups", "measurements", "flows"] } });
    let named =
        |pairs: [(&str, &str); 3]| pairs.map(|(aim, status)| (aim.to_owned(), status.to_owned()));
    let colored = scene(with(intent.clone(), true));
    assert_eq!(
        statuses(&colored),
        named([
            ("groups", "fixed"),
            ("measurements", "fixed"),
            ("flows", "absent")
        ])
    );
    // The rows still name categories. With no color apart, the points do not show them.
    let alike = scene(with(intent, false));
    assert_eq!(
        statuses(&alike),
        named([
            ("groups", "absent"),
            ("measurements", "fixed"),
            ("flows", "absent")
        ])
    );
    assert_eq!(
        alike["intent"]["aims"][0]["reason"],
        "No category has a color of its own."
    );
}

#[test]
fn the_report_holds_for_every_revision() {
    let intent = json!({ "intent": { "priorities": ["groups"] } });
    let trace: Value = serde_json::from_slice(
        &render(&request(rows(), with(intent, false)), RenderMode::Trace).expect("renders"),
    )
    .unwrap();
    assert_eq!(
        trace["initial"]["intent"],
        trace["steps"][0]["snapshot"]["intent"]
    );
    assert_eq!(trace["initial"]["intent"]["aims"][0]["status"], "absent");
}

#[test]
fn a_purpose_is_carried_and_an_unstated_one_is_unknown() {
    let stated =
        scene(json!({ "intent": { "purpose": { "intents": [{ "id": "correlation" }] } } }));
    assert_eq!(
        stated["intent"]["purpose"]["intents"][0]["id"],
        "correlation"
    );
    assert!(stated["intent"].get("fieldStatus").is_none());
    let unstated = scene(json!({ "intent": { "priorities": ["measurements"] } }));
    assert_eq!(
        unstated["intent"]["fieldStatus"]["purpose.intents"]["status"],
        "unknown"
    );
}

#[test]
fn a_malformed_intent_is_refused_with_its_place() {
    let refused = render(
        &request(rows(), json!({ "intent": { "priorities": ["grups"] } })),
        RenderMode::Scene,
    )
    .expect_err("an unknown aim is refused");
    assert_eq!(refused["error"], "invalidIntent");
    assert_eq!(refused["code"], "unknownAim");
    assert_eq!(refused["path"], "intent.priorities[0]");
}
