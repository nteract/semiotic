//! What a line or a bar chart draws around its plot, and the sizes its marks
//! are drawn at when the plot is small.
use semiotic4_static::{render, Mode};
use serde_json::{json, Value};

fn request(chart: &str, plot: Value, extra: Value) -> Vec<u8> {
    let rows = if chart == "bar" {
        json!([
            { "id": "a", "category": "North", "value": 40 },
            { "id": "b", "category": "South", "value": 10 },
            { "id": "c", "category": "East", "value": 25 }
        ])
    } else {
        json!([
            { "id": "p0", "x": 0, "y": 1 },
            { "id": "p1", "x": 1, "y": 4 },
            { "id": "p2", "x": 2, "y": 2 },
            { "id": "p3", "x": 3, "y": 5 }
        ])
    };
    let mut request = json!({
        "version": 4,
        "chart": chart,
        "plot": plot,
        "title": { "text": "Orders" },
        "axes": { "x": { "label": "Week" }, "y": { "label": "Units" } },
        "seriesLabel": "2026",
        "rows": rows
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
    json!({ "width": 300, "height": 150 })
}

fn svg(chart: &str, plot: Value, extra: Value) -> String {
    String::from_utf8(render(&request(chart, plot, extra), Mode::Svg).expect("renders")).unwrap()
}

fn scene(chart: &str, plot: Value, extra: Value) -> Value {
    serde_json::from_slice(&render(&request(chart, plot, extra), Mode::Scene).expect("renders"))
        .unwrap()
}

fn sparkline() -> Value {
    json!({ "axes": { "x": { "draw": false }, "y": { "draw": false } }, "legend": false, "title": { "draw": false } })
}

#[test]
fn stating_that_every_part_is_drawn_changes_nothing() {
    for chart in ["line", "bar"] {
        let all = json!({ "axes": { "x": { "draw": true }, "y": { "draw": true } }, "legend": true, "title": { "draw": true } });
        assert_eq!(
            svg(chart, usual(), json!({})),
            svg(chart, usual(), all.clone())
        );
        // A brush is the host's to draw, so asking for one changes nothing here.
        let each = json!({ "axes": { "x": { "brush": true }, "y": { "brush": { "step": 1, "extent": [0, 2] } } } });
        assert_eq!(svg(chart, usual(), json!({})), svg(chart, usual(), each));
        assert!(scene(chart, usual(), all).get("sizes").is_none());
    }
}

#[test]
fn a_chart_with_nothing_around_it_is_all_plot() {
    let plot = json!({ "width": 120, "height": 24 });
    // A line keeps room for an edge point's radius on each side, and no more.
    let line = scene("line", plot.clone(), sparkline());
    assert_eq!(
        line["sizes"],
        json!({ "pointRadius": 1.5, "lineWidth": 1.2, "crowded": [] })
    );
    assert_eq!(line["viewport"], json!({ "width": 123.0, "height": 27.0 }));
    assert_eq!(line["plotRect"]["x"], 1.5);
    assert_eq!(line["plotRect"]["y"], 1.5);
    assert_eq!(line["ticks"], json!({ "x": [], "y": [] }));
    // A bar touches the plot's edge and needs nothing past it.
    let bar = scene("bar", plot.clone(), sparkline());
    assert_eq!(bar["viewport"], json!({ "width": 120.0, "height": 24.0 }));
    for chart in ["line", "bar"] {
        let out = svg(chart, plot.clone(), sparkline());
        assert!(!out.contains(r#"data-layer="legend""#), "{chart}: {out}");
        // The title still names the chart; nothing is written beside it.
        assert!(
            out.contains("<title>Orders</title>") && !out.contains("<text"),
            "{chart}: {out}"
        );
        assert!(!out.contains(r#"d="M0 0V"#), "{chart} draws no axis line");
        assert!(out.ends_with("</g></svg>"), "{chart} closes the chart");
    }
    let out = svg("line", plot, sparkline());
    assert!(out.contains(r#"stroke-width="1.2""#) && out.contains(r#"r="1.5""#));
}

#[test]
fn each_part_is_left_out_on_its_own() {
    let out = svg(
        "line",
        usual(),
        json!({ "axes": { "x": { "draw": false } } }),
    );
    assert!(
        out.contains(r#"d="M0 0V150.0""#),
        "the y axis line alone: {out}"
    );
    assert!(out.contains(">Units<") && !out.contains(">Week<"));
    assert!(out.contains(r#"data-layer="legend""#) && out.contains(">Orders<"));
    let out = svg("line", usual(), json!({ "legend": false }));
    assert!(!out.contains(r#"data-layer="legend""#) && out.contains(">Week<"));
    let out = svg("bar", usual(), json!({ "title": { "draw": false } }));
    // The title still names the chart, and is not written above it.
    assert!(out.contains("<title>Orders</title>") && !out.contains(r#"600">Orders<"#));
    assert!(out.contains(">Units<"));
    // The y label stays above the plot when the title it sat under is gone.
    let titled = scene("bar", usual(), json!({}));
    let untitled = scene("bar", usual(), json!({ "title": { "draw": false } }));
    assert!(untitled["plotRect"]["y"].as_f64() < titled["plotRect"]["y"].as_f64());
    assert!(untitled["plotRect"]["y"].as_f64().unwrap() > 0.0);
}

#[test]
fn a_plot_too_small_for_the_floors_is_drawn_with_a_quarter_of_its_side() {
    let tiny = scene("line", json!({ "width": 3, "height": 3 }), sparkline());
    assert_eq!(
        tiny["sizes"],
        json!({ "pointRadius": 0.75, "lineWidth": 0.75, "crowded": ["point", "stroke"] })
    );
    assert_eq!(tiny["viewport"], json!({ "width": 4.5, "height": 4.5 }));
    // Furniture left on keeps its room; only the marks are fitted.
    let small = scene("line", json!({ "width": 40, "height": 20 }), json!({}));
    assert_eq!(small["sizes"]["pointRadius"], 1.5);
    assert!(small["plotRect"]["x"].as_f64().unwrap() > 12.0);
}

#[test]
fn a_part_named_wrong_is_refused() {
    for extra in [
        json!({ "axes": { "z": false } }),
        json!({ "axes": "none" }),
        json!({ "axes": { "x": { "draw": 0 } } }),
        json!({ "axes": { "x": { "ticks": 4 } } }),
        json!({ "axes": { "x": { "brush": "on" } } }),
        json!({ "axes": { "x": { "brush": { "step": 0 } } } }),
        json!({ "axes": { "y": { "brush": { "extent": [2, 1] } } } }),
        json!({ "axes": { "y2": { "label": "Rate" } } }),
        json!({ "legend": "no" }),
        json!({ "legend": { "interaction": "filter" } }),
        json!({ "title": { "draw": 0 } }),
        json!({ "title": { "words": "Orders" } }),
        json!({ "title": null }),
        json!({ "axes": null }),
    ] {
        assert!(
            render(&request("line", usual(), extra.clone()), Mode::Scene).is_err(),
            "{extra} is refused"
        );
    }
}

#[test]
fn a_theme_that_draws_heavier_points_keeps_them_where_the_built_in_look_would() {
    // A 32-pixel point in a plot 160 tall: the built-in 3 is drawn in full there, so this is too.
    let heavy = json!({ "theme": { "version": 1, "marks": { "line": { "pointRadius": 32, "width": 4 } } } });
    let plot = json!({ "width": 320, "height": 160 });
    assert_eq!(
        svg("line", plot.clone(), heavy.clone()),
        svg("line", plot, json!({ "theme": heavy["theme"] }))
    );
    let usual = scene(
        "line",
        json!({ "width": 320, "height": 160 }),
        heavy.clone(),
    );
    assert!(
        usual.get("sizes").is_none_or(Value::is_null),
        "{}",
        usual["sizes"]
    );
    // In a sparkline it shrinks in the built-in look's proportion, and a quarter of the short side still bounds it.
    let mut small = heavy.as_object().unwrap().clone();
    small.extend(sparkline().as_object().unwrap().clone());
    let sizes = &scene(
        "line",
        json!({ "width": 120, "height": 24 }),
        Value::Object(small),
    )["sizes"];
    assert_eq!(sizes["pointRadius"], 6.0);
    assert_eq!(sizes["lineWidth"], 24.0 * 4.0 / 40.0);
    assert_eq!(sizes["crowded"], json!([]));
}
