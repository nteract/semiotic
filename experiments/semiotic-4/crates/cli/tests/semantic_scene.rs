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
