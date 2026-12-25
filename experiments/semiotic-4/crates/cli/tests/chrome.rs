//! What a scatterplot draws around its plot, and the sizes its points are
//! drawn at when the plot is small.
use semiotic4_scatter::{render, RenderMode};
use serde_json::{json, Value};

fn request(plot: Value, extra: Value) -> Vec<u8> {
    let mut request = json!({
        "version": 3,
        "capacity": 8,
        "idType": "string",
        "plot": plot,
        "title": { "text": "Orders" },
        "axes": { "x": { "label": "Week" }, "y": { "label": "Units" } },
        "seriesLabel": "2026",
        "commands": [
            { "op": "appendBatch", "expectedRevision": 0, "rows": [
                { "id": "A", "x": 1, "y": 2 },
                { "id": "B", "x": 3, "y": 5 },
                { "id": "C", "x": 2, "y": 4 }
            ] },
            { "op": "select", "expectedRevision": 1, "id": "A" }
        ]
    });
    merge(&mut request, extra);
    serde_json::to_vec(&request).unwrap()
}

/// Lay `extra` over a request, member by member, so a test states only what it changes.
fn merge(onto: &mut Value, extra: Value) {
    match (onto.as_object_mut(), extra) {
        (Some(onto), Value::Object(extra)) => {
            for (key, value) in extra {
                merge(onto.entry(key).or_insert(Value::Null), value)
            }
        }
        (_, extra) => *onto = extra,
    }
}

fn usual() -> Value {
    json!({ "width": 300, "height": 200 })
}

fn svg(plot: Value, extra: Value) -> String {
    String::from_utf8(render(&request(plot, extra), RenderMode::Svg).expect("renders")).unwrap()
}

fn presentation(plot: Value, extra: Value) -> Value {
    let scene: Value =
        serde_json::from_slice(&render(&request(plot, extra), RenderMode::Scene).expect("renders"))
            .unwrap();
    scene["presentation"].clone()
}

fn sparkline() -> Value {
    json!({ "axes": { "x": { "draw": false }, "y": { "draw": false } }, "legend": false, "title": { "draw": false } })
}

#[test]
fn stating_that_every_part_is_drawn_changes_nothing() {
    let all = json!({ "axes": { "x": { "draw": true }, "y": { "draw": true } }, "legend": true, "title": { "draw": true } });
    assert_eq!(svg(usual(), json!({})), svg(usual(), all.clone()));
    // A brush is the host's to draw, so asking for one changes nothing here.
    let each = json!({ "axes": { "x": { "brush": true }, "y": { "brush": { "step": 1, "extent": [0, 2] } } } });
    assert_eq!(svg(usual(), json!({})), svg(usual(), each));
    let shown = presentation(usual(), all);
    assert!(shown.get("chrome").is_none() && shown.get("sizes").is_none());
}

#[test]
fn a_scatterplot_with_nothing_around_it_is_all_plot() {
    let plot = json!({ "width": 120, "height": 24 });
    let shown = presentation(plot.clone(), sparkline());
    assert_eq!(
        shown["sizes"],
        json!({ "pointRadius": 1.5, "selectionWidth": 2.0, "crowded": [] })
    );
    assert_eq!(
        shown["chrome"],
        json!({ "x": false, "y": false, "legend": false, "title": false })
    );
    assert_eq!(shown["legend"]["radius"], 1.5);
    // Each side keeps an edge point's radius and half its selection ring, and no more.
    assert_eq!(shown["viewport"], json!({ "width": 125.0, "height": 29.0 }));
    assert_eq!(shown["plotRect"]["x"], 2.5);
    assert_eq!(shown["axes"]["x"]["ticks"], json!([]));
    assert_eq!(shown["axes"]["y"]["ticks"], json!([]));
    let out = svg(plot, sparkline());
    // The title still names the chart; nothing is written beside it.
    assert!(
        out.contains("<title>Orders</title>") && !out.contains("<text"),
        "{out}"
    );
    assert!(!out.contains(r#"data-layer="legend""#) && !out.contains(r#"d="M0 0V"#));
    assert!(
        out.contains(r#"r="1.5""#) && out.ends_with("</g></svg>"),
        "{out}"
    );
}

#[test]
fn each_part_is_left_out_on_its_own() {
    let out = svg(usual(), json!({ "axes": { "y": { "draw": false } } }));
    assert!(
        out.contains(r#"d="M0 200.0H300.0""#),
        "the x axis line alone: {out}"
    );
    assert!(out.contains(">Week<") && !out.contains(">Units<") && out.contains(">2026<"));
    let out = svg(
        usual(),
        json!({ "legend": false, "title": { "draw": false } }),
    );
    assert!(!out.contains(r#"data-layer="legend""#) && !out.contains(r#"600">Orders<"#));
    assert!(out.contains(">Week<") && out.contains(">Units<"));
}

#[test]
fn a_stated_radius_is_drawn_as_stated_and_a_small_plot_fits_the_rest() {
    let tiny = json!({ "width": 3, "height": 3 });
    let shown = presentation(tiny.clone(), sparkline());
    assert_eq!(
        shown["sizes"],
        json!({ "pointRadius": 0.75, "selectionWidth": 0.75, "crowded": ["point", "selection"] })
    );
    let stated = presentation(
        tiny,
        json!({ "axes": { "x": { "draw": false }, "y": { "draw": false } }, "points": { "radius": 2 } }),
    );
    assert_eq!(stated["legend"]["radius"], 2.0);
    assert_eq!(stated["sizes"]["pointRadius"], 2.0);
    assert_eq!(stated["sizes"]["crowded"], json!(["selection"]));
}

#[test]
fn a_part_named_wrong_is_refused() {
    for extra in [
        json!({ "axes": { "z": false } }),
        json!({ "axes": "none" }),
        json!({ "axes": { "x": { "draw": 0 } } }),
        json!({ "axes": { "x": { "ticks": 4 } } }),
        json!({ "axes": { "x": { "extent": [0, 4] } } }),
        json!({ "axes": { "x": { "brush": "on" } } }),
        json!({ "axes": { "x": { "brush": { "step": 0 } } } }),
        json!({ "axes": { "y": { "brush": { "extent": [2, 1] } } } }),
        json!({ "axes": { "y2": { "label": "Rate" } } }),
        json!({ "legend": "no" }),
        json!({ "legend": { "interaction": "filter" } }),
        json!({ "title": { "draw": 0 } }),
        json!({ "title": { "words": "Orders" } }),
        json!({ "title": null }),
        json!({ "seriesLabel": null }),
        json!({ "axes": null }),
    ] {
        assert!(
            render(&request(usual(), extra.clone()), RenderMode::Scene).is_err(),
            "{extra} is refused"
        );
    }
}
