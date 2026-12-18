use semiotic4_scatter::{render, RenderMode};
use serde_json::{json, Value};

#[test]
fn authored_categories_follow_the_committed_row_across_edits_and_eviction() {
    let mut request = json!({"version":2,"idType":"string","capacity":2,"plot":{"width":100,"height":80},
        "points":{"radius":7,"colors":{"bus":"#2468ac"}},
        "commands":[{"op":"replace","expectedRevision":0,"rows":[{"id":"a","x":1,"y":2,"category":"bus"},
            {"id":"b","y":4,"category":"bus"}]}]});
    let render_page = |r: &Value| -> Value {
        let encoded = serde_json::to_vec(r).unwrap();
        serde_json::from_slice(&render(&encoded, RenderMode::Evidence).unwrap()).unwrap()
    };
    let initial = render_page(&request);
    let rows = &initial["semanticScene"]["table"]["rows"];
    assert_eq!(rows[0]["shape"]["radius"], 7.0);
    assert_eq!(rows[0]["details"]["category"], "bus");
    assert_eq!(rows[1]["details"]["category"], "bus");
    assert!(rows[1]["shape"].is_null());
    assert_eq!(initial["evidence"]["markCount"], 1);
    let history = request["commands"].as_array_mut().unwrap();
    history.push(json!({"op":"append","expectedRevision":1,"row":{"id":"c","x":5,"y":4}}));
    history.push(
        json!({"op":"update","expectedRevision":2,"row":{"id":"b","x":2,"y":1,"category":"rail"}}),
    );
    let after = render_page(&request);
    let page = &after["semanticScene"];
    assert_eq!(page["sourceRevision"], 3);
    assert_eq!(page["table"]["rows"][0]["details"]["category"], "rail");
    assert_eq!(page["table"]["rows"][1]["id"], "c");
    assert!(page["table"]["rows"][1].get("details").is_none());
    assert_eq!(page["evidence"]["drawnRowCount"], 2);
    assert_eq!(page["evidence"], after["evidence"]);
}

fn sized_request() -> Value {
    json!({"version":2, "idType":"string", "capacity":4, "plot":{"width":240,"height":150},
    "points":{"size":{"domain":[0, 100],"range":[2, 14],"label":"Volume & units"}},
    "commands":[{"op":"replace","expectedRevision":0,"rows":[
        {"id":"sale","x":-0.0,"y":2,"size":25,"category":"North"},
        {"id":"free","x":0,"y":2,"size":0},
        {"id":"unknown","x":0,"y":2,"size":null},
        {"id":"large","x":5,"y":5,"size":100}
    ]}]})
}

#[test]
fn sized_points_share_ink_hits_navigation_and_omissions() {
    use semiotic4_scatter::Session;
    let mut session = Session::open(&serde_json::to_vec(&sized_request()).unwrap()).unwrap();
    let page: Value = serde_json::from_slice(&session.semantic_page(0, 4, true).unwrap()).unwrap();
    let rows = &page["semanticScene"]["table"]["rows"];
    assert_eq!(
        rows[0]["details"],
        json!({"size":25.0,"coincident":1,"category":"North","sizeLabel":"Volume & units"})
    );
    assert_eq!(rows[0]["shape"]["radius"], 52_f64.sqrt());
    assert_eq!(rows[1]["shape"]["radius"], 2.0);
    assert_eq!(rows[1]["navigation"]["next"], 3);
    assert_eq!(rows[2]["missing"], json!(["size"]));
    assert!(rows[2]["shape"].is_null());
    assert_eq!(rows[3]["shape"]["radius"], 14.0);
    assert_eq!(page["evidence"]["markCount"], 3);
    let svg = page["svg"].as_str().unwrap();
    assert!(svg.contains("area by Volume &amp; units"));
    assert!(svg.contains(r#"r="2" data-size="0" data-coincident="1""#));
    assert!(!svg.contains(r#"data-source-id="unknown""#));
    assert_eq!(session.hit(1, 0., 150.), Some(Some(1)));
    assert_eq!(session.hit(1, 6., 150.), Some(Some(0)));
    assert_eq!(session.hit(1, 253., 0.), Some(Some(3)));
    assert_eq!(session.hit(1, 255., 0.), Some(None));
    let scene: Value = serde_json::from_slice(&session.scene_json().unwrap()).unwrap();
    assert_eq!(
        scene["presentation"]["diagnostics"],
        json!(["missingSize", "coincidentPoints"])
    );
    assert_eq!(
        scene["presentation"]["accessibility"]["navigation"],
        json!([0, 1, 3])
    );
    assert_eq!(scene["presentation"]["markBleed"], 15.);
    assert_eq!(scene["rows"][1]["size"], 0.);
    assert_eq!(scene["omissions"], json!([[2, ["size"]]]));
}

#[test]
fn size_edits_recount_retained_peers_and_reject_the_entire_bad_batch() {
    use semiotic4_scatter::Session;
    let mut s = Session::open(&serde_json::to_vec(&sized_request()).unwrap()).unwrap();
    let before = s.scene_json().unwrap();
    let apply = |s: &mut Session, cmd: Value| s.dispatch(&serde_json::to_vec(&cmd).unwrap());
    for bad in [json!(-1), json!(101), json!("0")] {
        let error = apply(
            &mut s,
            json!({"op":"appendBatch","expectedRevision":1,"rows":[
            {"id":"bad","size":bad},{"id":"a"},{"id":"b"},{"id":"c"},{"id":"d"}]}),
        )
        .unwrap_err();
        assert_eq!(
            error,
            json!({"error":"invalidSize","id":"bad","field":"size"})
        );
        assert_eq!(s.scene_json().unwrap(), before);
    }
    apply(
        &mut s,
        json!({"op":"append","expectedRevision":1,"row":{"id":"new","x":4,"y":1,"size":75}}),
    )
    .unwrap();
    assert_eq!(s.delta(1).unwrap(), b"null");
    let scene: Value = serde_json::from_slice(&s.scene_json().unwrap()).unwrap();
    assert_eq!(scene["rows"][0]["coincident"], 0);
    assert_eq!(scene["sourceMap"][3], json!([4, "new"]));
    apply(
        &mut s,
        json!({"op":"update","expectedRevision":2,"row":{"id":"unknown","x":0,"y":2,"size":100}}),
    )
    .unwrap();
    assert_eq!(s.hit(3, 12., 112.5), Some(Some(2)));
    apply(
        &mut s,
        json!({"op":"update","expectedRevision":3,"row":{"id":"unknown","x":0}}),
    )
    .unwrap();
    assert_eq!(s.hit(4, 12., 112.5), Some(None));
    let scene: Value = serde_json::from_slice(&s.scene_json().unwrap()).unwrap();
    assert_eq!(scene["omissions"], json!([[2, ["y", "size"]]]));
    assert_eq!(scene["rows"][0]["coincident"], 0);
    assert_eq!(scene["rows"][2]["radius"], 14.);
}

#[test]
fn size_scale_refuses_conflicts_and_handles_extreme_finite_values() {
    let mut req = sized_request();
    let scale = req["points"]["size"].clone();
    for points in [
        json!({"radius":3, "size":scale}),
        json!({"size":null}),
        json!({"size":{"domain":[2,1],"range":[2,5],"label":"Units"}}),
        json!({"size":{"domain":[0,1],"range":[5,5],"label":"Units"}}),
        json!({"size":{"domain":[0,1],"range":[2,50],"label":"Units"}}),
        json!({"size":{"domain":[0,1],"range":[2,5],"label":" "}}),
        json!({"size":[[0,1],[2,3],"Units"]}),
        json!({}),
    ] {
        req["points"] = points;
        assert!(semiotic4_scatter::Session::open(&serde_json::to_vec(&req).unwrap()).is_err());
    }
    req["points"] = json!({"size":{"domain":[0,f64::MAX],"range":[0.5,32],"label":"Units"}});
    req["commands"][0]["rows"][3]["size"] = json!(f64::MAX);
    let output = render(&serde_json::to_vec(&req).unwrap(), RenderMode::Evidence).unwrap();
    let page: Value = serde_json::from_slice(&output).unwrap();
    assert_eq!(
        page["semanticScene"]["table"]["rows"][3]["shape"]["radius"],
        32.
    );
}
