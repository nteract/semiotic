#![cfg(not(target_arch = "wasm32"))]

use semiotic4_static::{
    render_chart, semantic_page,
    service::{render, Output},
};
use serde_json::{json, Value};

fn input(chart: &str, data: Value) -> Value {
    json!({"version":1,"chart":chart,"plot":{"width":360,"height":180},"data":data})
}

fn mark_tag<'a>(svg: &'a str, role: &str) -> &'a str {
    svg.split_once(&format!(r#"<g data-role="{role}""#))
        .unwrap()
        .1
        .split_once('>')
        .unwrap()
        .0
}

#[test]
fn gauge_rounds_only_visible_arcs_and_keeps_notes_out_of_measurements() {
    let mut request = input(
        "gauge",
        json!({
            "rows":[{"id":"temp","value":0.02}], "domain":[0,5], "cornerRadius":80,
            "centerLabel":"A & B", "sweep":240, "needleColor":"#245f73",
            "annotations":[{"value":4,"label":"Limit <5", "type":"needle"},{"value":0,"label":"Low"}]
        }),
    );
    let frame = snapshot(&request);
    assert_eq!(
        frame["semanticScene"]["table"]["rows"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    let svg = frame["svg"].as_str().unwrap();
    assert!(svg.contains("Limit &lt;5") && svg.contains("A &amp; B"));
    assert_eq!(svg.matches(r#"data-role="gauge-annotation""#).count(), 2);
    assert!(svg.contains(r#"stroke-dasharray="4 3""#) && svg.contains("#245f73"));
    assert!(!svg.contains("NaN") && !svg.contains("Infinity"));
    assert!(svg.contains(r##"clip-path="url(#gauge-"##));
    let arcs = |svg: &str, role: &str| {
        svg.split_once(&format!(r#"<g data-role="{role}""#))
            .unwrap()
            .1
            .split_once("<path d=")
            .unwrap()
            .1
            .split_once("/>")
            .unwrap()
            .0
            .matches('A')
            .count()
    };
    for role in ["track", "reading"] {
        assert_eq!(arcs(svg, role), 8);
    }
    request["data"]["annotations"] = json!([]);
    request["data"]["showNeedle"] = json!(false);
    request["data"]["rows"][0]["value"] = json!(0);
    let empty = snapshot(&request);
    let svg = empty["svg"].as_str().unwrap();
    assert!(!svg.contains(r#"data-role="reading""#) && !svg.contains(r#"data-role="dial""#));
    assert!(svg.contains(r#"data-role="track""#) && svg.contains(">0</text>"));
    request["data"]["sweep"] = json!(360);
    request["data"]["rows"][0]["value"] = json!(5);
    let full = snapshot(&request);
    for role in ["track", "reading"] {
        assert_eq!(arcs(full["svg"].as_str().unwrap(), role), 4);
    }
}

#[test]
fn box_median_stands_out_and_outliers_keep_their_source_ids() {
    let data = json!({"inset":8,"groups":[{"id":"South","samples":[
        {"id":"Wholesale","value":80},{"id":"Retail","value":20},
        {"id":"Refund","value":-7},{"id":"Online","value":26},{"id":"Store","value":28}
    ]}]});
    let request = input("box", data);
    let chart = render_chart(request.to_string().as_bytes()).unwrap();
    let group = |role| mark_tag(&chart.svg, role);
    assert!(group("quartiles").contains(r#"fill-opacity="0.2""#));
    assert!(group("quartiles").contains(" stroke="));
    assert!(group("median").contains(" stroke="));
    assert!(!group("median").contains("opacity"));
    let rows = &chart.semantic_scene.table.rows;
    for (id, amount) in [
        (json!(["median", ["South"]]), 26),
        (json!(["outlier", ["South", "Refund"]]), -7),
        (json!(["outlier", ["South", "Wholesale"]]), 80),
    ] {
        let key = id.to_string();
        let row = rows.iter().find(|row| row.id == key).unwrap();
        assert_eq!(row.cells[1].as_f64(), Some(f64::from(amount)));
    }
}

#[test]
fn automatic_outlines_follow_the_resolved_fill_unless_a_stroke_is_set() {
    for (chart, role, data) in [
        (
            "box",
            "quartiles",
            json!({"groups":[{"id":"A","samples":[
                {"id":"a","value":1},{"id":"b","value":2},{"id":"c","value":3}
            ]}]}),
        ),
        (
            "grouped-bar",
            "bar",
            json!({"series":["s"],"rows":[{"id":"A","values":[0]}]}),
        ),
        ("tile-map", "tile", json!({"zoom":1,"center":[0,0]})),
    ] {
        let mut request = input(chart, data);
        request["theme"] = json!({"version":1,"dataStates":{"pending":{"fill":{"fill":"none"}}}});
        for (style, fill, stroke) in [
            (json!({"fill":"#ac0055"}), "#ac0055", "#ac0055"),
            (
                json!({"fill":"#ac0055","stroke":"#fbbe11"}),
                "#ac0055",
                "#fbbe11",
            ),
            (json!({"fill":"#ac0055","stroke":"none"}), "#ac0055", "none"),
            (json!({"dataState":"pending"}), "none", "none"),
        ] {
            request["styleRules"] = json!([{"when":true,"style":style}]);
            let svg = render_chart(request.to_string().as_bytes()).unwrap().svg;
            let tag = mark_tag(&svg, role);
            assert!(tag.contains(&format!(r#" fill="{fill}""#)), "{role}{tag}");
            assert!(
                tag.contains(&format!(r#" stroke="{stroke}""#)),
                "{role}{tag}"
            );
        }
    }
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
        ("title", json!({"text":" "})),
        ("title", json!({"text":"Sales","show":false})),
        ("chart", json!("missing")),
        ("plot", json!({"width":8192,"height":8192})),
        ("theme", json!("missing-preset")),
        (
            "styleRules",
            json!([{"when":{"field":"unknown","eq":1},"style":{"fill":"red"}}]),
        ),
        ("axes", json!({"x":{"ticks":0}})),
        ("axes", json!({"x":{"label":4}})),
        ("axes", json!({"x":{"draw":"no"}})),
        ("axes", json!({"x":{"extent":[0,1]}})),
        ("axes", json!({"y3":{"label":"Rate"}})),
        ("labels", json!({})),
        ("legend", json!("false")),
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

fn snapshot(request: &Value) -> Value {
    let bytes = request.to_string().into_bytes();
    let result: Value = serde_json::from_slice(&render(&bytes, Output::Evidence).unwrap()).unwrap();
    assert_eq!(result["semanticScene"]["evidence"], result["evidence"]);
    assert_eq!(
        render(&bytes, Output::Svg).unwrap(),
        result["svg"].as_str().unwrap().as_bytes()
    );
    let page: Value = serde_json::from_slice(
        &render(
            &bytes,
            Output::Semantics {
                offset: 0,
                limit: 100,
            },
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(page, result["semanticScene"]);
    result
}

#[test]
fn weighted_pairs_survive_reordering_and_keep_one_row_for_both_matrix_cells() {
    let mut request = json!({"version":1,"chart":"weighted-matrix","sets":["A","B","C"],
        "data":[{"id":1,"sets":["C","B","A"],"weight":5},{"id":"1","sets":["A","C"],"weight":2}],
        "theme":"dark","styleRules":[{"when":{"field":"value","eq":7},"style":{"fill":"#e83571"}}]});
    let matrix = snapshot(&request);
    assert_eq!(matrix["evidence"]["basis"], "aggregate");
    assert_eq!(matrix["evidence"]["markCount"], 3);
    assert_eq!(
        matrix["svg"]
            .as_str()
            .unwrap()
            .matches("data-source-id=")
            .count(),
        3
    );
    request["chart"] = "weighted-network".into();
    request["data"].as_array_mut().unwrap().reverse();
    let network = snapshot(&request);
    for chart in [&matrix, &network] {
        let rows = &chart["semanticScene"]["table"]["rows"];
        assert_eq!(rows[1]["id"], r#"["pair","A","C"]"#);
        assert_eq!(rows[1]["cells"], json!(["A + C · weight 7 · 2 records", 7]));
        assert_eq!(rows[0]["cells"][1], 5);
        assert_eq!(rows[2]["cells"][1], 5);
        assert!(chart["svg"].as_str().unwrap().contains("#e83571"));
    }
    request["chart"] = "intersections".into();
    let exact = snapshot(&request);
    assert_eq!(exact["evidence"]["markCount"], 2);
    assert_eq!(
        exact["semanticScene"]["table"]["rows"][0]["cells"],
        json!(["Only A + B + C · 1 record", 1])
    );
    assert!(!exact["svg"].as_str().unwrap().contains("#e83571"));
}

#[test]
fn validated_history_precedes_eviction_and_profiles_keep_js_number_keys() {
    let mut req = json!({"version":1,"chart":"parallel-coordinates","capacity":2,
        "dimensions":[{"name":"Left","domain":[0,1]},{"name":"Right","domain":[0,1]}],
        "data":[{"id":"first","values":[0,1]},{"id":"a","values":[0.5,0.0]},{"id":"b","values":[0.5,0]}]});
    let result = snapshot(&req);
    let rows = &result["semanticScene"]["table"]["rows"];
    assert_eq!(rows.as_array().unwrap().len(), 1);
    assert_eq!(rows[0]["id"], r#"["parallel-coordinates",0.5,0]"#);
    assert_eq!(
        rows[0]["cells"],
        json!(["Left 0.5 → Right 0 · 2 records", 2])
    );
    for invalid in [
        json!({"id":"b","values":[0,1]}),
        json!({"id":"old","values":[-1,1]}),
        json!(["old", [], [0, 1], [], 1]),
    ] {
        req["data"][0] = invalid;
        assert!(render_chart(req.to_string().as_bytes()).is_err());
    }
    let mut routes = json!({"version":1,"chart":"trajectories",
        "stages":[{"name":"First","categories":["A"]},{"name":"Last","categories":["B"]}],
        "data":[{"id":1,"path":["A","B"],"weight":6}]});
    assert_eq!(
        snapshot(&routes)["semanticScene"]["table"]["rows"][0]["cells"][1],
        1
    );
    routes["data"][0]["path"] = json!(["A", "A"]);
    assert!(render_chart(routes.to_string().as_bytes()).is_err());
}

#[test]
fn path_highlights_multiply_both_opacities_and_keep_the_readings_when_hidden() {
    for chart in ["area", "stacked-area", "bump", "multi-axis-line"] {
        let mut request = input(
            chart,
            json!({"series":["A","B"],"rows":[
            {"id":"first","values":[1,3]},{"id":"last","values":[4,2]}]}),
        );
        let base = snapshot(&request);
        request["styleRules"] = json!([
            {"when":true,"style":{"fill":"#e83571","opacity":0.5,"fillOpacity":0.5}}
        ]);
        let visible = snapshot(&request);
        let svg = visible["svg"].as_str().unwrap();
        assert_eq!(
            svg.matches("fill=\"#e83571\" fill-opacity=\"0.25\"")
                .count(),
            4,
            "{chart}"
        );
        for key in ["opacity", "fillOpacity"] {
            let mut hidden = request.clone();
            hidden["styleRules"][0]["style"][key] = 0.into();
            assert_eq!(snapshot(&hidden), base, "{chart} {key}");
        }
    }
}

#[test]
fn portable_whole_numbers_accept_decimal_and_exponent_spellings() {
    let bytes = br#"{"version":1.0,"chart":"weighted-network","sets":["A","B"],"capacity":1e0,
        "data":[{"id":"old","sets":["A","B"],"weight":1e0},{"id":2.0,"sets":["A","B"],"weight":4.0}]}"#;
    let chart = render_chart(bytes).unwrap();
    assert_eq!(chart.semantic_scene.table.rows[0].cells[1], json!(4));
    let mut req: Value = serde_json::from_slice(bytes).unwrap();
    for invalid in [
        json!(0),
        json!(-1),
        json!(1.5),
        json!(9_007_199_254_740_992u64),
        json!("4"),
        Value::Null,
    ] {
        for pointer in ["/capacity", "/data/0/weight", "/data/1/weight"] {
            let mut bad = req.clone();
            *bad.pointer_mut(pointer).unwrap() = invalid.clone();
            assert!(
                render_chart(bad.to_string().as_bytes()).is_err(),
                "{pointer} {invalid}"
            );
        }
    }
    req["capacity"] = json!(1.0);
    req["data"][1]["weight"] = json!(9_007_199_254_740_991u64);
    assert!(render_chart(req.to_string().as_bytes()).is_ok());
    let mut map = input("tile-map", json!({"center":[0,0],"zoom":1}));
    let tiles = snapshot(&map);
    map["data"]["zoom"] = json!(1.0);
    assert_eq!(snapshot(&map), tiles);
    let mut area = input(
        "area",
        json!({"series":["A"],"rows":[{"id":"a","values":[1]},{"id":"b","values":[3]}]}),
    );
    area["axes"] = json!({"y":{"ticks":4}});
    let expected = snapshot(&area);
    area["axes"]["y"]["ticks"] = json!(4.0);
    assert_eq!(snapshot(&area), expected);
    area["axes"]["y"]["ticks"] = json!(4.1);
    assert!(render_chart(area.to_string().as_bytes()).is_err());
}

#[test]
fn duplicate_sets_and_unsafe_aggregate_weights_are_refused() {
    let mut req = json!({"version":1,"chart":"weighted-network","sets":["A","B"],
        "data":[{"id":1,"sets":["A","B"],"weight":9_007_199_254_740_991u64},{"id":2,"sets":["A","B"]}]});
    assert!(render_chart(req.to_string().as_bytes()).is_err());
    req["capacity"] = 1.into();
    assert_eq!(
        snapshot(&req)["semanticScene"]["table"]["rows"][0]["cells"][1],
        1
    );
    for sets in [json!(["A", "A"]), json!(["A", "X"]), Value::Null] {
        req["data"][1]["sets"] = sets;
        assert!(render_chart(req.to_string().as_bytes()).is_err());
    }
}

#[test]
fn geojson_zero_and_missing_are_distinct_and_an_offscreen_record_stays_in_the_table() {
    let mut request = input(
        "geo-frame",
        json!({
          "areas":{"type":"FeatureCollection","features":[
            {"type":"Feature","id":7,"properties":{"value":0,"name":"A & B"},"geometry":{"type":"Polygon",
            "coordinates":[[[165,-5],[175,-5],[175,5],[165,5],[165,-5]]]}},
            {"type":"Feature","id":"gap","geometry":{"type":"MultiPolygon",
            "coordinates":[[[[177,6],[-177,6],[-177,10],[177,10],[177,6]]]]}}
          ]},
          "lines":[{"id":"trip","source":"a","target":"b","label":"Ferry","value":17}],
          "points":[{"id":"a","lon":170,"lat":0,"label":"West"},{"id":"b","position":[-170,0],"label":"East","value":8}]
        }),
    );
    request["view"] = json!({"center":[180,0],"zoom":2});
    request["tiles"] = true.into();
    let result = snapshot(&request);
    let rows = &result["semanticScene"]["table"]["rows"];
    assert_eq!(rows.as_array().unwrap().len(), 5);
    assert_eq!(rows[0]["id"], "7");
    assert_eq!(rows[0]["cells"], json!(["A & B", "areas · 0"]));
    assert_eq!(rows[1]["cells"], json!(["gap", null]));
    assert_eq!(rows[1]["missing"], json!(["value"]));
    assert_eq!(
        rows[2]["cells"],
        json!(["Ferry · West → East", "lines · 17"])
    );
    let svg = result["svg"].as_str().unwrap();
    assert_eq!(svg.matches("data-role=\"route\"").count(), 2);
    assert_eq!(svg.matches("data-source-id=\"trip\"").count(), 1);
    request["view"] = json!({"center":[0,0],"zoom":7});
    let away = snapshot(&request);
    assert_eq!(away["evidence"]["drawnRowCount"], 0);
    assert_eq!(away["semanticScene"]["table"]["totalRows"], 5);
    request["projection"] = "equirectangular".into();
    assert!(render_chart(request.to_string().as_bytes()).is_err());
}

#[test]
fn curved_map_keeps_the_equator_sample_on_a_meridian() {
    let mut request = input(
        "geo-frame",
        json!({"areas": [{"id": "west",
            "rings": [[[-150,-40],[-100,-40],[-100,45],[-150,45],[-150,-40]]]
        }]}),
    );
    request["plot"] = json!({"width":640, "height":360});
    request["view"] = json!({"center":[0,0], "zoom":1});
    // At the equator the western edge reaches its leftmost pixel. Its
    // 85 degrees split into exactly 34 segments, even after projection.
    for name in ["equalEarth", "naturalEarth"] {
        request["projection"] = name.into();
        let result = snapshot(&request);
        let x = result["semanticScene"]["table"]["rows"][0]["shape"]["x"]
            .as_f64()
            .unwrap();
        assert!(
            (x - (320. - 512. * 150. / 360.)).abs() < 1e-9,
            "{name}: {x}"
        );
    }
}

#[test]
fn single_world_maps_place_points_where_d3_does_and_keep_hidden_records() {
    let site = |id: &str, position: [f64; 2]| json!({"id":id,"position":position});
    let mut request = input("geo-frame", json!({}));
    request["graticule"] = true.into();
    // Expected pixels come from d3-geo 3.1.1.
    for (projection, view, places) in [
        (
            json!("equalEarth"),
            json!({"center":[0,0],"zoom":1}),
            vec![([-20., 12.], [151.85296211109724, 67.09534361086678])],
        ),
        (
            json!({"type":"naturalEarth","meridian":150}),
            json!({"center":[150,0],"zoom":1}),
            vec![([160., -20.], [193.9562045975049, 122.96216219030964])],
        ),
        (
            json!("orthographic"),
            json!({"center":[-100,40],"zoom":1}),
            vec![([-120., 55.], [164.0142477241022, 67.09768891125258])],
        ),
        (
            json!("albersUsa"),
            json!({"center":[-96.6,38.7],"zoom":2}),
            vec![
                ([-120., 40.], [130.04699535061926, 79.7631701680489]),
                ([-150., 61.], [132.9257694720871, 120.21755417037053]),
                ([-157., 21.], [154.6423846226136, 121.48404787331863]),
            ],
        ),
    ] {
        request["projection"] = projection;
        request["view"] = view;
        let points: Vec<_> = places
            .iter()
            .enumerate()
            .map(|(i, (at, _))| site(&i.to_string(), *at))
            .collect();
        request["data"] = json!({ "points": points });
        let result = snapshot(&request);
        for (i, (_, expected)) in places.iter().enumerate() {
            let shape = &result["semanticScene"]["table"]["rows"][i]["shape"];
            for (key, n) in ["x", "y"].into_iter().zip(expected) {
                assert!((shape[key].as_f64().unwrap() - n).abs() < 1e-6, "{shape}");
            }
        }
        let svg = result["svg"].as_str().unwrap();
        assert!(svg.contains("data-role=\"graticule\""));
    }
    // The far side keeps its row, a polar coast is one shape, and a route
    // over the pole needs no waypoint.
    let coast: Vec<_> = (0..=36)
        .map(|i| [((i * 10 + 185) % 360) as f64 - 180., -70.])
        .collect();
    request["projection"] = "orthographic".into();
    request["view"] = json!({"center":[0,-80],"zoom":1});
    request["data"] = json!({
        "areas":[{"id":"coast","rings":[coast],"value":2}],
        "points":[site("far", [0., 80.])],
        "lines":[{"id":"over","from":[20,-60],"to":[-150,-65]}]
    });
    let result = snapshot(&request);
    let rows = &result["semanticScene"]["table"]["rows"];
    assert_eq!(result["evidence"]["drawnRowCount"], 2);
    assert!(rows[2]["shape"].is_null());
    let svg = result["svg"].as_str().unwrap();
    assert_eq!(svg.matches("data-role=\"region\"").count(), 1);
    assert_eq!(svg.matches("data-role=\"route\"").count(), 1);
    for projection in ["mercator", "equirectangular", "equalEarth", "naturalEarth"] {
        request["projection"] = projection.into();
        request["data"]["lines"] = json!([]);
        request.as_object_mut().unwrap().remove("view");
        assert_eq!(snapshot(&request)["evidence"]["drawnRowCount"], 2);
    }
    for bad in [
        json!("peirce"),
        json!({"type":"mercator","meridian":10}),
        json!({"type":"equalEarth","meridian":181}),
        json!({"type":"equalEarth","meridian":null}),
        json!({"type":"equalEarth","rotate":[0,0]}),
        Value::Null,
    ] {
        request["projection"] = bad;
        assert!(render_chart(request.to_string().as_bytes()).is_err());
    }
    request["projection"] = "orthographic".into();
    request["tiles"] = true.into();
    assert!(render_chart(request.to_string().as_bytes()).is_err());
}

/// Whether a pixel is inside any region of the picture, by the even-odd rule.
fn in_region(svg: &str, x: f64, y: f64) -> bool {
    svg.split(r#"data-role="region""#).skip(1).any(|part| {
        let d = part
            .split_once(r#"<path d=""#)
            .unwrap()
            .1
            .split_once('"')
            .unwrap()
            .0;
        let mut inside = false;
        for ring in d.split('M').skip(1) {
            let points: Vec<[f64; 2]> = ring
                .trim_end_matches('Z')
                .split('L')
                .map(|p| {
                    let mut n = p
                        .split([' ', ','])
                        .filter(|t| !t.is_empty())
                        .map(|t| t.parse().unwrap());
                    [n.next().unwrap(), n.next().unwrap()]
                })
                .collect();
            let mut a = points[points.len() - 1];
            for &b in &points {
                if (a[1] > y) != (b[1] > y) && x < a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])
                {
                    inside = !inside
                }
                a = b
            }
        }
        inside
    })
}

#[test]
fn a_globe_fills_the_right_side_of_an_outline_from_every_view() {
    let ring = |lat: f64| -> Vec<[f64; 2]> {
        (0..=12)
            .map(|i| {
                [
                    if i == 12 {
                        -180.
                    } else {
                        i as f64 * 30. - 180.
                    },
                    lat,
                ]
            })
            .collect()
    };
    let gore = json!([[[0, -90], [15, -90], [15, 90], [0, 90], [0, -90]]]);
    let north = json!([[[0, 0], [90, 0], [180, 0], [-90, 0], [0, 0]]]);
    // Each place is on the near side. `true` says the shape covers it.
    for (rings, center, places) in [
        // The point opposite the reader lies on the outline.
        (
            north.clone(),
            [0., 0.],
            vec![
                ([10., 30.], true),
                ([-40., 60.], true),
                ([10., -30.], false),
            ],
        ),
        (
            north,
            [0., 10.],
            vec![([10., 30.], true), ([10., -30.], false)],
        ),
        // It lies on a pole the outline passes through.
        (
            gore.clone(),
            [-172., 90.],
            vec![
                ([7., 40.], true),
                ([7., 80.], true),
                ([30., 40.], false),
                ([-100., 50.], false),
            ],
        ),
        (
            gore,
            [0., 90.],
            vec![
                ([7., 40.], true),
                ([30., 40.], false),
                ([-100., 50.], false),
            ],
        ),
        // An outline and a hole that both go around the world bound the band between them.
        (
            json!([ring(-23.), ring(23.)]),
            [40., 10.],
            vec![
                ([40., 0.], true),
                ([100., 10.], true),
                ([40., 40.], false),
                ([40., -40.], false),
            ],
        ),
        (
            json!([ring(23.), ring(-23.)]),
            [40., 10.],
            vec![([40., 0.], true), ([40., 40.], false), ([40., -40.], false)],
        ),
        (
            json!([ring(23.), ring(66.)]),
            [40., 50.],
            vec![([40., 45.], true), ([40., 80.], false), ([40., 10.], false)],
        ),
    ] {
        let mut request = input("geo-frame", json!({}));
        request["plot"] = json!({"width":360,"height":360});
        request["projection"] = "orthographic".into();
        request["view"] = json!({"center":center,"zoom":1.5});
        let points: Vec<_> = places
            .iter()
            .enumerate()
            .map(|(i, (at, _))| json!({"id":i.to_string(),"position":at}))
            .collect();
        request["data"] = json!({"areas":[{"id":"shape","rings":rings}],"points":points});
        let result = snapshot(&request);
        let svg = result["svg"].as_str().unwrap();
        let rows = result["semanticScene"]["table"]["rows"].as_array().unwrap();
        for (i, (at, covered)) in places.iter().enumerate() {
            let shape = &rows.iter().find(|r| r["id"] == i.to_string()).unwrap()["shape"];
            let (x, y) = (shape["x"].as_f64().unwrap(), shape["y"].as_f64().unwrap());
            assert_eq!(in_region(svg, x, y), *covered, "{at:?} from {center:?}");
        }
    }
    // A ring that stops short of where it began is refused on every map, not closed for its author.
    let mut request = input(
        "geo-frame",
        json!({"areas":[{"id":"open","rings":[[[-180,-70],[-90,-70],[0,-70],[90,-70],[170,-60]]]}]}),
    );
    for projection in ["orthographic", "equalEarth", "mercator"] {
        request["projection"] = projection.into();
        assert!(render_chart(request.to_string().as_bytes()).is_err());
    }
}

#[test]
fn authored_nodes_are_clipped_and_a_symbol_takes_precedence_over_its_leader() {
    let mut request = input(
        "geo-custom-chart",
        json!({"points":[{"id":"pier","position":[8,30],"value":4}]}),
    );
    request["layout"] = json!({"nodes":[
      {"shape":"path","id":"pier","points":[[-5,90],[365,90]],"stroke":3},
      {"shape":"point","id":"pier","x":300,"y":90,"radius":8}
    ]});
    let result = snapshot(&request);
    assert_eq!(result["evidence"]["markCount"], 1);
    let shape = &result["semanticScene"]["table"]["rows"][0]["shape"];
    assert_eq!(shape["kind"], "point");
    assert_eq!(shape["x"].as_f64(), Some(300.));
    assert!(result["svg"].as_str().unwrap().contains("M0 90L360 90"));
    for bad in [
        json!({"shape":"point","id":"ghost","x":1,"y":2,"radius":3}),
        json!({"shape":"point","id":"pier","x":1,"y":2,"radius":0}),
        json!({"shape":"polygon","id":"pier","rings":[[]]}),
        json!({"shape":"path","id":"pier","points":[[1,1],[1e12,2]],"stroke":2}),
        json!({"shape":"point","id":"pier","x":1,"y":2,"radius":3,"svg":"<image/>"}),
    ] {
        request["layout"]["nodes"][0] = bad;
        assert!(render_chart(request.to_string().as_bytes()).is_err());
    }
}

#[test]
fn styles_share_axis_titles_ticks_and_sparkline_overrides() {
    let mut request = input(
        "bubble",
        json!({"rows":[{"id":"a","x":1,"y":2,"size":3},{"id":"b","x":3,"y":4,"size":4}]}),
    );
    request["theme"] = "dark".into();
    request["mode"] = "sparkline".into();
    // A sparkline names its axes without drawing them.
    request["axes"] =
        json!({"x":{"label":"Time <now>","draw":false},"y":{"label":"People","draw":false}});
    request["styleRules"] =
        json!([{"when":{"field":"x","eq":3},"style":{"radius":9,"fill":"#e83571","opacity":0.5}}]);
    let bare = snapshot(&request);
    let svg = bare["svg"].as_str().unwrap();
    assert!(!svg.contains("Time"));
    assert!(
        svg.contains("r=\"9\"") && svg.contains("#e83571") && svg.contains("fill-opacity=\"0.5\"")
    );
    request["axes"] = json!({"x":{"label":"Time <now>","ticks":[1,3]},"y":false});
    let titled = snapshot(&request);
    let svg = titled["svg"].as_str().unwrap();
    assert!(svg.contains("Time &lt;now&gt;"));
    assert!(!svg.contains("People"));
    assert_eq!(
        bare["semanticScene"]["table"],
        titled["semanticScene"]["table"]
    );
}

#[test]
fn each_axis_carries_its_own_label_and_the_right_one_follows_the_left() {
    let mut request = input(
        "multi-axis-line",
        json!({"series":["Visits","Rate"],"rows":[
            {"id":"first","values":[1,30]},{"id":"last","values":[4,20]}]}),
    );
    request["axes"] = json!({"x":{"label":"Week"},"y":{"label":"Sessions"},"y2":{"label":"Share"}});
    let both = snapshot(&request);
    let svg = both["svg"].as_str().unwrap();
    assert!(svg.contains(">Week<") && svg.contains(">Sessions<") && svg.contains(">Share<"));
    // The right-hand axis alone is left out, or leaves with the left one.
    request["axes"]["y2"] = json!(false);
    let left = snapshot(&request);
    let svg = left["svg"].as_str().unwrap();
    assert!(svg.contains(">Sessions<") && !svg.contains(">Share<"));
    request["axes"] = json!({"y":{"label":"Sessions","draw":false},"y2":{"label":"Share"}});
    let svg = snapshot(&request)["svg"].as_str().unwrap().to_owned();
    assert!(!svg.contains(">Sessions<") && !svg.contains(">Share<"));
    assert_eq!(
        both["semanticScene"]["table"],
        left["semanticScene"]["table"]
    );
    // A brush is the host's to draw, and a title's `draw` changes nothing in a drawing that writes none.
    request["axes"] = json!({"x":{"label":"Week"},"y":{"label":"Sessions"},"y2":{"label":"Share"}});
    request["title"] = "Traffic".into();
    let worded = snapshot(&request);
    request["title"] = json!({"text":"Traffic","draw":false});
    request["axes"]["x"]["brush"] = json!(true);
    assert_eq!(snapshot(&request), worded);
}

#[test]
fn style_input_rejects_duplicate_fields_and_preserves_cascade_fallbacks() {
    let data = json!({"rows":[{"id":"point","x":1,"y":2,"size":3}]});
    let mut request = input("bubble", data);
    request["theme"] =
        json!({"version":1,"paint":"cascade","colors":{"primary":"var(--brand, #1a5fb4)"}});
    let result = snapshot(&request);
    let svg = result["svg"].as_str().unwrap();
    assert!(svg.contains("var(--semiotic-primary, var(--brand, #1a5fb4))"));
    assert!(svg.contains("var(--semiotic-font-family, sans-serif)"));
    let duplicate = request.to_string().replace(
        "\"paint\":\"cascade\"",
        "\"paint\":\"inline\",\"paint\":\"cascade\"",
    );
    assert!(render_chart(duplicate.as_bytes()).is_err());
}

#[test]
fn a_solver_refusal_keeps_its_kind_in_the_native_code() {
    let crowd: Vec<_> = (0..4097)
        .map(|i| json!({"id":i.to_string(),"x":i,"y":i}))
        .collect();
    let packed: Vec<_> = (0..40)
        .map(|i| json!({"id":i.to_string(),"value":1}))
        .collect();
    for (request, code) in [
        (input("quadrant", json!({"rows":crowd})), "solverLimit"),
        (
            input("grouped-bar", json!({"series":[],"rows":[]})),
            "invalidInput",
        ),
        (
            input("area", json!({"series":vec!["s";33],"rows":[]})),
            "solverLimit",
        ),
        (
            input(
                "swarm",
                json!({"radius":40,"groups":[{"id":"a","samples":packed}]}),
            ),
            "doesNotFit",
        ),
        (
            input(
                "word-cloud",
                json!([{"id":"a","text":"wide","fontSize":12,"width":2500,"height":15,"weight":5}]),
            ),
            "doesNotFit",
        ),
        (
            input(
                "difference",
                json!({"series":["a"],"rows":[{"id":"r","values":[1]}]}),
            ),
            "invalidInput",
        ),
        (
            input("quadrant", json!({"rows":[{"id":"a","x":"left","y":1}]})),
            "invalidInput",
        ),
    ] {
        assert_eq!(
            render_chart(request.to_string().as_bytes())
                .err()
                .as_deref(),
            Some(code),
            "{}",
            request["chart"]
        );
    }
}

#[test]
fn swarm_ticks_center_the_ink_and_reserve_empty_groups() {
    for (orientation, axis, occupied, empty) in
        [("vertical", "x", 57, 180), ("horizontal", "y", 37, 120)]
    {
        let data = json!({"orientation":orientation,"valueExtent":[0,6],"groups":[
            {"id":"Crowd","samples":[{"id":"one","value":3},{"id":"two","value":3}]},
            {"id":"Void","samples":[]}
        ]});
        let mut request = input("swarm", data);
        request["plot"] = json!({"width":240,"height":160});
        let svg = render_chart(request.to_string().as_bytes()).unwrap().svg;
        for (label, center) in [("Crowd", occupied), ("Void", empty)] {
            let (before, _) = svg.split_once(&format!(">{label}</text>")).unwrap();
            let (_, tick) = before.rsplit_once("<text ").unwrap();
            assert!(tick.contains(&format!(r#"data-axis="{axis}""#)));
            assert!(tick.contains(&format!(r#" {axis}="{center}""#)), "{tick}");
        }
    }
}

#[test]
fn sample_projections_keep_rank_readings_and_fitted_geometry() {
    let samples: Vec<_> = [1, 2, 3, 4, 80]
        .iter()
        .map(|v| json!({"id":v.to_string(),"value":v}))
        .collect();
    for orientation in ["vertical", "horizontal", "radial"] {
        for kind in ["violin", "box"] {
            let mut data = json!({"groups":[{"id":"A","samples":samples}],"orientation":orientation,"valueExtent":[0,90]});
            if kind == "violin" {
                data["showIQR"] = json!(true);
            } else {
                data["outlierRadius"] = json!(6);
            }
            let chart = render_chart(input(kind, data).to_string().as_bytes()).unwrap();
            assert!(mark_tag(&chart.svg, "median").contains(" stroke="));
            let median = chart
                .semantic_scene
                .table
                .rows
                .iter()
                .find(|r| r.id == r#"["median",["A"]]"#)
                .unwrap();
            assert_eq!(median.cells[1].as_f64(), Some(3.));
            if kind == "violin" {
                assert!(mark_tag(&chart.svg, "density").contains("fill-opacity=\"0.35\""));
            } else {
                assert!(chart.svg.contains("r=\"6\""));
            }
        }
    }
}

#[test]
fn categories_color_native_points_and_leave_the_regions_without_a_hue() {
    let rows = json!([{"id":"a","x":-1,"y":1,"category":"East"},{"id":"b","x":1,"y":0,"category":"West & co"}]);
    let mut request = input(
        "quadrant",
        json!({"rows":rows,"quadrants":{"topLeft":"Watch <now>","bottomRight":"A name far too long for the room its region leaves to it"}}),
    );
    for theme in [None, Some("dark")] {
        if let Some(theme) = theme {
            request["theme"] = theme.into();
        }
        let result = snapshot(&request);
        let svg = result["svg"].as_str().unwrap();
        assert!(!svg.contains(r#"<g data-role="quadrant""#));
        assert!(svg.contains(r#"<path data-role="center-lines" d="M180 0L180 180M0 177L360 177""#));
        assert!(svg.contains(">Watch &lt;now&gt;</text>"));
        assert!(!svg.contains("far too long"));
        assert!(svg.contains(r#"data-layer="legend""#) && svg.contains("West &amp; co"));
        let inks: Vec<_> = svg
            .split(r#"<g data-role="observation""#)
            .skip(1)
            .map(|tag| {
                tag.split_once("fill=\"")
                    .unwrap()
                    .1
                    .split_once('"')
                    .unwrap()
                    .0
            })
            .collect();
        assert_eq!(inks.len(), 2);
        assert_ne!(inks[0], inks[1]);
        if theme.is_none() {
            assert_eq!(inks, ["#267582", "#a65325"]);
        }
    }
    request["data"]["centerLines"] = false.into();
    request["styleRules"] =
        json!([{"when":{"field":"category","eq":"East"},"style":{"fill":"#e83571"}}]);
    let svg = snapshot(&request)["svg"].as_str().unwrap().to_owned();
    assert!(!svg.contains("center-lines"));
    assert_eq!(svg.matches("#e83571").count(), 1);
}

#[test]
fn a_native_range_reads_low_and_high_and_marks_both_ends() {
    let request = input(
        "candlestick",
        json!({"rows":[{"id":"mon","x":0,"low":1,"high":5},{"id":"tue","x":1,"low":3,"high":3}]}),
    );
    let result = snapshot(&request);
    let svg = result["svg"].as_str().unwrap();
    assert_eq!(svg.matches(r#"<g data-role="range""#).count(), 2);
    assert_eq!(svg.matches("<circle").count(), 4);
    let table = &result["semanticScene"]["table"];
    assert_eq!(table["columns"], json!(["Low", "High"]));
    assert_eq!(table["rows"][0]["cells"], json!([1, 5]));
    assert_eq!(
        table["rows"][1]["shape"],
        json!({"kind":"rect","x":267.0,"y":87.0,"width":6.0,"height":6.0})
    );
}

#[test]
fn ridge_names_stand_at_the_foot_of_each_density_and_empty_groups_keep_a_place() {
    let samples: Vec<_> = [1, 2, 3, 4, 9]
        .iter()
        .map(|v| json!({"id":v.to_string(),"value":v}))
        .collect();
    let data = json!({"orientation":"horizontal","ridge":2,"groups":[
        {"id":"First","samples":samples},{"id":"None","samples":[]},{"id":"Last","samples":samples}]});
    let request = input("violin", data);
    let height = request["plot"]["height"].as_f64().unwrap();
    let chart = render_chart(request.to_string().as_bytes()).unwrap();
    let ticks: Vec<f64> = ["First", "None", "Last"]
        .iter()
        .map(|label| {
            let (before, _) = chart.svg.split_once(&format!(">{label}</text>")).unwrap();
            let (_, tick) = before.rsplit_once(" y=\"").unwrap();
            tick.split('"').next().unwrap().parse().unwrap()
        })
        .collect();
    let band = height / 4.15;
    assert!((ticks[1] - ticks[0] - band).abs() < 0.01, "{ticks:?}");
    assert!((ticks[2] - ticks[1] - band).abs() < 0.01, "{ticks:?}");
    assert!(mark_tag(&chart.svg, "density").contains("fill-opacity=\"0.7\""));
}

#[test]
fn a_threshold_edge_named_after_its_ends_is_not_named_twice() {
    for (id, name) in [
        (r#"["Mill","Shop"]"#, "Mill → Shop"),
        ("bread", "bread · Mill → Shop"),
    ] {
        let request = input(
            "boundary-loom",
            json!({"nodes":["Mill","Shop"],
                "edges":[{"id":id,"source":"Mill","target":"Shop","weight":4}],"thresholds":[2]}),
        );
        let chart = snapshot(&request);
        let rows = chart["semanticScene"]["table"]["rows"].as_array().unwrap();
        let label = format!("{name} · edge-column");
        assert!(
            rows.iter().any(|row| row["cells"][0] == label),
            "{label}: {rows:?}"
        );
    }
}

#[test]
fn explicit_point_size_insets_the_domain_and_body_width_is_a_cap() {
    let mut q = input(
        "quadrant",
        json!({"pointRadius":8,"rows":[
        {"id":"left","x":-4,"y":1},{"id":"right","x":4,"y":-1}]}),
    );
    let result = snapshot(&q);
    let row = &result["semanticScene"]["table"]["rows"][0];
    assert_eq!(row["cells"], json!([-4, 1]));
    assert_eq!(
        row["shape"],
        json!({"kind":"point","x":8.0,"y":8.0,"radius":8.0})
    );
    assert!(result["svg"].as_str().unwrap().contains(r#"r="8""#));
    let mut c = input(
        "candlestick",
        json!({"bodyWidth":10,"rows":[
        {"id":"A","x":0,"low":1,"high":5,"open":2,"close":4},
        {"id":"B","x":1,"low":0,"high":4,"open":3,"close":1}]}),
    );
    let original = snapshot(&c);
    let body = &original["semanticScene"]["table"]["rows"][0]["shape"];
    assert_eq!(body["width"], 10.);
    assert_eq!(body["x"], 85.);
    c["data"]["rows"][1]["x"] = json!(0.01);
    c["data"]["rows"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"C","x":1,"low":0,"high":4,"open":3,"close":1}));
    let squeezed = snapshot(&c);
    let width = squeezed["semanticScene"]["table"]["rows"][0]["shape"]["width"]
        .as_f64()
        .unwrap();
    assert!((width - 1.92).abs() < 1e-9);
    for bad in [json!(0), json!(-1), json!("2"), Value::Null] {
        q["data"]["pointRadius"] = bad.clone();
        c["data"]["bodyWidth"] = bad;
        for request in [&q, &c] {
            assert!(render_chart(request.to_string().as_bytes()).is_err());
        }
    }
    q["data"]["pointRadius"] = json!(90);
    assert!(render_chart(q.to_string().as_bytes()).is_err());
    c["data"] = json!({"bodyWidth":10,"rows":[{"id":"A","x":0,"low":1,"high":5}]});
    assert!(render_chart(c.to_string().as_bytes()).is_err());
}

#[test]
fn measured_guides_and_spacing_follow_the_input() {
    let mut grouped = input(
        "grouped-bar",
        json!({"series":["A","B"],"rows":[{"id":"Day","values":[2,3]}],"groupPadding":0.25}),
    );
    grouped["theme"] = json!({"version":1,"marks":{"bar":{"cornerRadius":6}}});
    let frame = snapshot(&grouped);
    let rows = frame["semanticScene"]["table"]["rows"].as_array().unwrap();
    let first = &rows[0]["shape"];
    let gap = rows[1]["shape"]["x"].as_f64().unwrap()
        - first["x"].as_f64().unwrap()
        - first["width"].as_f64().unwrap();
    assert!((gap - 37.8).abs() < 1e-8);
    assert!(frame["svg"].as_str().unwrap().contains("rx=\"6\""));
    grouped["data"]["groupPadding"] = json!(1);
    assert!(render_chart(grouped.to_string().as_bytes()).is_err());
    let gauge = snapshot(&input(
        "gauge",
        json!({"rows":[{"id":"temp","value":30}],"domain":[10,50]}),
    ));
    let svg = gauge["svg"].as_str().unwrap();
    assert!(svg.contains("data-role=\"dial\"") && svg.contains(">30</text>"));
    for orientation in ["horizontal", "vertical"] {
        let funnel = snapshot(&input(
            "funnel",
            json!({"rows":[{"id":"A&B","value":50},{"id":"Pay","value":20}],"orientation":orientation}),
        ));
        let svg = funnel["svg"].as_str().unwrap();
        assert!(svg.contains(">A&amp;B</text>") && svg.contains(">Pay</text>"));
        let rows = funnel["semanticScene"]["table"]["rows"].as_array().unwrap();
        let extent = if orientation == "vertical" {
            "height"
        } else {
            "width"
        };
        let size = |i: usize| rows[i]["shape"][extent].as_f64().unwrap();
        assert!((size(1) / size(0) - 0.4).abs() < 1e-8);
    }
}

#[test]
fn portable_recipes_bound_and_escape_input() {
    let calendar = input(
        "calendar-heatmap",
        json!([{"day":"2024-02-28","orders":0},{"day":"2024-02-29","orders":null},{"day":"2024-03-01","orders":12}]),
    );
    let result = snapshot(&calendar);
    assert!(result["svg"]
        .as_str()
        .unwrap()
        .contains("2024-02-29 · no report"));
    assert_eq!(result["semanticScene"]["table"]["rows"][0]["cells"][1], 0.);
    let pile = snapshot(&input(
        "unit-pile",
        json!({"rows":[{"id":"Post","value":5}],"unitValue":4}),
    ));
    assert_eq!(pile["semanticScene"]["table"]["rows"][1]["cells"][1], 1);
    let point = snapshot(&input("plot", json!([{"id":"<script>","x":0,"y":100}])));
    assert!(point["svg"].as_str().unwrap().contains("&lt;script&gt;"));
    let number = snapshot(&input(
        "big-number",
        json!([{"id":"Now","value":900},{"id":"Was","value":800},{"id":"Goal","value":1000}]),
    ));
    assert!(number["svg"].as_str().unwrap().contains(">900</text>"));
    for invalid in [
        input("calendar-heatmap", json!([{"day":"2025-02-29","orders":2}])),
        input(
            "calendar-heatmap",
            json!([{"day":"2026-01-01","orders":2},{"day":"2026-01-03","orders":4}]),
        ),
        input("unit-pile", json!({"unitValue":0,"rows":[]})),
        input(
            "unit-pile",
            json!({"unitValue":1,"rows":[{"id":"Post","value":1e9}]}),
        ),
        input("big-number", json!([{"id":"Now","value":4}])),
        input("plot", json!([{"id":"x","x":101,"y":50}])),
        input("plot", json!([{"id":"x","x":1,"y":2,"drawing":"<svg/>"}])),
    ] {
        assert!(render_chart(invalid.to_string().as_bytes()).is_err());
    }
}

#[test]
fn area_states_follow_source_coordinates_even_across_inserted_knots() {
    for chart in ["area", "stacked-area"] {
        let mut request = input(
            chart,
            json!({"series":["A","B"],"rows":[
            {"id":"Mar","x":10,"values":[4,5]},
            {"id":"Apr","x":20,"values":[2,1]},
            {"id":"May","x":30,"values":[-3,2]},
            {"id":"Jun","x":40,"values":[5,4]}]}),
        );
        request["styleRules"] = json!([
            {"when":{"axis":"x","eq":30},"style":{"dataState":"pending"}},
            {"when":{"axis":"x","gt":30},"style":{"dataState":"projected"}}
        ]);
        let result = snapshot(&request);
        let svg = result["svg"].as_str().unwrap();
        assert_eq!(svg.matches("data-role=\"area\"").count(), 6, "{chart}");
        assert_eq!(svg.matches("<pattern ").count(), 8);
        assert_eq!(svg.matches("<linearGradient ").count(), 4);
        assert_eq!(svg.matches("<mask ").count(), 4);
        assert_eq!(svg.matches("data-source-id=").count(), 8);
        assert_eq!(svg.matches("data-state=\"projected\"").count(), 2);
        assert!(svg.contains("May · -3 · pending"));
        let rows = result["semanticScene"]["table"]["rows"].as_array().unwrap();
        assert_eq!(rows.len(), 8);
        for (i, row) in rows.iter().enumerate() {
            let expected = match i % 4 {
                2 => json!("pending"),
                3 => json!("projected"),
                _ => Value::Null,
            };
            assert_eq!(row["details"]["dataState"], expected);
            let page = semantic_page(request.to_string().as_bytes(), i, 1).unwrap();
            assert_eq!(
                &serde_json::to_value(&page.table.rows[0]).unwrap()["details"]["dataState"],
                &expected
            );
        }
    }
}

#[test]
fn sparse_glyphs_are_bounded_and_rules_can_restore_a_solid_interior() {
    let mut request = input(
        "donut",
        json!({"rows":[{"id":"Paid","value":25},{"id":"Plan","value":75}]}),
    );
    for cell in ["dot", "square", "cross", "diamond"] {
        request["styleRules"] = json!([
            {"when":true,"style":{"dataState":"projected","fill":"#123456","pattern":{"type":"grid","cell":cell,"density":0.25,"pitch":7}}},
            {"when":{"field":"category","eq":"Paid"},"style":{"pattern":"none"}}
        ]);
        let result = snapshot(&request);
        let svg = result["svg"].as_str().unwrap();
        let (first, rest) = svg.split_once("<pattern ").unwrap();
        assert!(first.contains("fill=\"#123456\""));
        assert!(!first.contains("fill-opacity=\"0\""));
        assert_eq!(rest.matches("url(#").count(), 1);
        let tile = rest.split_once("</pattern>").unwrap().0;
        assert!(tile.contains("width=\"28\""));
        assert_eq!(tile.matches('M').count(), 4);
        for density in [json!(-0.1), json!(1.01), json!("half")] {
            let mut bad = request.clone();
            bad["styleRules"][0]["style"]["pattern"]["density"] = density;
            assert!(render_chart(bad.to_string().as_bytes()).is_err());
        }
    }
}

#[test]
fn a_theme_can_style_settled_marks_alone_and_rules_replace_their_state() {
    let mut request = input(
        "stacked-bar",
        json!({"series":["A","B"],"rows":[{"id":"May","values":[2,3]}]}),
    );
    request["theme"] = json!({"version":1,"dataStates":{
        "settled":{"fill":{"fill":"#120345"}},
        "projected":{"fill":{"fill":"#bd501e","pattern":{"type":"grid","cell":{"polygon":[[0,0],[1,0],[0.5,1]]},"size":6,"pitch":8}}}
    }});
    let first = snapshot(&request);
    assert_eq!(
        first["svg"]
            .as_str()
            .unwrap()
            .matches("fill=\"#120345\"")
            .count(),
        2
    );
    request["styleRules"] =
        json!([{"when":{"field":"category","eq":"B"},"style":{"dataState":"projected"}}]);
    let result = snapshot(&request);
    let svg = result["svg"].as_str().unwrap();
    assert_eq!(svg.matches("fill=\"#120345\"").count(), 1);
    assert!(svg.contains("M1 1L7 1L4 7Z"));
    assert!(svg.contains("fill=\"#bd501e\""));
    assert_eq!(
        result["semanticScene"]["table"]["rows"][1]["details"]["dataState"],
        "projected"
    );
}
