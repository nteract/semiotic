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
    json!({"version":3,"chart":"line","plot":{"width":320,"height":120},"rows":[]})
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
    let (mut feed, before) =
        RowFeed::open(&serde_json::to_vec(&spec).unwrap(), Mode::Scene).unwrap();
    let bad = json!([
        row("d", 31., 1e308),
        row("e", 32., 1e308),
        row("f", 50., 4.)
    ]);
    assert_eq!(
        feed.push(&serde_json::to_vec(&bad).unwrap(), Mode::Scene),
        Err("windowSumOverflow")
    );
    assert_eq!(feed.push(b"[]", Mode::Scene).unwrap(), before);
    let after = apply(&mut feed, json!({"op":"flush"}));
    assert_eq!(after["rows"][1]["id"], "window:20");
    assert_eq!(after["rows"][1]["y"].as_f64(), Some(4.));
    assert_eq!(after["ingestion"]["held"], 0);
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
