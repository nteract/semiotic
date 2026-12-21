use semiotic4_static::{render, semantic, Mode, RowFeed};
use serde_json::{json, Value};

fn bar(id: &str, value: f64, source: &str) -> Value {
    json!({"id":id, "category":id, "value":value, "barTrace":{
        "unit":"USD", "aggregate":"sum", "revision":7,
        "inputs":[{"sourceId":source, "value":value}]
    }})
}

fn request(rows: Value) -> Vec<u8> {
    serde_json::to_vec(&json!({
        "version":3, "chart":"bar", "plot":{"width":300, "height":150},
        "sort":"value-desc", "capacity":2, "rows":rows
    }))
    .unwrap()
}

fn decode(bytes: &[u8]) -> Value {
    serde_json::from_slice(bytes).unwrap()
}

#[test]
fn sorted_output_joins_exact_values_and_escapes_source_ids() {
    let zero = bar("zero", 0.0, "gift");
    let mut net = bar("net", 0.125, "sale");
    net["barTrace"]["inputs"] = json!([
        {"sourceId":"sale", "value":1e20},
        {"sourceId":"a\"/><script>&", "value":0.125},
        {"sourceId":"refund", "value":-1e20}
    ]);
    let bytes = request(json!([zero, net]));
    let scene = decode(&render(&bytes, Mode::Scene).unwrap());
    assert_eq!(scene["rows"], json!([net, zero]));
    let svg = String::from_utf8(render(&bytes, Mode::Svg).unwrap()).unwrap();
    assert_eq!(svg.matches(" data-bar-trace=").count(), 2);
    assert_eq!(svg.matches(" data-value=").count(), 2);
    assert!(svg.contains("data-value=\"0.125\""));
    assert!(!svg.contains("<script>"));
    assert!(svg.contains("&lt;script&gt;&amp;"));
    assert!(svg.find("refund").unwrap() < svg.find("gift").unwrap());
    let second = decode(&semantic::render(&bytes, 1, 1, false).unwrap());
    assert_eq!(
        second["table"]["rows"][0]["details"]["barTrace"],
        zero["barTrace"]
    );
    let plain = request(json!([{"id":"a","category":"A","value":3}]));
    let frame = decode(&render(&plain, Mode::Frame).unwrap());
    assert!(frame["scene"]["rows"][0].get("barTrace").is_none());
    assert!(!frame["svg"].as_str().unwrap().contains("data-bar-trace"));
}

#[test]
fn means_and_counts_reconcile_only_with_the_actual_divisor_and_unit_weights() {
    let mut row = bar("a", 2.0, "first");
    row["barTrace"]["aggregate"] = json!("mean");
    row["barTrace"]["inputs"] =
        json!([{"sourceId":"first","value":3},{"sourceId":"second","value":1}]);
    let check = |row: &Value| render(&request(json!([row])), Mode::Frame);
    check(&row).unwrap();
    row["value"] = json!(4);
    assert_eq!(check(&row).unwrap_err(), "invalidBarTrace");
    row["value"] = json!(2);
    row["barTrace"]["aggregate"] = json!("count");
    row["barTrace"]["inputs"][0]["value"] = json!(0);
    row["barTrace"]["inputs"][1]["value"] = json!(2);
    assert_eq!(check(&row).unwrap_err(), "invalidBarTrace");
    for i in 0..2 {
        row["barTrace"]["inputs"][i]["value"] = json!(1);
    }
    check(&row).unwrap();
    row["barTrace"]["inputs"][1]["sourceId"] = json!("first");
    assert_eq!(check(&row).unwrap_err(), "invalidBarTrace");
}

#[test]
fn rejected_push_preserves_contributors_and_capacity_evicts_by_arrival() {
    let north = bar("North", 12.0, "sale");
    let south = bar("South", -3.0, "refund");
    let bytes = request(json!([north, south]));
    let (mut feed, _) = RowFeed::open(&bytes, Mode::Frame).unwrap();
    let before = feed.semantic_page(0, 2).unwrap();
    let mut mixed = bar("Other", 2.0, "another");
    mixed["barTrace"]["revision"] = json!(8);
    let mut units = bar("Other", 1.0, "another");
    units["barTrace"]["unit"] = json!("EUR");
    let mut reduction = bar("Other", 1.0, "another");
    reduction["barTrace"]["aggregate"] = json!("count");
    for invalid in [
        mixed,
        units,
        reduction,
        bar("Other", 1.0, "refund"),
        json!({"id":"Other","category":"Other","value":1}),
    ] {
        assert_eq!(
            feed.push(&serde_json::to_vec(&[invalid]).unwrap(), Mode::Frame)
                .unwrap_err(),
            "invalidBarTrace"
        );
        assert_eq!(feed.semantic_page(0, 2).unwrap(), before);
    }
    let moved = bar("West", 5.0, "sale");
    let frame = decode(
        &feed
            .push(&serde_json::to_vec(&[&moved]).unwrap(), Mode::Frame)
            .unwrap(),
    );
    assert_eq!(frame["scene"]["rows"], json!([moved, south]));
    let after = decode(&feed.semantic_page(0, 2).unwrap());
    assert_eq!(after["sourceRevision"], 1);
    assert_eq!(
        after["table"]["rows"][0]["details"]["barTrace"],
        moved["barTrace"]
    );
    assert_eq!(
        after["table"]["rows"][1]["details"]["barTrace"],
        south["barTrace"]
    );
}

#[test]
fn malformed_contributions_are_refused_even_when_trimmed() {
    let good = bar("ok", 5.0, "order");
    for (field, bad) in [
        ("/barTrace", Value::Null),
        ("/barTrace", json!([7, "USD", "sum", []])),
        ("/barTrace/revision", json!(9_007_199_254_740_992u64)),
        ("/value", Value::Null),
        ("/barTrace/unit", json!(" ")),
        ("/barTrace/inputs", json!([])),
        ("/barTrace/inputs/0", json!(["order", 5])),
        ("/barTrace/inputs/0/sourceId", json!("")),
        ("/barTrace/inputs/0/value", json!(4)),
    ] {
        let mut row = good.clone();
        *row.pointer_mut(field).unwrap() = bad;
        assert!(
            render(
                &request(json!([row, good, bar("second", 2.0, "two")])),
                Mode::Scene
            )
            .is_err(),
            "{field}"
        );
    }
}
