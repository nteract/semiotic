use semiotic4_static::{semantic, Mode, RowFeed};
use serde_json::{json, Value};

fn json(bytes: &[u8]) -> Value {
    serde_json::from_slice(bytes).unwrap()
}

#[test]
fn observation_pages_join_the_painted_scene_and_respect_rollback() {
    let request = json!({"version":4,"chart":"line","plot":{"width":200,"height":100},"capacity":4,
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
    let request = json!({"version":4,"chart":"line","plot":{"width":200,"height":100},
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
    let mut input = json!({"version":4,"chart":"bar","plot":{"width":200,"height":100},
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
            json!({"version":4,"chart":chart,"plot":{"width":300,"height":150},"rows":rows});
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
    let request = json!({"version":4,"chart":"line","plot":{"width":180,"height":96},
        "axes":{"x":{"extent":[0,180]}},"direction":true,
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

#[test]
fn rank_is_shared_by_the_picture_and_table_but_never_controls_eviction() {
    let mut req = json!({"version":4,"chart":"bar","orientation":"horizontal",
        "plot":{"width":200,"height":150},"capacity":5,"axes":{"x":{"extent":[-10,10]}},
        "styleRules":[{"when":{"field":"id","eq":"loss"},"style":{"dataState":"pending"}}],
        "rows":[{"id":"old","category":"Old","value":2},{"id":"na","category":"Unknown"},
            {"id":"zero","category":"Flat","value":0},{"id":"loss","category":"West","value":-7},
            {"id":"tie","category":"East","value":7}]});
    for (sort, order) in [
        ("value-desc", ["tie", "old", "zero", "loss"]),
        ("value-asc", ["loss", "zero", "old", "tie"]),
        ("magnitude-desc", ["loss", "tie", "old", "zero"]),
        ("magnitude-asc", ["zero", "old", "loss", "tie"]),
    ] {
        req["sort"] = json!(sort);
        let (mut feed, frame) =
            RowFeed::open(&serde_json::to_vec(&req).unwrap(), Mode::Frame).unwrap();
        let rendered = json(&frame);
        let scene = &rendered["scene"];
        assert_eq!(scene["navigation"], json!(order));
        assert_eq!(scene["categories"][4], "Unknown");
        assert_eq!(scene["ticks"]["y"][0]["label"], scene["categories"][0]);
        assert_eq!(scene["xDomain"], json!([-10.0, 10.0]));
        assert_eq!(scene["yDomain"], Value::Null);
        assert_eq!(scene["baseline"], 100.0);
        assert_eq!(scene["dataStates"], json!({"loss":"pending"}));
        let svg = rendered["svg"].as_str().unwrap();
        assert!(svg.contains(r#"data-layer="baseline" d="M100.0 0V150.0""#));
        let page = json(&feed.semantic_page(0, 5).unwrap());
        assert_eq!(page["table"]["columns"], json!(["Category", "Value"]));
        for (i, id) in order.iter().enumerate() {
            let row = &page["table"]["rows"][i];
            let mark = &scene["bars"][i];
            assert_eq!(&scene["rows"][i]["id"], id);
            assert_eq!(&row["id"], id);
            assert_eq!(&mark["id"], id);
            assert_eq!(row["cells"][0], mark["category"]);
            assert_eq!(row["cells"][1], mark["value"]);
            assert_eq!(row["shape"]["y"], mark["y"]);
            if *id == "zero" {
                assert_eq!(mark["width"], 0.0);
                assert_eq!(row["shape"]["width"], 1.0);
                assert_eq!(row["shape"]["x"], 99.5);
            } else {
                assert_eq!(mark["x"], if *id == "loss" { 30.0 } else { 100.0 });
            }
        }
        assert_eq!(page["table"]["rows"][4]["missing"], json!(["value"]));
        assert!(feed
            .push(
                br#"[{"id":"bad","category":"East","value":1}]"#,
                Mode::Frame
            )
            .is_err());
        assert_eq!(page, json(&feed.semantic_page(0, 5).unwrap()));
        let next = json(
            &feed
                .push(
                    br#"[{"id":"new","category":"New","value":10}]"#,
                    Mode::Frame,
                )
                .unwrap(),
        );
        assert_eq!(next["scene"]["rows"][4]["id"], "na");
        assert_eq!(next["scene"]["lastRetainedId"], "new");
        assert!(!next["scene"]["navigation"]
            .as_array()
            .unwrap()
            .contains(&json!("old")));
        assert_eq!(
            json(&feed.semantic_page(0, 1).unwrap())["table"]["rows"][0]["id"],
            next["scene"]["navigation"][0]
        );
    }
}

#[test]
fn sort_by_x_places_gaps_and_late_readings_and_reports_the_displayed_step() {
    let request = json!({"version":4,"chart":"line","sort":"x","direction":true,"capacity":6,
        "plot":{"width":240,"height":180},"rows":[
            {"id":"last","x":4,"y":1},{"id":"a","x":2,"y":2},{"id":"b","x":2,"y":3},
            {"id":"gap","x":3},{"id":"d","x":1,"y":2},{"id":"c","x":0,"y":0}]});
    let (mut feed, frame) =
        RowFeed::open(&serde_json::to_vec(&request).unwrap(), Mode::Frame).unwrap();
    let scene = &json(&frame)["scene"];
    assert_eq!(scene["navigation"], json!(["c", "d", "a", "b", "last"]));
    assert_eq!(scene["segments"][0].as_array().unwrap().len(), 4);
    assert_eq!(scene["segments"][1].as_array().unwrap().len(), 1);
    assert_eq!(scene["lastRetainedId"], "c");
    // One reading follows the gap, so the path ends without a step to point along.
    assert_eq!(scene["direction"], json!(null));
    let page = json(&feed.semantic_page(3, 3).unwrap());
    assert_eq!(page["table"]["rows"][0]["id"], "b");
    assert_eq!(page["table"]["rows"][1]["missing"], json!(["y"]));
    assert_eq!(page["table"]["rows"][2]["id"], "last");
    let next = json(
        &feed
            .push(br#"[{"id":"new","x":-1,"y":5}]"#, Mode::Frame)
            .unwrap(),
    );
    assert_eq!(
        next["scene"]["navigation"],
        json!(["new", "c", "d", "a", "b"])
    );
    assert_eq!(next["scene"]["direction"], json!(null));
    let next = json(
        &feed
            .push(
                br#"[{"id":"tail","x":6,"y":4},{"id":"end","x":5,"y":2}]"#,
                Mode::Frame,
            )
            .unwrap(),
    );
    assert_eq!(next["scene"]["direction"]["from"], "end");
    assert_eq!(next["scene"]["direction"]["to"], "tail");
    // A row with no x cannot be placed in time, so it still divides the sort.
    let mut undated = request;
    undated["rows"][3] = json!({"id":"gap","y":3});
    undated.as_object_mut().unwrap().remove("direction");
    let (_, frame) = RowFeed::open(&serde_json::to_vec(&undated).unwrap(), Mode::Frame).unwrap();
    assert_eq!(
        json(&frame)["scene"]["navigation"],
        json!(["a", "b", "last", "c", "d"])
    );
}

#[test]
fn reject_conflicting_sort_and_axis_options_even_without_marks() {
    for (chart, options) in [
        ("line", json!({"sort":"value-desc"})),
        ("line", json!({"orientation":"horizontal"})),
        ("bar", json!({"sort":"x"})),
        ("bar", json!({"sort":null})),
        (
            "bar",
            json!({"orientation":"horizontal","axes":{"y":{"extent":[0,2]}}}),
        ),
        (
            "bar",
            json!({"orientation":"vertical","axes":{"x":{"extent":[0,2]}}}),
        ),
    ] {
        let mut req = options;
        req["version"] = json!(4);
        req["chart"] = json!(chart);
        req["plot"] = json!({"width":100,"height":100});
        req["rows"] = json!([]);
        assert!(RowFeed::open(&serde_json::to_vec(&req).unwrap(), Mode::Frame).is_err());
    }
}

#[test]
fn named_series_keep_their_own_breaks_and_raw_arrival_window() {
    let mut request = json!({"version":4,"chart":"line","plot":{"width":300,"height":150},
        "capacity":6,"sort":"x","series":["South","North"],
        "rows":[{"id":"n","series":"North","x":2,"y":6},
                {"id":"s","series":"South","x":4,"y":1},
                {"id":"gap","series":"North","x":3},
                {"id":"late","series":"South","x":1,"y":4},
                {"id":"new","series":"North","x":1,"y":3}]});
    let open = |r: &Value| RowFeed::open(&serde_json::to_vec(r).unwrap(), Mode::Frame);
    let (mut feed, bytes) = open(&request).unwrap();
    let paths = |frame: &[u8]| {
        json(frame)["scene"]["segments"]
            .as_array()
            .unwrap()
            .iter()
            .map(|segment| {
                segment
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|p| p["id"].clone())
                    .collect::<Vec<_>>()
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(json!(paths(&bytes)), json!([["late", "s"], ["new", "n"]]));
    let before = json(&feed.semantic_page(0, 6).unwrap());
    assert_eq!(before["table"]["rows"][4]["details"]["category"], "North");
    assert_eq!(before["table"]["rows"][4]["missing"], json!(["y"]));
    assert!(feed
        .push(
            br#"[{"id":"bad","x":0,"y":1,"series":"West"}]"#,
            Mode::Frame
        )
        .is_err());
    assert_eq!(before, json(&feed.semantic_page(0, 6).unwrap()));
    let frame = feed.push(br#"[{"id":"tie","x":1,"y":5,"series":"South"},{"id":"end","x":5,"y":4,"series":"South"}]"#, Mode::Frame).unwrap();
    assert_eq!(
        json!(paths(&frame)),
        json!([["late", "tie", "s", "end"], ["new"]])
    );
    assert_eq!(json(&frame)["scene"]["lastRetainedId"], "end");
    for patch in [
        json!({"series":[]}),
        json!({"series":["North","North"]}),
        json!({"direction":true}),
        json!({"forecastSteps":3}),
    ] {
        let mut bad = request.clone();
        bad.as_object_mut()
            .unwrap()
            .extend(patch.as_object().unwrap().clone());
        assert!(open(&bad).is_err());
    }
    request["capacity"] = json!(1);
    request["rows"][0]["series"] = json!("unknown");
    assert!(
        open(&request).is_err(),
        "unknown keys must fail even on initial eviction"
    );
}

#[test]
fn fixed_labels_follow_drawn_ids_and_real_coordinates_in_frames_and_evidence() {
    use semiotic4_static::render;
    let label = |id: &str, text: &str, mut anchor: Value| {
        anchor["type"] = json!("label");
        anchor["id"] = json!(id);
        anchor["label"] = json!(text);
        anchor["placement"] = json!("fixed");
        anchor["noWrap"] = json!(true);
        anchor["dx"] = json!(-70);
        anchor["dy"] = json!(8);
        anchor
    };
    let mut request = json!({
        "version":4, "chart":"line", "sort":"x", "plot":{"width":240,"height":120},
        "rows":[{"id":"b","x":2,"y":7},{"id":"a","x":0,"y":3},{"id":"gap","x":1}],
        "annotations":[label("by-id","A & <B>",json!({"pointId":"b"})),
                       label("by-xy","Center",json!({"x":1,"y":5})),
                       label("gap-label","Gap note",json!({"pointId":"gap"})),
                       label("missing","Absent",json!({"pointId":"no"})),
                       label("outside","Outside",json!({"x":-1,"y":4}))]
    });
    let bytes = serde_json::to_vec(&request).unwrap();
    let frame = json(&render(&bytes, Mode::Frame).unwrap());
    let notes = &frame["scene"]["annotations"];
    assert_eq!(notes.as_array().unwrap().len(), 2);
    assert_eq!(notes[0]["pointId"], "b");
    assert_eq!(notes[0]["left"], 170.);
    assert_eq!(notes[0]["top"], 8.);
    assert_eq!(notes[1]["x"], 120.);
    assert_eq!(notes[1]["y"], 60.);
    let svg = frame["svg"].as_str().unwrap();
    assert!(svg.contains(">A &amp; &lt;B&gt;</text>"));
    assert!(svg.contains("data-annotation-arrow"));
    assert!(!svg.contains("Gap note") && !svg.contains("Absent") && !svg.contains("Outside"));
    assert_eq!(render(&bytes, Mode::Svg).unwrap(), svg.as_bytes());
    let evidence = json(&semantic::render(&bytes, 0, 1, true).unwrap());
    assert_eq!(evidence["svg"], svg);
    assert_eq!(evidence["evidence"]["annotationCount"], 2);
    let (mut owner, _) = RowFeed::open(&bytes, Mode::Frame).unwrap();
    assert_eq!(
        json(&owner.semantic_page(1, 1).unwrap())["evidence"]["annotationCount"],
        2
    );
    let next = json(
        &owner
            .push(br#"[{"id":"c","x":4,"y":11}]"#, Mode::Frame)
            .unwrap(),
    );
    assert_eq!(next["scene"]["annotations"][0]["x"], 120.);
    assert_eq!(next["scene"]["annotations"][0]["y"], 60.);
    for bad in [
        json!({"pointId":"b","x":1,"y":4}),
        json!({"x":1}),
        json!({"category":"A","value":7}),
    ] {
        request["annotations"] = json!([label("bad", "Ambiguous", bad)]);
        assert_eq!(
            render(&serde_json::to_vec(&request).unwrap(), Mode::Frame),
            Err("invalidAnnotation")
        );
    }
    for annotations in [json!([]), request["annotations"].clone()] {
        let connected = json!({"version":4, "chart":"connected-scatterplot",
            "plot":request["plot"], "rows":[], "annotations":annotations});
        assert_eq!(
            semantic::connected(
                &serde_json::to_vec(&connected).unwrap(),
                semantic::rect::Output::Evidence
            ),
            Err("invalidConnectedRequest")
        );
    }
    let note = label("one", "Duplicated", json!({"pointId":"b"}));
    request["annotations"] = json!([note, note]);
    assert_eq!(
        render(&serde_json::to_vec(&request).unwrap(), Mode::Svg),
        Err("invalidAnnotation")
    );
}

#[test]
fn fixed_bar_labels_keep_category_and_signed_endpoint_after_ranking() {
    let mut request = json!({
        "version":4, "chart":"bar", "sort":"value-desc", "plot":{"width":240,"height":120},
        "rows":[{"id":"loss","category":"West","value":-2},{"id":"gain","category":"East","value":6}],
        "annotations":[
          {"id":"a","label":"Loss","pointId":"loss","type":"label","placement":"fixed","noWrap":true},
          {"id":"b","label":"Control","category":"West","value":-2,"type":"label","placement":"fixed","noWrap":true}
        ]
    });
    for (orientation, x, y) in [("vertical", 180., 120.), ("horizontal", 0., 90.)] {
        request["orientation"] = json!(orientation);
        let frame = json(
            &semiotic4_static::render(&serde_json::to_vec(&request).unwrap(), Mode::Frame).unwrap(),
        );
        for note in frame["scene"]["annotations"].as_array().unwrap() {
            assert_eq!(note["x"], x);
            assert_eq!(note["y"], y);
        }
    }
}

#[test]
fn portable_notes_choose_clear_sides_and_leave_with_their_subject() {
    let mut request = json!({
      "version":4,"chart":"line","plot":{"width":240,"height":140},"capacity":3,
      "rows":[{"id":"a","x":0,"y":1},{"id":"b","x":1,"y":3},{"id":"c","x":2,"y":5}],
      "annotations":[
        {"id":"first","type":"callout-circle","pointId":"a","label":"Low","radius":6,"noWrap":true},
        {"id":"last","type":"callout-rect","pointId":"c","label":"High","width":8,"height":9,"noWrap":true},
        {"id":"fixed","type":"label","pointId":"b","label":"Fixed","placement":"fixed","dx":4,"dy":-28,"noWrap":true},
        {"id":"auto","type":"text","pointId":"b","label":"Center","priority":"high","placement":"auto","noWrap":true}
      ]
    });
    let bytes = serde_json::to_vec(&request).unwrap();
    let (mut feed, raw) = RowFeed::open(&bytes, Mode::Frame).unwrap();
    let frame = json(&raw);
    let notes = frame["scene"]["annotations"].as_array().unwrap();
    assert_eq!(notes.len(), 4);
    assert_eq!(notes[0]["side"], "ne");
    assert_eq!(notes[1]["side"], "sw");
    assert_eq!(notes[2]["side"], "fixed");
    assert_ne!(notes[3]["side"], "ne");
    for note in notes {
        let x = note["left"].as_f64().unwrap();
        let y = note["top"].as_f64().unwrap();
        assert!(x >= 0. && x + note["width"].as_f64().unwrap() <= 240.);
        assert!((0.0..=116.).contains(&y));
    }
    let svg = frame["svg"].as_str().unwrap();
    assert!(
        svg.contains("<circle data-annotation-subject")
            && svg.contains("<rect data-annotation-subject")
    );
    let mut dark = request.clone();
    dark["theme"] = json!("semiotic-dark");
    let dark =
        json(&semiotic4_static::render(&serde_json::to_vec(&dark).unwrap(), Mode::Frame).unwrap());
    let ink = dark["scene"]["theme"]["colors"]["text"].as_str().unwrap();
    assert!(dark["svg"].as_str().unwrap().contains(&format!(
        r#"data-annotation-subject="" fill="none" stroke="{ink}""#
    )));
    // The circle touches the box. A leader to its center would hide the mark.
    assert_eq!(svg.matches("data-annotation-leader").count(), 2);
    let evidence = json(&semantic::render(&bytes, 0, 3, true).unwrap());
    assert_eq!(evidence["svg"], svg);
    assert_eq!(evidence["evidence"]["annotationCount"], 4);
    let changed = json(
        &feed
            .push(br#"[{"id":"d","x":3,"y":0}]"#, Mode::Frame)
            .unwrap(),
    );
    assert_eq!(changed["scene"]["annotations"].as_array().unwrap().len(), 3);
    assert!(!changed["svg"].as_str().unwrap().contains("Low"));
    assert_eq!(
        json(&feed.semantic_page(0, 3).unwrap())["evidence"]["annotationCount"],
        3
    );
    for bad in [
        json!({"radius":-1}),
        json!({"width":15}),
        json!({"priority":"top"}),
        json!({"noWrap":false}),
        json!({"type":"widget"}),
        json!({"placement":"somewhere"}),
    ] {
        let mut invalid = request.clone();
        invalid["annotations"][0]
            .as_object_mut()
            .unwrap()
            .extend(bad.as_object().unwrap().clone());
        assert_eq!(
            semiotic4_static::render(&serde_json::to_vec(&invalid).unwrap(), Mode::Svg),
            Err("invalidAnnotation")
        );
    }
    request["chart"] = json!("bar");
    request["orientation"] = json!("horizontal");
    request["rows"] =
        json!([{"id":"a","category":"Loss","value":-10},{"id":"c","category":"Gain","value":5}]);
    let bar = json(
        &semiotic4_static::render(&serde_json::to_vec(&request).unwrap(), Mode::Frame).unwrap(),
    );
    let notes = bar["scene"]["annotations"].as_array().unwrap();
    assert_eq!(notes.len(), 2);
    assert_eq!(notes[0]["x"], 0.);
    assert_eq!(notes[1]["x"], 240.);
    assert!(notes[0]["left"].as_f64().unwrap() > 0. && notes[1]["left"].as_f64().unwrap() < 240.);
}
