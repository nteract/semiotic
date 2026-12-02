#![cfg(feature = "frames")]
use semiotic_chart_core::frames::{
    describe_json, vocabulary, Origin, MAX_INPUT_BYTES, VOCABULARY_JSON,
};
use serde_json::{json, Value};
use std::collections::BTreeSet;

#[test]
fn shipped_vocabulary_has_distinct_nonempty_requirements_and_stable_names() {
    let vocab = vocabulary();
    let facts: BTreeSet<_> = vocab.facts.iter().copied().collect();
    let frames: BTreeSet<_> = vocab.frames.iter().map(|frame| frame.id).collect();
    assert_eq!(vocab.version, 1);
    assert_eq!(facts.len(), vocab.facts.len());
    assert_eq!(frames.len(), vocab.frames.len());
    let mut requirements = BTreeSet::new();
    let source: Value = serde_json::from_str(VOCABULARY_JSON).unwrap();
    let definitions = source["frames"].as_array().unwrap();
    assert_eq!(definitions.len(), vocab.frames.len());
    for (frame, definition) in vocab.frames.iter().zip(definitions) {
        let required: BTreeSet<_> = frame.requires.iter().copied().collect();
        assert!(!required.is_empty() && required.is_subset(&facts));
        assert_eq!(required.len(), frame.requires.len());
        assert!(requirements.insert(required), "duplicate frame concept");
        assert_eq!(definition["id"], frame.id);
        assert_eq!(definition["requires"], json!(frame.requires));
        for field in ["label", "description", "question"] {
            assert!(!definition[field].as_str().unwrap().is_empty());
        }
    }
}

#[test]
fn layers_keep_own_evidence_and_report_all_witnesses_in_input_order() {
    let mut request = json!({
        "version": 1, "layers": [
            {"id":"routes", "facts":["linkedItems","directedLinks"]},
            {"id":"amounts", "facts":["transferAmounts","encodedValue"]},
            {"id":"payments", "facts":["linkedItems","directedLinks","transferAmounts"]},
            {"id":"refunds", "facts":["linkedItems","directedLinks","transferAmounts"]}
        ]
    });
    let report = describe_json(&serde_json::to_vec(&request).unwrap()).unwrap();
    assert_eq!(report.origin, Origin::Declared);
    assert_eq!(
        report.shared_layers(&["flows", "connections"]).unwrap(),
        ["payments", "refunds"]
    );
    assert!(report
        .shared_layers(&["measurements", "connections"])
        .unwrap()
        .is_empty());
    assert_eq!(
        report.shared_layers(&[]).unwrap(),
        ["routes", "amounts", "payments", "refunds"]
    );
    assert_eq!(
        serde_json::to_value(&report).unwrap()["matches"],
        json!([
            {"frame":"measurements","layers":["amounts"]},
            {"frame":"connections","layers":["routes","payments","refunds"]},
            {"frame":"flows","layers":["payments","refunds"]}
        ])
    );
    assert!(serde_json::to_value(&report)
        .unwrap()
        .get("sharedLayers")
        .is_none());
    request["together"] = json!(["flows", "connections"]);
    let wire = describe_json(&serde_json::to_vec(&request).unwrap()).unwrap();
    assert_eq!(
        serde_json::to_value(&wire).unwrap()["sharedLayers"],
        json!(["payments", "refunds"])
    );
}

#[test]
fn empty_views_and_facts_are_valid_but_ambiguous_records_are_rejected() {
    let request = json!({"version":1,"layers":[],"together":[]});
    let empty = describe_json(&serde_json::to_vec(&request).unwrap()).unwrap();
    assert!(empty.matches.is_empty());
    assert_eq!(
        serde_json::to_value(empty).unwrap()["sharedLayers"],
        json!([])
    );
    let inspect = |input: &Value| describe_json(&serde_json::to_vec(input).unwrap());
    let mut req = json!({"version":1,"layers":[{"id":"blank","facts":[]}]});
    assert!(inspect(&req).unwrap().matches.is_empty());
    for layers in [
        json!([{"id":"x","facts":["typo"]}]),
        json!([{"id":"x","facts":["linkedItems","linkedItems"]}]),
        json!([{"id":"x","facts":[]},{"id":"x","facts":[]}]),
        json!([{"id":" ","facts":[]}]),
        json!([{"id":"a".repeat(129),"facts":[]}]),
        json!([["x", []]]),
        json!([{"id":"x","facts":[],"other":0}]),
    ] {
        req["layers"] = layers;
        assert!(inspect(&req).is_err(), "{req}");
    }
    for selection in [json!(null), json!(["typo"]), json!(["flows", "flows"])] {
        let mut selected = request.clone();
        selected["together"] = selection;
        assert!(inspect(&selected).is_err());
    }
    assert!(describe_json(br#"{"version":1,"version":1,"layers":[]}"#).is_err());
    assert!(inspect(&json!({"version":2,"layers":[]})).is_err());
    assert!(inspect(&json!({"version":1,"origin":"network","layers":[]})).is_err());
    assert!(describe_json(&vec![b' '; MAX_INPUT_BYTES + 1]).is_err());
    req["layers"] = Value::Array(
        (0..129)
            .map(|i| json!({"id": i.to_string(),"facts":[]}))
            .collect(),
    );
    assert!(inspect(&req).is_err());
}
