use semiotic4_static::{render, Mode, RowFeed};
use serde_json::{json, Value};

fn apply(feed: &mut RowFeed, input: Value) -> Value {
    serde_json::from_slice(
        &feed
            .push(&serde_json::to_vec(&input).unwrap(), Mode::Scene)
            .unwrap(),
    )
    .unwrap()
}
fn config() -> Value {
    json!({"version":4,"chart":"line","plot":{"width":320,"height":120},"rows":[]})
}
fn row(id: &str, x: f64, y: f64) -> Value {
    json!({"id":id,"x":x,"y":y})
}

#[test]
fn event_time_stable_ties_inclusive_boundary_and_explicit_flush_frontier() {
    for policy in ["drop", "keep"] {
        let mut spec = config();
        spec["eventTime"] = json!({"lateness":5,"latePolicy":policy});
        spec["rows"] = json!([
            row("later", 8., 3.),
            row("tie1", 3., 1.),
            row("tie2", 3., 2.)
        ]);
        let (mut feed, opened) =
            RowFeed::open(&serde_json::to_vec(&spec).unwrap(), Mode::Scene).unwrap();
        let state: Value = serde_json::from_slice(&opened).unwrap();
        assert_eq!(state["ingestion"]["held"], 1);
        assert_eq!(state["rows"][0]["id"], "tie1");
        assert_eq!(state["rows"][1]["id"], "tie2");
        assert_eq!(
            apply(&mut feed, json!({"op":"flush"}))["ingestion"]["releasedThrough"].as_f64(),
            Some(8.)
        );
        let after = apply(
            &mut feed,
            json!([row("late", 6., 7.), row("equal", 8., 9.)]),
        );
        assert_eq!(after["ingestion"]["lateCount"], 1);
        assert_eq!(
            after["rows"].as_array().unwrap().len(),
            if policy == "keep" { 4 } else { 3 }
        );
        let clean = apply(&mut feed, json!({"op":"clear"}));
        assert_eq!(
            clean["ingestion"],
            json!({"latestEventTime":null,"releasedThrough":null,"held":0,"lateCount":0})
        );
    }
}

#[test]
fn decimal_windows_keep_every_boundary_observation_and_one_id_per_interval() {
    let hop = 0.1_f64;
    let mut times = Vec::new();
    for index in -10..=10 {
        let edge = index as f64 * hop;
        times.extend([edge.next_down(), edge, edge.next_up()]);
    }
    times.extend([0.6, 0.7, 0.8, 0.6]);
    let samples: Vec<_> = times
        .iter()
        .enumerate()
        .map(|(i, &x)| row(&i.to_string(), x, i as f64))
        .collect();
    for (width, whole_hops) in [(hop, Some(1)), (0.2, Some(2)), (0.25, None)] {
        let mut spec = config();
        spec["aggregate"] = json!({"window":"hopping","size":width,"hop":hop,"stat":"count"});
        let (mut feed, _) =
            RowFeed::open(&serde_json::to_vec(&spec).unwrap(), Mode::Scene).unwrap();
        let mut actual = Value::Null;
        for batch in samples.chunks(7) {
            actual = apply(&mut feed, json!(batch));
        }
        let rows = actual["rows"].as_array().unwrap();
        // Enumerate grid cells, then scan the original timestamps in each cell.
        // This oracle never computes an observation's grid index.
        let expected: Vec<_> = (-16..=16)
            .filter_map(|index| {
                let start = index as f64 * hop;
                let end = whole_hops.map_or(start + width, |n| (index + n) as f64 * hop);
                let count = times.iter().filter(|&&t| start <= t && t < end).count();
                (count > 0).then_some((start, end, count))
            })
            .collect();
        assert_eq!(rows.len(), expected.len());
        for (row, (start, end, count)) in rows.iter().zip(expected) {
            assert_eq!(row["id"], format!("window:{start}"));
            assert_eq!(row["window"]["start"].as_f64(), Some(start));
            assert_eq!(row["window"]["end"].as_f64(), Some(end));
            assert_eq!(row["window"]["count"], count);
            assert_eq!(row["y"].as_f64(), Some(count as f64));
        }
    }
}

#[test]
fn an_unrepresentable_window_rolls_back_earlier_rows_in_the_same_push() {
    let mut spec = config();
    spec["aggregate"] = json!({"size":0.1,"stat":"count"});
    let (mut feed, _) = RowFeed::open(&serde_json::to_vec(&spec).unwrap(), Mode::Scene).unwrap();
    let initial = apply(&mut feed, json!([row("original", 0.6, 12.)]));
    assert_eq!(initial["rows"][0]["window"]["count"], 1);
    let bad = json!([row("valid", 0.6, 9.), row("too-far", 1e20, 7.)]);
    assert_eq!(
        feed.push(&serde_json::to_vec(&bad).unwrap(), Mode::Scene),
        Err("unrepresentableWindow")
    );
    let after = apply(&mut feed, json!([row("valid", 0.6, 9.)]));
    assert_eq!(after["rows"][0]["window"]["count"], 2);
    assert_eq!(
        after["rows"][0]["window"]["sampleRange"],
        json!({"minimum":9.0,"maximum":12.0})
    );
}

#[test]
fn time_windows_match_independent_enumeration_for_every_stat_and_batch_partition() {
    let input: Vec<_> = [
        (-3., -2.),
        (2., 10.),
        (5., -6.),
        (11., 9.),
        (0., 3.),
        (12., 2.),
        (9., 18.),
    ]
    .iter()
    .enumerate()
    .map(|(i, (t, v))| row(&i.to_string(), *t, *v))
    .collect();
    for hop in [4, 8] {
        for stat in ["mean", "min", "max", "sum", "count"] {
            let mut spec = config();
            spec["aggregate"] =
                json!({"window":"hopping","size":8,"hop":hop,"stat":stat,"retain":4});
            let (mut feed, _) =
                RowFeed::open(&serde_json::to_vec(&spec).unwrap(), Mode::Scene).unwrap();
            for chunk in input.chunks(2) {
                apply(&mut feed, json!(chunk));
            }
            let state = apply(&mut feed, json!({"op":"flush"}));
            spec["rows"] = json!(input);
            let direct: Value = serde_json::from_slice(
                &render(&serde_json::to_vec(&spec).unwrap(), Mode::Scene).unwrap(),
            )
            .unwrap();
            assert_eq!(state, direct);
            let expected: Vec<_> = (-4..=4)
                .map(|i| i * hop)
                .filter_map(|start| {
                    let values: Vec<_> = input
                        .iter()
                        .filter(|row| {
                            (start as f64..(start + 8) as f64).contains(&row["x"].as_f64().unwrap())
                        })
                        .map(|row| row["y"].as_f64().unwrap())
                        .collect();
                    if values.is_empty() {
                        return None;
                    }
                    let value = match stat {
                        "sum" => values.iter().sum(),
                        "mean" => values.iter().sum::<f64>() / values.len() as f64,
                        "count" => values.len() as f64,
                        "min" => values.iter().copied().fold(f64::INFINITY, f64::min),
                        _ => values.iter().copied().fold(f64::NEG_INFINITY, f64::max),
                    };
                    Some((start, value, values.len()))
                })
                .collect();
            let tail = &expected[expected.len().saturating_sub(4)..];
            assert_eq!(state["rows"].as_array().unwrap().len(), tail.len());
            for (out, (start, value, count)) in state["rows"].as_array().unwrap().iter().zip(tail) {
                assert_eq!(out["window"]["start"].as_f64(), Some(*start as f64));
                assert_eq!(out["window"]["count"], *count);
                assert!((out["y"].as_f64().unwrap() - value).abs() < 1e-12);
            }
        }
    }
}

#[test]
fn rejected_batch_restores_drained_rows_watermark_sums_and_evictions() {
    let mut spec = config();
    spec["eventTime"] = json!({"lateness":10});
    spec["aggregate"] = json!({"size":10,"stat":"sum","retain":2});
    spec["rows"] = json!([
        row("first", 1., 3.),
        row("second", 11., 2.),
        row("third", 21., 4.)
    ]);
    let spec = serde_json::to_vec(&spec).unwrap();
    let (mut feed, before) = RowFeed::open(&spec, Mode::Frame).unwrap();
    let (mut control, _) = RowFeed::open(&spec, Mode::Frame).unwrap();
    let original_evidence = serde_json::to_value(feed.semantic_frames().unwrap()).unwrap();
    let bad = json!([
        row("late", -2., 1.),
        row("d", 31., 1e308),
        row("e", 32., 1e308),
        row("f", 50., 4.)
    ]);
    let bad = serde_json::to_vec(&bad).unwrap();
    for _ in 0..2 {
        assert_eq!(feed.push(&bad, Mode::Frame), Err("windowSumOverflow"));
        assert_eq!(
            serde_json::to_value(feed.semantic_frames().unwrap()).unwrap(),
            original_evidence
        );
    }
    assert_eq!(feed.push(b"[]", Mode::Frame).unwrap(), before);
    // The failed push drained "third", evicted old windows, and changed the late counter.
    // Retry in the same windows with finite sums, then drain the remaining held observation.
    let retry = json!([row("d", 31., 3.), row("e", 32., -1.), row("f", 50., 4.)]);
    let retry = serde_json::to_vec(&retry).unwrap();
    let recovered = feed.push(&retry, Mode::Frame).unwrap();
    assert_eq!(recovered, control.push(&retry, Mode::Frame).unwrap());
    let recovered: Value = serde_json::from_slice(&recovered).unwrap();
    assert_eq!(
        recovered["scene"]["ingestion"],
        json!({"latestEventTime":50.,"releasedThrough":32.,"lateCount":0,"held":1})
    );
    assert_eq!(recovered["scene"]["rows"][0]["id"], "window:20");
    assert_eq!(recovered["scene"]["rows"][0]["y"], 4.);
    assert_eq!(recovered["scene"]["rows"][1]["y"], 2.);
    let flush = br#"{"op":"flush"}"#;
    assert_eq!(
        feed.push(flush, Mode::Frame).unwrap(),
        control.push(flush, Mode::Frame).unwrap()
    );
}

#[test]
fn an_id_drained_during_a_batch_is_still_checked_against_later_arrivals() {
    let mut spec = config();
    spec["capacity"] = json!(3);
    spec["eventTime"] = json!({"lateness":5});
    spec["rows"] = json!([row("visible", 0., 1.), row("held", 10., 2.)]);
    let spec = serde_json::to_vec(&spec).unwrap();
    let (mut feed, _) = RowFeed::open(&spec, Mode::Scene).unwrap();
    let (mut control, _) = RowFeed::open(&spec, Mode::Scene).unwrap();
    let bad = json!([row("jump", 20., 3.), row("held", 20., 4.)]);
    assert_eq!(
        feed.push(&serde_json::to_vec(&bad).unwrap(), Mode::Scene),
        Err("duplicateId")
    );
    let corrected = json!([row("jump", 20., 3.), row("unique", 20., 4.)]);
    assert_eq!(
        apply(&mut feed, corrected.clone()),
        apply(&mut control, corrected)
    );
    let flushed = apply(&mut feed, json!({"op":"flush"}));
    assert_eq!(flushed, apply(&mut control, json!({"op":"flush"})));
    assert_eq!(flushed["navigation"], json!(["held", "jump", "unique"]));
}

#[test]
fn an_oversized_frame_restores_evicted_rows_held_ids_and_frame_evidence() {
    let mut spec = config();
    spec["capacity"] = json!(12_000);
    spec["eventTime"] = json!({"lateness":5});
    spec["rows"] = json!([row("visible", 0., 1.), row("held", 10., 2.)]);
    let spec = serde_json::to_vec(&spec).unwrap();
    let (mut feed, _) = RowFeed::open(&spec, Mode::Frame).unwrap();
    let (mut control, _) = RowFeed::open(&spec, Mode::Frame).unwrap();
    let evidence = serde_json::to_value(control.semantic_frames().unwrap()).unwrap();
    // The final reading drains every long ID; the escaped SVG exceeds the output
    // limit after the retained row was evicted and the pending "held" row drained.
    let prefix = "&".repeat(240);
    let mut bad: Vec<_> = (0..12_000)
        .map(|i| row(&format!("{prefix}{i}"), 20., 1.))
        .collect();
    bad.push(row("fence", 40., 4.));
    let bad = serde_json::to_vec(&bad).unwrap();
    assert_eq!(feed.push(&bad, Mode::Frame), Err("outputTooLarge"));
    assert_eq!(
        serde_json::to_value(feed.semantic_frames().unwrap()).unwrap(),
        evidence
    );

    let duplicate = serde_json::to_vec(&json!([row("held", 11., 9.)])).unwrap();
    assert_eq!(feed.push(&duplicate, Mode::Frame), Err("duplicateId"));
    let retry = serde_json::to_vec(&json!([row("fence", 11., 3.)])).unwrap();
    assert_eq!(
        feed.push(&retry, Mode::Frame).unwrap(),
        control.push(&retry, Mode::Frame).unwrap()
    );
    let flush = br#"{"op":"flush"}"#;
    let final_frame = feed.push(flush, Mode::Frame).unwrap();
    assert_eq!(final_frame, control.push(flush, Mode::Frame).unwrap());
    let frame: Value = serde_json::from_slice(&final_frame).unwrap();
    assert_eq!(
        frame["scene"]["navigation"],
        json!(["visible", "held", "fence"])
    );
    assert_ne!(
        serde_json::to_value(feed.semantic_frames().unwrap()).unwrap(),
        evidence
    );
}

#[test]
fn a_row_limit_after_ingestion_restores_the_original_release_frontier() {
    let mut spec = config();
    spec["eventTime"] = json!({"lateness":5});
    spec["rows"] = json!([row("visible", 0., 1.), row("held", 10., 2.)]);
    let spec = serde_json::to_vec(&spec).unwrap();
    let (mut feed, before) = RowFeed::open(&spec, Mode::Scene).unwrap();
    // Exactly 50,000 input rows pass the per-batch limit. The jump releases
    // "held", so the combined collection exceeds the retained-row limit.
    let mut bad = vec![row("jump", 20., 1.)];
    bad.extend((1..50_000).map(|i| json!({"id":i.to_string(),"x":null,"y":1})));
    assert_eq!(
        feed.push(&serde_json::to_vec(&bad).unwrap(), Mode::Scene),
        Err("tooManyRows")
    );
    assert_eq!(feed.push(b"[]", Mode::Scene).unwrap(), before);
    let flushed = apply(&mut feed, json!({"op":"flush"}));
    assert_eq!(flushed["navigation"], json!(["visible", "held"]));
    assert_eq!(flushed["ingestion"]["releasedThrough"], 10.);
}

#[test]
fn unsupported_options_and_invalid_fanout_fail_at_open() {
    for options in [
        json!({"window":"session","size":10}),
        json!({"size":0}),
        json!({"size":1,"band":"stddev"}),
        json!({"window":"hopping","size":1001,"hop":1}),
        json!({"size":3,"stat":"distinct"}),
    ] {
        let mut spec = config();
        spec["aggregate"] = options;
        assert!(RowFeed::open(&serde_json::to_vec(&spec).unwrap(), Mode::Scene).is_err());
    }
}

#[test]
fn windows_name_the_observations_they_counted_in_every_partition() {
    // Arrival order, with late, tied and missing readings.
    let times = [3, 9, 1, 12, 9, 14, 2, 21, 16, 25, 19, 33, 31, 40, 8, 47];
    let input: Vec<Value> = times
        .iter()
        .enumerate()
        .map(|(i, &x)| {
            let y = if i % 7 == 4 {
                Value::Null
            } else {
                json!(i * i % 11)
            };
            json!({"id":format!("s{i}"),"x":x,"y":y})
        })
        .collect();
    for (hop, retain) in [(10, 50), (5, 50), (10, 2), (5, 3)] {
        for policy in ["drop", "keep"] {
            let mut frames = Vec::new();
            for size in [1, 3, input.len()] {
                let mut spec = config();
                spec["eventTime"] = json!({"lateness":6,"latePolicy":policy});
                spec["aggregate"] = json!({"window":"hopping","size":10,"hop":hop,"stat":"sum","retain":retain,"contributors":true});
                let (mut feed, _) =
                    RowFeed::open(&serde_json::to_vec(&spec).unwrap(), Mode::Scene).unwrap();
                let mut plain = spec.clone();
                plain["aggregate"]["contributors"] = json!(false);
                let (mut bare, _) =
                    RowFeed::open(&serde_json::to_vec(&plain).unwrap(), Mode::Scene).unwrap();
                for batch in input.chunks(size) {
                    let mut named = apply(&mut feed, json!(batch));
                    check_sources(&named, &input);
                    for row in named["rows"].as_array_mut().unwrap() {
                        row["window"].as_object_mut().unwrap().remove("sourceIds");
                    }
                    assert_eq!(named, apply(&mut bare, json!(batch)));
                }
                let last = apply(&mut feed, json!({"op":"flush"}));
                check_sources(&last, &input);
                frames.push(last);
            }
            assert_eq!(frames[0], frames[1]);
            assert_eq!(frames[1], frames[2]);
        }
    }
}

/// Each window's total comes from the readings it names, which fall inside it.
fn check_sources(scene: &Value, input: &[Value]) {
    for row in scene["rows"].as_array().unwrap() {
        let window = &row["window"];
        let ids = window["sourceIds"].as_array().unwrap();
        assert_eq!(ids.len() as u64, window["count"].as_u64().unwrap());
        let mut total = 0.;
        for id in ids {
            let source = input.iter().find(|row| row["id"] == *id).unwrap();
            let x = source["x"].as_f64().unwrap();
            assert!(window["start"].as_f64().unwrap() <= x && x < window["end"].as_f64().unwrap());
            total += source["y"].as_f64().unwrap();
        }
        assert_eq!(row["y"].as_f64(), Some(total));
    }
}

#[test]
fn contributors_need_distinct_ids_and_survive_a_refused_push() {
    let mut spec = config();
    spec["eventTime"] = json!({"lateness":5});
    spec["aggregate"] = json!({"size":10,"stat":"sum","contributors":true});
    let open = |spec: &Value| RowFeed::open(&serde_json::to_vec(spec).unwrap(), Mode::Scene);
    let (mut feed, _) = open(&spec).unwrap();
    let before = apply(
        &mut feed,
        json!([row("a", 1., 1.), row("b", 12., 2.), row("c", 14., 3.)]),
    );
    assert_eq!(before["rows"][0]["window"]["sourceIds"], json!(["a"]));
    // One ID is already counted, one is still held, and one is repeated in the push.
    for bad in [
        json!([row("new", 30., 1.), row("a", 31., 1.)]),
        json!([row("new", 13., 1.), row("c", 15., 1.)]),
        json!([row("new", 30., 1.), row("new", 31., 1.)]),
    ] {
        assert_eq!(
            feed.push(&serde_json::to_vec(&bad).unwrap(), Mode::Scene),
            Err("duplicateId")
        );
    }
    let after = apply(&mut feed, json!([row("d", 30., 4.)]));
    assert_eq!(after["rows"][0]["window"]["sourceIds"], json!(["a"]));
    assert_eq!(after["rows"][1]["window"]["sourceIds"], json!(["b", "c"]));
    // A retry of a counted reading is refused even though it would now be dropped as late.
    let retry = serde_json::to_vec(&json!([row("a", 1., 1.)])).unwrap();
    assert_eq!(feed.push(&retry, Mode::Scene), Err("duplicateId"));
    // A reading seen for the first time, and too late to count, is dropped and counted as late.
    let late = apply(&mut feed, json!([row("z", 2., 1.)]));
    assert_eq!(late["ingestion"]["lateCount"], 1);
    assert_eq!(late["rows"][0]["window"]["sourceIds"], json!(["a"]));
    let clean = apply(&mut feed, json!({"op":"clear"}));
    assert_eq!(clean["rows"], json!([]));
    let again = apply(&mut feed, json!([row("a", 1., 5.), row("e", 20., 1.)]));
    assert_eq!(again["rows"][0]["window"]["sourceIds"], json!(["a"]));

    // Without event time, duplicates are found just the same.
    spec.as_object_mut().unwrap().remove("eventTime");
    let (mut feed, _) = open(&spec).unwrap();
    apply(&mut feed, json!([row("a", 1., 1.)]));
    let bad = serde_json::to_vec(&json!([row("a", 40., 1.)])).unwrap();
    assert_eq!(feed.push(&bad, Mode::Scene), Err("duplicateId"));

    // Overlapping windows name a reading more than once, which counts toward the limit.
    let rows: Vec<Value> = (0..5_100)
        .map(|i| row(&format!("r{i}"), i as f64 / 1e4, 1.))
        .collect();
    spec["aggregate"] =
        json!({"window":"hopping","size":10,"hop":1,"stat":"count","contributors":true});
    spec["rows"] = json!(rows[..5_000]);
    let (mut feed, _) = open(&spec).unwrap();
    let more = serde_json::to_vec(&json!(rows[5_000..])).unwrap();
    assert_eq!(feed.push(&more, Mode::Scene), Err("tooManyContributors"));
    spec["rows"] = json!(rows);
    assert_eq!(open(&spec).err(), Some("tooManyContributors"));
}

#[test]
fn named_windows_share_time_but_never_values_gaps_or_ids() {
    let mut spec = config();
    spec["series"] = json!(["B", "A"]);
    spec["eventTime"] = json!({"lateness":2,"latePolicy":"keep"});
    spec["aggregate"] = json!({"size":10,"stat":"sum","contributors":true,"retain":3});
    spec["capacity"] = json!(4);
    let a = |id: &str, x, y| json!({"id":id,"series":"A","x":x,"y":y});
    let b = |id: &str, x, y| json!({"id":id,"series":"B","x":x,"y":y});
    let (mut feed, _) = RowFeed::open(&serde_json::to_vec(&spec).unwrap(), Mode::Scene).unwrap();
    apply(
        &mut feed,
        json!([a("a", 2, 10), b("b", 1, 3), a("c", 4, 0), b("d", 11, 9)]),
    );
    let state = apply(
        &mut feed,
        json!([a("back",3,-1),{"id":"gap","series":"A","x":11,"y":null},b("e",21,8)]),
    );
    assert_eq!(state["ingestion"]["lateCount"], 1);
    assert_eq!(state["ingestion"]["held"], 1);
    assert_eq!(state["rows"][0]["y"], 3.0);
    assert_eq!(
        state["rows"][2]["window"]["sourceIds"],
        json!(["a", "c", "back"])
    );
    assert_eq!(state["rows"][2]["y"], 9.0);
    assert_eq!(state["rows"][3]["y"], Value::Null);
    assert!(state["rows"][3].get("window").is_none());
    assert_eq!(
        feed.push(
            &serde_json::to_vec(&json!([a("f", 31, 2), b("a", 32, 3)])).unwrap(),
            Mode::Scene
        )
        .err(),
        Some("duplicateId")
    );
    assert_eq!(apply(&mut feed, json!([])), state);
    let tail = apply(&mut feed, json!({"op":"flush"}));
    assert_eq!(tail["rows"].as_array().unwrap().len(), 3);
    let late = apply(&mut feed, json!([a("lost", 5, 19)]));
    assert_eq!(late["rows"], tail["rows"]);
    assert_eq!(late["ingestion"]["lateCount"], 2);
    assert_eq!(apply(&mut feed, json!({"op":"clear"}))["rows"], json!([]));
}

#[test]
fn hopping_members_are_independent_of_series_order_and_push_boundaries() {
    let mut spec = config();
    spec["series"] = json!(["West", "East"]);
    spec["eventTime"] = json!({"lateness":3,"latePolicy":"keep"});
    spec["aggregate"] =
        json!({"window":"hopping","size":10,"hop":5,"stat":"sum","contributors":true,"retain":2});
    let inputs = [
        json!({"id":"a","series":"East","x":5,"y":1}),
        json!({"id":"b","series":"West","x":5,"y":3}),
        json!({"id":"c","series":"East","x":10,"y":4}),
        json!({"id":"d","series":"West","x":10,"y":0}),
        json!({"id":"late","series":"West","x":6,"y":2}),
    ];
    for size in 1..=inputs.len() {
        let (mut feed, _) =
            RowFeed::open(&serde_json::to_vec(&spec).unwrap(), Mode::Scene).unwrap();
        for batch in inputs.chunks(size) {
            apply(&mut feed, json!(batch));
        }
        let scene = apply(&mut feed, json!({"op":"flush"}));
        let rows = scene["rows"].as_array().unwrap();
        assert_eq!(rows.len(), 4);
        for (id, value, members) in [
            ("window:5:West", 5., json!(["b", "late", "d"])),
            ("window:10:West", 0., json!(["d"])),
            ("window:5:East", 5., json!(["a", "c"])),
            ("window:10:East", 4., json!(["c"])),
        ] {
            let row = rows.iter().find(|row| row["id"] == id).unwrap();
            assert_eq!(row["y"], value);
            assert_eq!(row["window"]["sourceIds"], members);
        }
    }
    spec["capacity"] = json!(1);
    assert_eq!(
        RowFeed::open(&serde_json::to_vec(&spec).unwrap(), Mode::Scene).err(),
        Some("invalidSeries")
    );
}
