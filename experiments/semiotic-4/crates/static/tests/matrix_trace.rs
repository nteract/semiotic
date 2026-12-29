#![cfg(not(target_arch = "wasm32"))]

use semiotic4_static::service::{render, Output};
use serde_json::{json, Value};

fn matrix(stack: bool) -> Value {
    let mut traces = vec![];
    for (category, series, denominator, inputs) in [
        (
            "A",
            "Day",
            5,
            json!([{"sourceId":"sale", "value":1e20},
            {"sourceId":"a\"/><script>&","value":2},{"sourceId":"return","value":-1e20}]),
        ),
        ("A", "Night", 5, json!([{"sourceId":"refund","value":-3}])),
        ("B", "Day", 0, json!([{"sourceId":"gift","value":0}])),
        ("B", "Night", 0, json!([])),
    ] {
        let mut trace = json!({"category":category, "series":series, "aggregate":"sum",
            "unit":"USD", "revision":7, "inputs":inputs});
        if stack {
            trace["denominator"] = json!(denominator);
        }
        traces.push(trace);
    }
    json!({"version":1, "chart":if stack {"stacked-bar"} else {"grouped-bar"},
        "plot":{"width":300, "height":150}, "data":{"normalize":stack, "series":["Day","Night"],
            "rows":[{"id":"A","values":[2,-3]}, {"id":"B","values":[0,0]}], "barTraces":traces}})
}

#[test]
fn published_cells_follow_their_raw_values_in_svg_and_every_page() {
    for stack in [false, true] {
        for orientation in ["vertical", "horizontal"] {
            let mut request = matrix(stack);
            request["data"]["orientation"] = json!(orientation);
            let bytes = serde_json::to_vec(&request).unwrap();
            let result: Value =
                serde_json::from_slice(&render(&bytes, Output::Evidence).unwrap()).unwrap();
            let svg = result["svg"].as_str().unwrap();
            assert_eq!(svg.matches(" data-bar-trace=").count(), 4);
            assert!(svg.contains("data-value=\"-3\""));
            assert!(!svg.contains("<script>"));
            assert!(svg.contains("&lt;script&gt;&amp;"));
            let cells = &result["semanticScene"]["table"]["rows"];
            for offset in 0..4 {
                let page: Value = serde_json::from_slice(
                    &render(&bytes, Output::Semantics { offset, limit: 1 }).unwrap(),
                )
                .unwrap();
                let i = offset;
                let row = &page["table"]["rows"][0];
                assert_eq!(row["id"], cells[i]["id"]);
                assert_eq!(row["details"]["barTrace"], request["data"]["barTraces"][i]);
                assert_eq!(row["details"], cells[i]["details"]);
                assert_eq!(row["cells"][1], json!([2, -3, 0, 0])[i]);
            }
            request["data"].as_object_mut().unwrap().remove("barTraces");
            let bare = serde_json::to_vec(&request).unwrap();
            let plain: Value =
                serde_json::from_slice(&render(&bare, Output::Evidence).unwrap()).unwrap();
            assert!(plain["semanticScene"]["table"]["rows"][0]
                .get("details")
                .is_none());
            assert!(!plain["svg"].as_str().unwrap().contains("data-bar-trace"));
        }
    }
}

#[test]
fn refuse_unreconciled_or_misidentified_cells_even_outside_the_requested_page() {
    for (path, replacement) in [
        ("/data/barTraces", Value::Null),
        ("/data/barTraces", json!([])),
        ("/data/barTraces/1/unit", json!("GBP")),
        ("/data/barTraces/1/revision", json!(8)),
        ("/data/barTraces/1/series", json!("Day")),
        ("/data/barTraces/1/category", json!("B")),
        ("/data/barTraces/1/denominator", json!(-1)),
        ("/data/barTraces/1/inputs", json!([])),
        ("/data/barTraces/1/inputs/0/sourceId", json!("sale")),
        ("/data/barTraces/1/inputs/0/value", json!(-4)),
        (
            "/data/barTraces/1/inputs/0",
            json!({"sourceId":"refund","value":-3,"secret":"hidden"}),
        ),
        ("/data/barTraces/3/denominator", Value::Null),
        ("/data/normalize", json!(false)),
        ("/chart", json!("likert")),
    ] {
        let mut request = matrix(true);
        *request.pointer_mut(path).unwrap() = replacement;
        let bytes = serde_json::to_vec(&request).unwrap();
        assert!(
            render(
                &bytes,
                Output::Semantics {
                    offset: 0,
                    limit: 1
                }
            )
            .is_err(),
            "{path}"
        );
    }
}

#[test]
fn patterned_stacks_keep_their_trace_and_their_own_readings() {
    let mut request = matrix(true);
    request["styleRules"] =
        json!([{"when":{"field":"category","eq":"Night"},"style":{"dataState":"projected"}}]);
    let bytes = render(request.to_string().as_bytes(), Output::Evidence).unwrap();
    let result: Value = serde_json::from_slice(&bytes).unwrap();
    let svg = result["svg"].as_str().unwrap();
    // Both Night marks have a pattern. Only the nonzero one needs a ramp.
    let patterned = svg
        .split("<g data-role=\"bar\"")
        .skip(1)
        .map(|s| s.split_once('>').unwrap().0)
        .filter(|tag| tag.contains("fill=\"url(#s4-tile-"))
        .collect::<Vec<_>>();
    assert_eq!(patterned.len(), 2);
    assert!(patterned
        .iter()
        .all(|tag| tag.contains("data-state=\"projected\"")));
    assert_eq!(svg.matches("<pattern ").count(), 3);
    assert_eq!(svg.matches("<linearGradient ").count(), 1);
    let rows = result["semanticScene"]["table"]["rows"].as_array().unwrap();
    for (i, row) in rows.iter().enumerate() {
        assert_eq!(row["details"]["barTrace"], request["data"]["barTraces"][i]);
        assert_eq!(row["details"]["dataState"] == "projected", i % 2 == 1);
    }
}
