use semiotic4_network::author::author_json;
use serde_json::{json, Value};

fn solve(input: &Value) -> Value {
    author_json(input.to_string().as_bytes()).unwrap()
}
fn chosen(out: &Value) -> &Value {
    &out["candidates"][out["ranking"]["selected"].as_u64().unwrap() as usize]
}
fn timed() -> Value {
    json!({"kind":"process","nodes":[{"id":"a"},{"id":"b"},{"id":"c"},{"id":"d"}],"edges":[
        {"id":"early","source":"a","target":"d","startTime":0,"endTime":4,"value":2},
        {"id":"late","source":"c","target":"b","startTime":3,"endTime":4,"value":1}],"goals":{}})
}

#[test]
fn rendered_transfer_check_accounts_for_time_before_the_second_link_starts() {
    let mut input = timed();
    let report = solve(&input);
    assert_eq!(report["comparison"]["count"], 24);
    assert_eq!(chosen(&report)["metrics"]["avoidCrossings"], 0);
    let scene = &chosen(&report)["scene"];
    let transform = &scene["edges"][0]["transform"];
    assert!(transform.as_str().unwrap().starts_with("matrix("));
    assert!(scene["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .all(|n| &n["transform"] == transform && n["localRect"]["height"] == 28));
    assert!(scene["edges"]
        .as_array()
        .unwrap()
        .iter()
        .all(|e| &e["transform"] == transform));
    input["edges"][1]["startTime"] = json!(0);
    let shared = solve(&input);
    assert_eq!(chosen(&shared)["metrics"]["avoidCrossings"], 1);
    assert!(chosen(&shared)["metrics"]["leaveRoom"].as_u64().unwrap() > 0);
    input["edges"][0]["endTime"] = json!(4_294_967_295u32);
    input["edges"][1]["startTime"] = json!(4_294_967_294u32);
    input["edges"][1]["endTime"] = json!(4_294_967_295u32);
    assert_eq!(chosen(&solve(&input))["metrics"]["avoidCrossings"], 0);
}

#[test]
fn implied_circular_stages_keep_long_forward_links_and_return_identity() {
    let mut g = json!({"kind":"circular","nodes":[{"id":"a"},{"id":"b"},{"id":"c"}],
        "edges":[{"id":"a-b","source":"a","target":"b","value":20},{"id":"b-c","source":"b","target":"c","value":19},
           {"id":"shortcut","source":"a","target":"c","value":10},{"id":"back","source":"c","target":"a","value":1},
           {"id":"self","source":"b","target":"b","value":1}],"routing":{"maxFullLinks":0}});
    let report = solve(&g);
    let winner = chosen(&report);
    assert_eq!(winner["order"], json!([["a"], ["b"], ["c"]]));
    assert_eq!(winner["routing"]["counts"], json!({"full":0,"faded":2}));
    let edges = winner["scene"]["edges"].as_array().unwrap();
    assert_eq!(edges.iter().filter(|e| e["id"] == "back").count(), 2);
    assert_eq!(edges.iter().filter(|e| e["id"] == "self").count(), 2);
    assert_eq!(edges.iter().filter(|e| e["id"] == "shortcut").count(), 1);
    assert_eq!(winner["metrics"]["leaveRoom"], 0);
    g["nodes"][0]["layer"] = json!(0);
    assert!(author_json(g.to_string().as_bytes()).is_err());
}

#[test]
fn increasing_one_weight_cannot_raise_its_scaled_cost_in_the_same_pool() {
    let mut input = timed();
    input["nodes"][0]["group"] = json!("one");
    input["nodes"][3]["group"] = json!("one");
    let mut previous = u64::MAX;
    for w in (0..=100).step_by(5) {
        input["goals"] = json!({"keepOrder":20,"leaveRoom":75,"keepGroupsTogether":w});
        let report = solve(&input);
        let cost = chosen(&report)["metrics"]["keepGroupsTogether"]
            .as_u64()
            .unwrap();
        assert!(cost <= previous);
        previous = cost;
    }
    for key in ["goals", "budget", "routing"] {
        let mut invalid = timed();
        invalid[key] = Value::Null;
        assert!(
            author_json(invalid.to_string().as_bytes()).is_err(),
            "{key}"
        );
    }
    let duplicate=br#"{"kind":"process","goals":{"avoidCrossings":false,"avoidCrossings":10},"nodes":[{"id":"n"}],"edges":[]}"#;
    assert!(author_json(duplicate).is_err());
}

#[test]
fn every_author_profile_preserves_a_typed_empty_refusal() {
    use semiotic4_network::{author::try_author_json, Refusal};
    for kind in [
        "force",
        "tree",
        "circlepack",
        "dag",
        "process",
        "sankey",
        "circular",
        "dag-optimal",
        "sankey-optimal",
        "process-optimal",
        "circular-optimal",
        "force-optimal",
        "orbit-optimal",
        "tree-optimal",
        "cluster-optimal",
        "partition-optimal",
        "treemap-optimal",
        "circlepack-optimal",
        "matrix-optimal",
        "chord-optimal",
        "radial-optimal",
        "arc-optimal",
    ] {
        let source = json!({"kind":kind,"nodes":[],"edges":[]});
        let bytes = serde_json::to_vec(&source).unwrap();
        let refusal = try_author_json(&bytes).unwrap_err();
        assert!(matches!(refusal, Refusal::Empty(_)), "{kind}: {refusal}");
        assert_eq!(author_json(&bytes).unwrap_err(), refusal.message());
    }
}

#[test]
fn a_shared_sentence_does_not_make_an_invalid_request_pending() {
    use semiotic4_network::{author::try_author_json, Refusal};
    let rank = json!({"kind":"rank","authored":"a","evidenceId":"pool",
        "measures":{"keepOrder":"inversions"},"candidates":[]});
    let mut wrong_first = rank.clone();
    wrong_first["candidates"] = json!([{"id":"b","name":"B","metrics":{"keepOrder":0}}]);
    let mut cases = vec![(rank, wrong_first)];
    for (kind, count) in [("force", 65), ("sankey-optimal", 129)] {
        cases.push((
            json!({"kind":kind,"nodes":[],"edges":[]}),
            json!({"kind":kind,"nodes":vec![json!({"id":"x"});count],"edges":[]}),
        ));
    }
    cases.push((
        json!({"kind":"circlepack-optimal","nodes":[]}),
        json!({"kind":"circlepack-optimal","nodes":[],"width":0}),
    ));
    for (waiting, invalid) in cases {
        let empty = try_author_json(waiting.to_string().as_bytes()).unwrap_err();
        let error = try_author_json(invalid.to_string().as_bytes()).unwrap_err();
        assert_eq!(empty.message(), error.message());
        assert!(matches!(empty, Refusal::Empty(_)));
        assert!(matches!(error, Refusal::Invalid(_)));
    }
}

#[test]
fn a_link_named_after_its_ends_is_not_named_twice() {
    let source = |id: &str| {
        json!({"kind":"sankey","plot":{"width":300,"height":130},
            "nodes":[{"id":"Mill","layer":0},{"id":"Shop","layer":1}],
            "edges":[{"id":id,"source":"Mill","target":"Shop","value":7}]})
    };
    for (id, label) in [
        (r#"["Mill","Shop"]"#, "Mill → Shop"),
        ("bread", "bread · Mill → Shop"),
        (r#"["Shop","Mill"]"#, r#"["Shop","Mill"] · Mill → Shop"#),
    ] {
        let bytes = serde_json::to_vec(&source(id)).unwrap();
        let page = semiotic4_network::delivery::render(
            &bytes,
            semiotic4_network::delivery::Output::Page(0, 10),
        )
        .unwrap();
        let page: serde_json::Value = serde_json::from_slice(&page).unwrap();
        let rows = page["table"]["rows"].as_array().unwrap();
        let link = rows
            .iter()
            .find(|row| row["id"] == format!("link:{id}"))
            .unwrap();
        assert_eq!(link["cells"], json!([label, 7]), "{id}");
    }
}
