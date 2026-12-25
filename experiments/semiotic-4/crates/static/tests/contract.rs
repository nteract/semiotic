use semiotic4_static::{render, Mode, MAX_INPUT_BYTES};
use serde_json::{json, Value};

fn request(chart: &str, rows: Value) -> Value {
    json!({"version":4,"chart":chart,"plot":{"width":200,"height":100},"rows":rows})
}

fn check_json(value: &Value, mode: Mode) -> Result<Vec<u8>, &'static str> {
    render(&serde_json::to_vec(value).unwrap(), mode)
}

#[test]
fn semantic_frames_use_drawable_retained_rows_and_preserve_line_breaks() {
    let observe =
        |req: &Value| semiotic4_static::semantic_frames(&serde_json::to_vec(req).unwrap());
    let mut line = request(
        "line",
        json!([
            {"id":"a","x":1,"y":2}, {"id":"missing","x":2,"y":null}, {"id":"b","x":3,"y":4}
        ]),
    );
    let report = observe(&line).unwrap();
    assert_eq!(report.shared_layers(&["measurements"]).unwrap(), ["series"]);
    assert!(report.shared_layers(&["sequences"]).unwrap().is_empty());
    line["rows"][1]["y"] = json!(3);
    assert_eq!(
        observe(&line)
            .unwrap()
            .shared_layers(&["sequences", "measurements"])
            .unwrap(),
        ["series"]
    );
    line["capacity"] = json!(1);
    assert!(observe(&line)
        .unwrap()
        .shared_layers(&["sequences"])
        .unwrap()
        .is_empty());
    let bar = request("bar", json!([{"id":"a","category":"A","value":null}]));
    let report = observe(&bar).unwrap();
    assert_eq!(report.shared_layers(&["groups"]).unwrap(), ["bars"]);
    assert!(report.shared_layers(&["measurements"]).unwrap().is_empty());
}

#[test]
fn line_feed_reclassifies_when_adjacency_enters_or_leaves_the_window() {
    let mut line = request("line", json!([{"id":"first","x":1,"y":2}]));
    line["capacity"] = json!(2);
    let (mut feed, _) =
        semiotic4_static::RowFeed::open(&serde_json::to_vec(&line).unwrap(), Mode::Scene).unwrap();
    assert!(feed
        .semantic_frames()
        .unwrap()
        .shared_layers(&["sequences"])
        .unwrap()
        .is_empty());
    feed.push(br#"[{"id":"second","x":2,"y":4}]"#, Mode::Scene)
        .unwrap();
    assert_eq!(
        feed.semantic_frames()
            .unwrap()
            .shared_layers(&["sequences"])
            .unwrap(),
        ["series"]
    );
    assert!(feed
        .push(br#"[{"id":"second","x":3,"y":4}]"#, Mode::Scene)
        .is_err());
    assert_eq!(
        feed.semantic_frames()
            .unwrap()
            .shared_layers(&["sequences"])
            .unwrap(),
        ["series"]
    );
    feed.push(br#"[{"id":"gap","x":3,"y":null}]"#, Mode::Scene)
        .unwrap();
    assert!(feed
        .semantic_frames()
        .unwrap()
        .shared_layers(&["sequences"])
        .unwrap()
        .is_empty());
}

fn same_numbers(actual: &Value, expected: &Value) {
    match expected {
        Value::Number(n) => assert_eq!(actual.as_f64(), n.as_f64()),
        Value::Array(items) => {
            let found = actual.as_array().unwrap();
            assert_eq!(found.len(), items.len());
            for (a, e) in found.iter().zip(items) {
                same_numbers(a, e);
            }
        }
        Value::Object(fields) => {
            assert_eq!(actual.as_object().unwrap().len(), fields.len());
            for (key, v) in fields {
                same_numbers(&actual[key], v);
            }
        }
        v => assert_eq!(actual, v),
    }
}

#[test]
fn step_curves_keep_the_same_source_points_and_never_join_a_gap() {
    let mut line = request(
        "line",
        json!([
            {"id":"a","x":0,"y":0}, {"id":"b","x":2,"y":2},
            {"id":"missing","x":3}, {"id":"tail","x":4,"y":1}
        ]),
    );
    let frame = |req: &Value| check_json(req, Mode::Frame).unwrap();
    let original = frame(&line);
    line["curve"] = json!("linear");
    assert_eq!(frame(&line), original);
    for (curve, path) in [
        ("step", "M0.0 100.0H50.0V0.0H100.0"),
        ("stepBefore", "M0.0 100.0V0.0H100.0"),
        ("stepAfter", "M0.0 100.0H100.0V0.0"),
    ] {
        line["curve"] = json!(curve);
        let out: Value = serde_json::from_slice(&frame(&line)).unwrap();
        let svg = out["svg"].as_str().unwrap();
        assert!(svg.contains(&format!(r#" d="{path}""#)));
        assert_eq!(svg.matches(r#"data-layer="line""#).count(), 1);
        assert_eq!(out["scene"]["curve"], curve);
        assert_eq!(out["scene"]["navigation"], json!(["a", "b", "tail"]));
    }
    line["direction"] = json!(true);
    assert_eq!(check_json(&line, Mode::Frame), Err("invalidInput"));
    line["direction"] = json!(false);
    for invalid in [json!("natural"), Value::Null, json!(false)] {
        line["curve"] = invalid;
        assert_eq!(check_json(&line, Mode::Frame), Err("invalidInput"));
    }
    let mut bar = request("bar", json!([]));
    bar["curve"] = json!("linear");
    assert_eq!(check_json(&bar, Mode::Frame), Err("invalidInput"));
}

#[test]
fn hand_calculated_domains_runs_and_bands() {
    let cases: Value =
        serde_json::from_str(include_str!("../../../fixtures/static-breadth-v4.json")).unwrap();
    for case in cases.as_array().unwrap() {
        let s: Value =
            serde_json::from_slice(&check_json(&case["input"], Mode::Scene).unwrap()).unwrap();
        for (key, v) in case["expect"].as_object().unwrap() {
            same_numbers(&s[key], v);
        }
        if case["input"].get("aggregate").is_some() {
            assert!(
                case["expect"]["rows"].is_array(),
                "Window fixtures must specify the complete derived rows"
            );
            continue;
        }
        let table = s["rows"].as_array().unwrap();
        let input = case["input"]["rows"].as_array().unwrap();
        assert_eq!(table.len(), input.len());
        for (row, original) in table.iter().zip(input) {
            assert_eq!(row["id"], original["id"]);
            assert_eq!(row.as_object().unwrap().len(), 3);
            for (key, value) in row.as_object().unwrap() {
                same_numbers(value, &original[key]);
            }
        }
    }
}

#[test]
fn named_fields_only_and_family_specific_wire_validation() {
    for (chart, rows) in [
        ("line", json!([["a", 1, 2]])),
        ("line", json!([{"id":"a","category":"A","value":2}])),
        ("bar", json!([{"id":"a","category":"A","x":2}])),
        ("bar", json!([{"id":"a","value":2}])),
        ("line", json!([{"id":7,"x":1,"y":2}])),
        ("bar", json!([{"id":"a","category":"A","value":"4"}])),
    ] {
        assert_eq!(
            check_json(&request(chart, rows), Mode::Frame),
            Err("invalidInput")
        );
    }
    let mut req = request("line", json!([]));
    for (member, bad) in [
        ("title", json!(["bad"])),
        ("title", Value::Null),
        ("title", json!({"text":null})),
        ("title", json!({"color":"red"})),
        ("seriesLabel", Value::Null),
        ("axes", json!({"x":{"label":null}})),
        ("axes", json!({"x":{"color":"red"}})),
        ("axes", json!({"x":["bad"]})),
    ] {
        let mut req = req.clone();
        req[member] = bad;
        assert_eq!(check_json(&req, Mode::Frame), Err("invalidInput"));
    }
    for (member, good) in [
        ("title", json!("Orders")),
        ("title", json!({"text":"Orders","draw":false})),
        ("title", json!({})),
        ("seriesLabel", json!("Shops")),
        (
            "axes",
            json!({"x":{"label":"Week","extent":[0,4],"draw":false,"brush":true}}),
        ),
        (
            "axes",
            json!({"x":true,"y":{"brush":{"step":1,"largeStep":5,"snap":true,"minSpan":0,"extent":[0,2]}}}),
        ),
    ] {
        let mut req = req.clone();
        req[member] = good;
        assert!(check_json(&req, Mode::Frame).is_ok(), "{member}");
    }
    for input in [
        r#"[3,"line",{"width":20,"height":10},[]]"#,
        r#"{"version":4,"chart":"line","plot":[10,10],"rows":[]}"#,
        r#"{"version":4,"chart":"line","plot":{"width":10,"height":10},"rows":[{"id":"a","id":"b"}]}"#,
        r#"{"version":4,"chart":"line","plot":{"width":1e999,"height":10},"rows":[]}"#,
        r#"{"version":4,"chart":"line","plot":{"width":10,"height":10},"rows":[{"id":"a","x":1e999}]}"#,
        r#"{"version":4,"chart":"area","plot":{"width":10,"height":10},"rows":[]}"#,
    ] {
        assert_eq!(render(input.as_bytes(), Mode::Svg), Err("invalidInput"));
    }
}

#[test]
fn labels_id_categories_and_numeric_bounds() {
    let mut req = request(
        "bar",
        json!([{"id":"a","category":"X"},{"id":"b","category":"Y"}]),
    );
    req["rows"][1]["id"] = json!("a");
    assert_eq!(check_json(&req, Mode::Svg), Err("duplicateId"));
    req["rows"][1]["id"] = json!("b");
    req["rows"][1]["category"] = json!("X");
    assert_eq!(check_json(&req, Mode::Svg), Err("duplicateCategory"));
    for input in ["\u{ffff}", "\n", "", "  ", &"é".repeat(121)] {
        req["rows"][1]["category"] = json!(input);
        assert_eq!(check_json(&req, Mode::Svg), Err("invalidCategory"));
    }
    req["rows"] = json!([{"id":"a","category":"X"}]);
    for id in ["\t", "\u{7f}", " ", &"é".repeat(129)] {
        req["rows"][0]["id"] = json!(id);
        assert_eq!(check_json(&req, Mode::Svg), Err("invalidId"));
    }
    req["rows"] = json!([]);
    req["axes"] = json!({"x":{"label":"\u{fffe}"}});
    assert_eq!(check_json(&req, Mode::Svg), Err("invalidLabel"));
    req["axes"] = json!(true);
    req["title"] = json!("T".repeat(120));
    for size in [0, -5, 16_385] {
        req["plot"]["width"] = json!(size);
        assert_eq!(check_json(&req, Mode::Scene), Err("invalidPlot"));
    }
    req["plot"]["width"] = json!(16_384);
    assert!(check_json(&req, Mode::Frame).is_ok());
}

#[test]
fn bounded_admission_and_escaped_output() {
    assert_eq!(
        render(&vec![b' '; MAX_INPUT_BYTES + 1], Mode::Frame),
        Err("inputTooLarge")
    );
    let mut req = request("line", json!([]));
    req["rows"] = Value::Array((0..50_001).map(|i| json!({"id":i.to_string()})).collect());
    assert_eq!(check_json(&req, Mode::Scene), Err("tooManyRows"));
    let prefix = "&".repeat(240);
    req["rows"] = Value::Array(
        (0..12_000)
            .map(|i| json!({"id":format!("{prefix}{i}"),"x":0,"y":0}))
            .collect(),
    );
    assert_eq!(check_json(&req, Mode::Frame), Err("outputTooLarge"));
}

#[test]
fn tiny_nonzero_values_retain_their_measured_height() {
    let req = request(
        "bar",
        json!([
            {"id":"big","category":"A","value":1e30},{"id":"small","category":"B","value":1}
        ]),
    );
    let bytes = check_json(&req, Mode::Frame).unwrap();
    let frame: Value = serde_json::from_slice(&bytes).unwrap();
    let height = frame["scene"]["bars"][1]["height"].as_f64().unwrap();
    assert!((height / 1e-28 - 1.0).abs() <= f64::EPSILON);
    assert!(!frame["svg"].as_str().unwrap().contains("data-value="));
}

#[test]
fn category_labels_maximize_readable_ticks_while_preserving_bars_and_rows() {
    let categories = ["First category with a long name", "A", "B", "C", "D", "E"];
    let rows: Vec<_> = categories
        .iter()
        .enumerate()
        .map(|(i, category)| json!({"id":i.to_string(),"category":category,"value":i+1}))
        .collect();
    let mut req = request("bar", json!(rows));
    req["plot"]["width"] = json!(120);
    let bytes = check_json(&req, Mode::Frame).unwrap();
    let frame: Value = serde_json::from_slice(&bytes).unwrap();
    let scene = &frame["scene"];
    let labels: Vec<_> = scene["ticks"]["x"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tick| tick["label"].as_str().unwrap())
        .collect();
    assert_eq!(labels, categories[1..]);
    assert_eq!(scene["categories"], json!(categories));
    assert_eq!(scene["rows"].as_array().unwrap().len(), 6);
    assert_eq!(scene["bars"].as_array().unwrap().len(), 6);
    assert_eq!(
        frame["svg"]
            .as_str()
            .unwrap()
            .matches("data-axis=\"x\"")
            .count(),
        5
    );

    req["rows"] = json!([rows[0]]);
    req["plot"]["width"] = json!(1);
    let bytes = check_json(&req, Mode::Scene).unwrap();
    let scene: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(
        scene["ticks"]["x"],
        json!([{"label":categories[0],"pixel":0.5}])
    );
    let anchor = scene["plotRect"]["x"].as_f64().unwrap() + 0.5;
    let half_width = categories[0].len() as f64 * 4.0;
    assert!(
        anchor >= half_width && scene["viewport"]["width"].as_f64().unwrap() >= anchor + half_width
    );
}

#[test]
fn wide_categories_use_the_same_budget_for_selection_and_margins() {
    let left = "西西西西西西";
    let right = "東京東京東京";
    let rows =
        json!([{"id":"west","category":left,"value":1},{"id":"east","category":right,"value":2}]);
    let mut req = request("bar", rows);
    for (width, expected) in [(120.0, 1), (211.99, 1), (212.0, 2)] {
        req["plot"]["width"] = json!(width);
        let scene: Value = serde_json::from_slice(&check_json(&req, Mode::Scene).unwrap()).unwrap();
        let ticks = scene["ticks"]["x"].as_array().unwrap();
        assert_eq!(ticks.len(), expected);
        assert_eq!(ticks[0], json!({"label":left,"pixel":width / 4.0}));
        if expected == 2 {
            assert_eq!(ticks[1], json!({"label":right,"pixel":3.0 * width / 4.0}));
        }
        assert_eq!(scene["navigation"], json!(["west", "east"]));
    }
    let title = "漢".repeat(120);
    req["rows"] = json!([{"id":"wide","category":title,"value":1}]);
    req["plot"]["width"] = json!(1.0);
    let scene: Value = serde_json::from_slice(&check_json(&req, Mode::Scene).unwrap()).unwrap();
    let center = scene["plotRect"]["x"].as_f64().unwrap() + 0.5;
    assert!(center >= 960.0);
    assert!(scene["viewport"]["width"].as_f64().unwrap() - center >= 960.0);
}

#[test]
fn feeds_match_the_static_frame_and_keep_the_previous_state_on_rejection() {
    use semiotic4_static::RowFeed;
    for bytes in [
        include_bytes!("../../../examples/line.json").as_slice(),
        include_bytes!("../../../examples/bar.json").as_slice(),
    ] {
        let mut source: Value = serde_json::from_slice(bytes).unwrap();
        let rows = source["rows"].as_array_mut().unwrap().split_off(0);
        let encode = |v: &Value| serde_json::to_vec(v).unwrap();
        let (mut feed, empty) = RowFeed::open(&encode(&source), Mode::Frame).unwrap();
        assert_eq!(empty, check_json(&source, Mode::Frame).unwrap());
        for batch in rows.chunks(2) {
            source["rows"]
                .as_array_mut()
                .unwrap()
                .extend_from_slice(batch);
            let expected = check_json(&source, Mode::Frame).unwrap();
            assert_eq!(
                feed.push(&serde_json::to_vec(batch).unwrap(), Mode::Frame)
                    .unwrap(),
                expected
            );
            // A valid row preceding a duplicate in the rejected batch must also roll back.
            let mut new = batch[0].clone();
            new["id"] = json!("rollback");
            assert!(feed
                .push(&encode(&json!([new, rows[0]])), Mode::Frame)
                .is_err());
            assert_eq!(feed.push(b"[]", Mode::Frame).unwrap(), expected);
        }
    }
}

#[test]
fn rolling_feeds_match_a_fresh_retained_suffix_after_eviction_or_rejection() {
    use semiotic4_static::RowFeed;
    for fixture in [
        include_str!("../../../examples/line.json"),
        include_str!("../../../examples/bar.json"),
    ] {
        let mut source: Value = serde_json::from_str(fixture).unwrap();
        let all = source["rows"].as_array().unwrap().clone();
        source["capacity"] = json!(2);
        let (mut feed, initial) =
            RowFeed::open(&serde_json::to_vec(&source).unwrap(), Mode::Frame).unwrap();
        source["rows"] = json!(&all[all.len() - 2..]);
        assert_eq!(initial, check_json(&source, Mode::Frame).unwrap());
        // This invalid batch would evict every old row before failing validation.
        assert!(feed
            .push(
                &serde_json::to_vec(&[&all[0], &all[0]]).unwrap(),
                Mode::Frame
            )
            .is_err());
        assert_eq!(feed.push(b"[]", Mode::Frame).unwrap(), initial);
        let mut invalid = all[0].clone();
        invalid["id"] = json!(" ");
        assert_eq!(
            feed.push(
                &serde_json::to_vec(&[&invalid, &all[0], &all[1]]).unwrap(),
                Mode::Frame
            ),
            Err("invalidId")
        );
        assert_eq!(feed.push(b"[]", Mode::Frame).unwrap(), initial);
        let shifted = feed
            .push(&serde_json::to_vec(&[&all[0]]).unwrap(), Mode::Frame)
            .unwrap();
        source["rows"] = json!([all.last().unwrap(), all[0]]);
        assert_eq!(shifted, check_json(&source, Mode::Frame).unwrap());
        assert_eq!(
            feed.push(&serde_json::to_vec(&all).unwrap(), Mode::Frame)
                .unwrap(),
            initial
        );
        for capacity in [json!(0), json!(50001), Value::Null] {
            source["capacity"] = capacity;
            assert!(check_json(&source, Mode::Frame).is_err());
        }
    }
}

#[test]
fn annotation_bounds_and_forecast_horizon_follow_the_retained_points() {
    let initial = json!({"version":4,"chart":"line","plot":{"width":240,"height":100},"capacity":3,"forecastSteps":2,
        "axes":{"y":{"extent":[-3,2]}},"rows":[{"id":"a","x":0,"y":0,"lowerBounds":-8,"upperBounds":6},
        {"id":"b","x":1,"y":1},{"id":"c","x":2,"y":2}]});
    let (mut owner, output) =
        semiotic4_static::RowFeed::open(&serde_json::to_vec(&initial).unwrap(), Mode::Scene)
            .unwrap();
    let scene: Value = serde_json::from_slice(&output).unwrap();
    assert_eq!(scene["xDomain"], json!([0.0, 4.0]));
    assert_eq!(scene["yDomain"], json!([-8.0, 6.0]));
    let result = owner
        .push(br#"[{"id":"d","x":3,"y":3}]"#, Mode::Scene)
        .unwrap();
    let updated: Value = serde_json::from_slice(&result).unwrap();
    assert_eq!(updated["xDomain"], json!([1.0, 5.0]));
    assert_eq!(updated["yDomain"], json!([-3.0, 3.0]));
    for (key, bad) in [
        ("forecastSteps", json!(0)),
        ("forecastSteps", json!(257)),
        ("axes", json!({"y":{"extent":[3,0]}})),
    ] {
        let mut request = initial.clone();
        request[key] = bad;
        assert!(semiotic4_static::RowFeed::open(
            &serde_json::to_vec(&request).unwrap(),
            Mode::Scene
        )
        .is_err());
    }
}

#[test]
fn authored_extents_keep_survivors_still_and_yield_to_real_extremes() {
    let source = json!({"version":4, "chart":"line", "plot":{"width":240, "height":120},
        "capacity":3, "direction":true, "axes":{"x":{"extent":[0,12]},"y":{"extent":[0,10]}},
        "rows":[{"id":"a","x":1,"y":9},{"id":"b","x":3,"y":4},{"id":"c","x":6,"y":6}]});
    let (mut feed, initial) =
        semiotic4_static::RowFeed::open(&serde_json::to_vec(&source).unwrap(), Mode::Scene)
            .unwrap();
    let before: Value = serde_json::from_slice(&initial).unwrap();
    let mut push = |batch: &[u8]| -> Value {
        serde_json::from_slice(&feed.push(batch, Mode::Scene).unwrap()).unwrap()
    };
    let after = push(br#"[{"id":"d","x":9,"y":5}]"#);
    for i in 0..2 {
        assert_eq!(before["segments"][0][i + 1], after["segments"][0][i]);
    }
    assert_eq!(after["direction"]["from"], "c");
    assert_eq!(after["direction"]["to"], "d");
    let expanded = push(br#"[{"id":"e","x":14,"y":-1}]"#);
    assert_eq!(expanded["xDomain"], json!([0.0, 14.0]));
    assert_eq!(expanded["yDomain"], json!([-1.0, 10.0]));
    let empty = push(br#"{"op":"clear"}"#);
    assert!(empty["xDomain"].is_null() && empty["yDomain"].is_null());
    assert!(empty.get("direction").is_none());
}

#[test]
fn forecast_spacing_ignores_author_padding() {
    let source = json!({"version":4, "chart":"line", "plot":{"width":200,"height":80},
        "axes":{"x":{"extent":[-20,4]}}, "forecastSteps":2,
        "rows":[{"id":"a","x":2,"y":1},{"id":"b","x":4,"y":2},{"id":"c","x":6,"y":3}]});
    let scene: Value = serde_json::from_slice(&check_json(&source, Mode::Scene).unwrap()).unwrap();
    assert_eq!(scene["xDomain"], json!([-20.0, 10.0]));
}
