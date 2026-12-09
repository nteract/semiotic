//! What a scatterplot draws around its plot, and the sizes its points are
//! drawn at when the plot is small.
use semiotic4_scatter::{render, RenderMode};
use serde_json::{json, Value};

fn request(plot: Value, extra: Value) -> Vec<u8> {
    let mut request = json!({
        "version": 2,
        "capacity": 8,
        "idType": "string",
        "plot": plot,
        "labels": { "title": "Orders", "xLabel": "Week", "yLabel": "Units", "seriesLabel": "2026" },
        "commands": [
            { "op": "appendBatch", "expectedRevision": 0, "rows": [
                { "id": "A", "x": 1, "y": 2 },
                { "id": "B", "x": 3, "y": 5 },
                { "id": "C", "x": 2, "y": 4 }
            ] },
            { "op": "select", "expectedRevision": 1, "id": "A" }
        ]
    });
    request
        .as_object_mut()
        .unwrap()
        .extend(extra.as_object().unwrap().clone());
    serde_json::to_vec(&request).unwrap()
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
    json!({ "axes": false, "legend": false, "drawTitle": false })
}

#[test]
fn stating_that_every_part_is_drawn_changes_nothing() {
    let all = json!({ "axes": true, "legend": true, "drawTitle": true });
    assert_eq!(svg(usual(), json!({})), svg(usual(), all.clone()));
    let each = json!({ "axes": { "x": true, "y": true } });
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
    let out = svg(usual(), json!({ "axes": { "y": false } }));
    assert!(
        out.contains(r#"d="M0 200.0H300.0""#),
        "the x axis line alone: {out}"
    );
    assert!(out.contains(">Week<") && !out.contains(">Units<") && out.contains(">2026<"));
    let out = svg(usual(), json!({ "legend": false, "drawTitle": false }));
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
    let stated = presentation(tiny, json!({ "axes": false, "points": { "radius": 2 } }));
    assert_eq!(stated["legend"]["radius"], 2.0);
    assert_eq!(stated["sizes"]["pointRadius"], 2.0);
    assert_eq!(stated["sizes"]["crowded"], json!(["selection"]));
}

#[test]
fn a_part_named_wrong_is_refused() {
    for extra in [
        json!({ "axes": { "z": false } }),
        json!({ "axes": "none" }),
        json!({ "legend": "no" }),
        json!({ "drawTitle": 0 }),
        json!({ "axes": null }),
    ] {
        assert!(
            render(&request(usual(), extra.clone()), RenderMode::Scene).is_err(),
            "{extra} is refused"
        );
    }
}
