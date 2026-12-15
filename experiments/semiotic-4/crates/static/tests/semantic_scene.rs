use semiotic4_static::{semantic, Mode, RowFeed};
use serde_json::{json, Value};

fn json(bytes: &[u8]) -> Value {
    serde_json::from_slice(bytes).unwrap()
}

#[test]
fn observation_pages_join_the_painted_scene_and_respect_rollback() {
    let request = json!({"version":3,"chart":"line","plot":{"width":200,"height":100},"capacity":4,
        "rows":[{"id":"z","x":2,"y":3},{"id":"gap","x":0},{"id":"a","x":1,"y":1},{"id":"tie","x":2,"y":3}]});
    let bytes = serde_json::to_vec(&request).unwrap();
    let (mut feed, _) = RowFeed::open(&bytes, Mode::Frame).unwrap();
    let before = json(&feed.semantic_page(0, 2).unwrap());
    let r = &before["table"]["rows"][0];
    assert_eq!(
        r["navigation"],
        json!({"previous":null,"next":2,"left":2,"right":3,"up":null,"down":3})
    );
    assert_eq!(before["table"]["rows"][1]["missing"], json!(["y"]));
    assert!(before["table"]["rows"][1]["navigation"].is_null());
    assert_eq!(
        before["table"]["statistics"][0],
        json!({"count":2,"min":0.0,"max":2.0})
    );
    assert_eq!(before["table"]["nextOffset"], 2);
    let rest = json(&feed.semantic_page(2, 2).unwrap());
    assert_eq!(rest["table"]["rows"][0]["navigation"]["previous"], 0);
    assert!(rest["table"]["nextOffset"].is_null());
    assert_eq!(
        before["evidence"]["markCountByType"],
        json!({"point":3,"line":1})
    );
    assert!(feed
        .push(br#"[{"id":"a","x":9,"y":8}]"#, Mode::Frame)
        .is_err());
    assert_eq!(before, json(&feed.semantic_page(0, 2).unwrap()));
    feed.push(br#"[{"id":"new","x":4,"y":9}]"#, Mode::Frame)
        .unwrap();
    let after = json(&feed.semantic_page(0, 1).unwrap());
    assert_eq!(after["sourceRevision"], 1);
    assert_eq!(after["table"]["rows"][0]["id"], "gap");
    assert_eq!(after["firstMarkRow"], 1);
    assert_eq!(after["table"]["totalRows"], 4);
    assert_eq!(feed.semantic_page(0, 513).unwrap_err(), "invalidPageSize");
    assert_eq!(
        json(&feed.semantic_page(100, 1).unwrap())["table"]["offset"],
        4
    );
}

#[test]
fn aggregate_window_evidence_describes_retained_windows_and_their_contributors() {
    let request = json!({"version":3,"chart":"line","plot":{"width":200,"height":100},
        "aggregate":{"window":"hopping","size":8,"hop":4,"stat":"mean","retain":8},
        "rows":[{"id":"a","x":1,"y":2},{"id":"b","x":2,"y":6},{"id":"c","x":9,"y":12}]});
    let (mut feed, _) = RowFeed::open(&serde_json::to_vec(&request).unwrap(), Mode::Scene).unwrap();
    let scene = json(&feed.push(br#"{"op":"flush"}"#, Mode::Scene).unwrap());
    let page = json(&feed.semantic_page(0, 100).unwrap());
    let rows = scene["rows"].as_array().unwrap();
    assert!(rows.iter().any(|r| r["window"]["count"] == 2));
    assert_eq!(page["evidence"]["sourceRowCount"], rows.len());
    for (semantic, presented) in page["table"]["rows"].as_array().unwrap().iter().zip(rows) {
        assert_eq!(semantic["id"], presented["id"]);
        assert_eq!(semantic["cells"], json!([presented["x"], presented["y"]]));
        assert_eq!(semantic["details"]["window"], presented["window"]);
    }
}

#[test]
fn zero_bar_geometry_and_empty_evidence_describe_actual_svg_ink() {
    let mut input = json!({"version":3,"chart":"bar","plot":{"width":200,"height":100},
        "rows":[{"id":"zero","category":"A","value":0},{"id":"gap","category":"B"}]});
    let render = |input: &Value| {
        json(&semantic::render(&serde_json::to_vec(input).unwrap(), 0, 100, true).unwrap())
    };
    let out = render(&input);
    let shape = &out["semanticScene"]["table"]["rows"][0]["shape"];
    assert_eq!(shape["kind"], "rect");
    assert_eq!(shape["height"], 1.0);
    assert_eq!(out["evidence"], out["semanticScene"]["evidence"]);
    assert_eq!(out["evidence"]["markCountByType"], json!({"rect":1}));
    assert_eq!(out["evidence"]["omittedRowCount"], 1);
    assert!(out["svg"]
        .as_str()
        .unwrap()
        .contains("data-source-id=\"zero\""));
    input["rows"][0]["value"] = Value::Null;
    let empty = render(&input);
    assert_eq!(empty["evidence"]["status"], "empty");
    assert_eq!(empty["evidence"]["warnings"], json!(["EMPTY_SCENE"]));
    assert!(empty["semanticScene"]["firstMarkRow"].is_null());
}

#[test]
fn indexed_pages_match_fresh_reads_for_ties_omissions_and_extreme_offsets() {
    for chart in ["line", "bar"] {
        let rows: Vec<_> = (0..619)
            .map(|i| {
                let id = format!("row-{i}");
                let value = (i % 4 != 0).then_some(i % 11);
                if chart == "line" {
                    json!({"id":id,"x":i%7,"y":value})
                } else {
                    json!({"id":id,"category":id,"value":value})
                }
            })
            .collect();
        let request =
            json!({"version":3,"chart":chart,"plot":{"width":300,"height":150},"rows":rows});
        let bytes = serde_json::to_vec(&request).unwrap();
        let (feed, _) = RowFeed::open(&bytes, Mode::Scene).unwrap();
        for (offset, limit) in [(15, 1), (511, 85), (0, 512), (618, 12), (usize::MAX, 1)] {
            let cached = json(&feed.semantic_page(offset, limit).unwrap());
            let mut fresh = json(&semantic::render(&bytes, offset, limit, false).unwrap());
            fresh["sourceRevision"] = json!(0);
            assert_eq!(cached, fresh, "{chart} at {offset}");
        }
    }
}

#[test]
fn direction_uses_real_mark_sizes_and_names_the_step_even_off_page() {
    let request = json!({"version":3,"chart":"line","plot":{"width":180,"height":96},
        "xExtent":[0,180],"direction":true,
        "rows":[{"id":"A & B","x":18,"y":1},{"id":"<C>","x":54,"y":1}],
        "styleRules":[{"when":{"field":"id","eq":"<C>"},"style":{"radius":28,"dataState":"projected"}}]});
    let bytes = serde_json::to_vec(&request).unwrap();
    let export = json(&semantic::render(&bytes, 1, 1, true).unwrap());
    let page = json(&semantic::render(&bytes, 0, 1, false).unwrap());
    assert_eq!(page["evidence"], export["evidence"]);
    assert_eq!(
        export["semanticScene"]["table"]["rows"][0]["shape"]["radius"],
        28.0
    );
    assert_eq!(export["evidence"]["markCount"], 3);
    assert_eq!(export["evidence"]["annotationCount"], 0);
    assert_eq!(
        export["evidence"]["direction"],
        json!({"status":"withheld","reason":"clearance","from":"A & B","to":"<C>"})
    );
    let svg = export["svg"].as_str().unwrap();
    assert!(!svg.contains("path-direction"));
    assert!(svg.contains("Latest step from A &amp; B to &lt;C&gt; (projected)."));
}
