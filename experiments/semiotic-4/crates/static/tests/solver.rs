#![cfg(not(target_arch = "wasm32"))]

use semiotic4_static::{
    render_chart, semantic_page,
    service::{render, Output},
};
use serde_json::{json, Value};

fn input(chart: &str, data: Value) -> Value {
    json!({"version":1,"chart":chart,"plot":{"width":360,"height":180},"data":data})
}

#[test]
fn the_notebook_example_keeps_every_reading_and_its_absolute_links() {
    let mut request = input(
        "stacked-area",
        json!({"series":["Store","Online"],
        "rows":[{"id":"Monday","values":[12,8]},{"id":"Tuesday","values":[9,16]}]}),
    );
    request["title"] = "Orders by channel".into();
    let bytes = request.to_string().into_bytes();
    let chart = render_chart(&bytes).unwrap();
    assert_eq!(chart.evidence.aria_label, "Orders by channel");
    assert_eq!(chart.evidence.mark_count, 4);
    let plot = &chart.evidence.attributes["plot"];
    let left = plot["x"].as_f64().unwrap();
    let top = plot["y"].as_f64().unwrap();
    assert!(left > 0. && top > 0.);
    assert!(chart.svg.contains(&format!(r#"viewBox="-{left} -{top} "#)));
    assert!(chart
        .svg
        .contains(r#"<svg x="0" y="0" width="360" height="180""#));
    assert_eq!(chart.svg.matches("data-role=\"area\"").count(), 2);
    assert_eq!(chart.svg.matches("data-source-id=").count(), 4);
    assert_eq!(render(&bytes, Output::Svg).unwrap(), chart.svg.as_bytes());
    let page = semantic_page(&bytes, 3, 1).unwrap();
    assert_eq!(page.table.total_rows, 4);
    let last = &page.table.rows[0];
    assert_eq!(last.cells, [json!("Online · Tuesday"), json!(16)]);
    assert_eq!(last.attributes["navigation"]["previous"], 2);
    assert_eq!(last.id, chart.semantic_scene.table.rows[3].id);
    assert_eq!(
        render(
            &bytes,
            Output::Semantics {
                offset: 0,
                limit: 513
            }
        ),
        Err("invalidPageSize")
    );
}

#[test]
fn mixed_x_labels_use_the_same_coordinates_as_the_solver() {
    for chart in [
        "bump",
        "area",
        "stacked-area",
        "difference",
        "multi-axis-line",
    ] {
        let request = input(
            chart,
            json!({"series":["A","B"],"rows":[
                {"id":"start","x":0,"values":[3,8]},
                {"id":"middle","values":[2,4]},
                {"id":"end","x":4,"values":[8,5]}]}),
        );
        let svg = render_chart(request.to_string().as_bytes()).unwrap().svg;
        for (label, x) in [("start", 0), ("middle", 90), ("end", 360)] {
            let (before, _) = svg.split_once(&format!(">{label}</text>")).unwrap();
            let (_, tick) = before.rsplit_once("<text ").unwrap();
            assert!(
                tick.contains(&format!(r#" x="{x}""#)),
                "{chart} {label} {tick}"
            );
        }
    }
}

#[test]
fn signed_stacks_keep_authored_samples_without_synthetic_crossings() {
    let request = input(
        "stacked-area",
        json!({"series":["A","B"],"rows":[
        {"id":"before","values":[-1,3]},{"id":"after","values":[2,-2]}]}),
    );
    let chart = render_chart(request.to_string().as_bytes()).unwrap();
    let table = chart.semantic_scene.table;
    assert_eq!(table.total_rows, 4);
    let mut readings: Vec<_> = table
        .rows
        .iter()
        .map(|row| row.cells[1].as_i64().unwrap())
        .collect();
    readings.sort();
    assert_eq!(readings, [-2, -1, 2, 3]);
    assert_eq!(chart.svg.matches("data-role=\"area\"").count(), 4);
}

#[test]
fn a_flat_candle_has_a_visible_body_and_one_reading() {
    let request = input(
        "candlestick",
        json!({"rows":[{"id":"flat","open":4,"close":4,"high":8,"low":1,"x":1}]}),
    );
    let chart = render_chart(request.to_string().as_bytes()).unwrap();
    assert_eq!(chart.evidence.mark_count, 1);
    assert!(chart.svg.contains("data-role=\"wick\""));
    let row = &chart.semantic_scene.table.rows[0];
    assert_eq!(row.id, "flat");
    assert_eq!(row.attributes["shape"]["height"].as_f64(), Some(2.));
    assert_eq!(row.cells, [json!(4), json!(4)]);
}

#[test]
fn a_full_ring_uses_two_arcs_per_rim_and_a_zero_share_keeps_its_reading() {
    let request = input(
        "donut",
        json!({"rows":[{"id":"empty","value":0},{"id":"all","value":8}]}),
    );
    let chart = render_chart(request.to_string().as_bytes()).unwrap();
    assert_eq!(chart.evidence.mark_count, 1);
    let rows = chart.semantic_scene.table.rows;
    assert_eq!(rows.len(), 2);
    assert!(rows[0].attributes["shape"].is_null());
    assert_eq!(chart.svg.matches("data-role=\"slice\"").count(), 1);
    assert_eq!(chart.svg.matches(" 0 0 1 ").count(), 2);
    assert_eq!(chart.svg.matches(" 0 0 0 ").count(), 2);
}

#[test]
fn word_boxes_bound_their_glyphs_and_user_strings_cannot_inject_xml() {
    let text = "A & <script>\u{1}";
    let mut request = input(
        "word-cloud",
        json!([{"id":"a\"&","text":text,"weight":2,"width":90,"height":15,"fontSize":15}]),
    );
    request["title"] = "\"/><image href='bad'/>".into();
    let chart = render_chart(request.to_string().as_bytes()).unwrap();
    assert!(!chart.svg.contains("<image") && !chart.svg.contains("<script>"));
    assert!(chart.svg.contains("A &amp; &lt;script&gt;�"));
    assert!(chart.svg.contains("textLength=\"90\""));
    assert_eq!(chart.semantic_scene.table.rows[0].cells[0], text);
    assert_eq!(chart.svg.matches("overflow=\"hidden\"").count(), 2);
}

#[test]
fn static_sources_reject_geometry_injection_wrong_versions_and_bad_data() {
    let valid = input("bubble", json!({"rows":[{"id":"x","x":1,"y":1,"size":4}]}));
    for (key, value) in [
        ("version", json!(3)),
        ("marks", json!([])),
        ("title", json!(null)),
        ("chart", json!("missing")),
        ("plot", json!({"width":8192,"height":8192})),
        ("theme", json!({})),
        ("data", json!({"rows":[{"id":"x","x":null}]})),
    ] {
        let mut request = valid.clone();
        request[key] = value;
        assert!(
            render_chart(request.to_string().as_bytes()).is_err(),
            "{key}"
        );
    }
    let unmeasured = input(
        "word-cloud",
        json!([{"id":"x","text":"hello","weight":1,"fontSize":12}]),
    );
    assert!(render_chart(unmeasured.to_string().as_bytes()).is_err());
    assert!(render_chart(valid.to_string().as_bytes()).is_ok());
}
