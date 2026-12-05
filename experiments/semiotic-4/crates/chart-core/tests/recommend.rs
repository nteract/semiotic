//! The published recommendation cases. The same file is checked through the
//! native binary and the communication command line.
#![cfg(feature = "recommend")]
use semiotic_chart_core::intent::recommend::recommend_json;
use serde_json::{json, Value};

fn fixture() -> Value {
    let path = format!(
        "{}/../../fixtures/intent-v1.json",
        env!("CARGO_MANIFEST_DIR")
    );
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

#[test]
fn the_published_recommendations_hold() {
    let fixture = fixture();
    let cases = fixture["recommend"].as_array().unwrap();
    assert!(cases.len() >= 7);
    for case in cases {
        let answer = recommend_json(case["request"].to_string().as_bytes()).unwrap();
        assert_eq!(answer, case["answer"], "{}", case["name"]);
    }
}

#[test]
fn an_intent_a_chart_refuses_is_refused_here_with_the_same_words() {
    let fixture = fixture();
    for case in fixture["refused"].as_array().unwrap() {
        let request =
            json!({ "version": 1, "data": { "kind": "table" }, "intent": case["intent"] });
        let error = recommend_json(request.to_string().as_bytes()).unwrap_err();
        assert!(error.contains(case["error"].as_str().unwrap()), "{error}");
    }
    for intent in fixture["accepted"].as_array().unwrap() {
        let request = json!({ "version": 1, "data": { "kind": "table" }, "intent": intent });
        recommend_json(request.to_string().as_bytes()).unwrap();
    }
}
