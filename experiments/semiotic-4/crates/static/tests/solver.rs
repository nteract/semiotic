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
        ("chart", json!("missing")),
        ("plot", json!({"width":8192,"height":8192})),
        ("theme", json!("missing-preset")),
        (
            "styleRules",
            json!([{"when":{"field":"unknown","eq":1},"style":{"fill":"red"}}]),
        ),
        ("axes", json!({"x":{"ticks":0}})),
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
    request["labels"] = json!({"xLabel":"Time <now>","yLabel":"People"});
    request["styleRules"] =
        json!([{"when":{"field":"x","eq":3},"style":{"radius":9,"fill":"#e83571","opacity":0.5}}]);
    let bare = snapshot(&request);
    let svg = bare["svg"].as_str().unwrap();
    assert!(!svg.contains("Time"));
    assert!(
        svg.contains("r=\"9\"") && svg.contains("#e83571") && svg.contains("fill-opacity=\"0.5\"")
    );
    request["axes"] = json!({"x":{"ticks":[1,3]},"y":false});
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
