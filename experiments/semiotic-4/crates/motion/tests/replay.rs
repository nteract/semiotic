use semiotic_motion::Motion;
use serde_json::{json, Value};

fn run(owner: &mut Motion, v: Value) -> Value {
    serde_json::to_value(owner.command(&serde_json::to_vec(&v).unwrap()).unwrap()).unwrap()
}
fn open(config: Value, marks: Value) -> Motion {
    let mut m = Motion::default();
    run(
        &mut m,
        json!({"op":"open","animation":config,"now":0,"marks":marks}),
    );
    m
}
fn point(id: &str, x: f64) -> Value {
    json!({"id":id,"x":x,"y":0,"fingerprint":x.to_string()})
}
fn sample(m: &mut Motion, t: f64) -> Value {
    run(m, json!({"op":"sample","now":t}))
}
fn edit(m: &mut Motion, t: f64, marks: Value) -> Value {
    run(m, json!({"op":"commit","now":t,"marks":marks}))
}
fn effects(f: &Value) -> &Vec<Value> {
    f["marks"].as_array().unwrap()
}
fn close(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-8, "{a} != {b}");
}

#[test]
fn retarget_starts_at_displayed_pose_and_uses_exact_endpoints() {
    let mut m = open(
        json!({"transition":{"durationMs":100,"easing":"linear","enter":"none"}}),
        json!([point("a", 0.0)]),
    );
    let first = edit(&mut m, 10.0, json!([point("a", 20.0)]));
    assert_eq!(effects(&first)[0]["x"], 0.0);
    close(
        effects(&sample(&mut m, 35.0))[0]["x"].as_f64().unwrap(),
        5.0,
    );
    let interrupted = edit(&mut m, 35.0, json!([point("a", -5.0)]));
    assert_eq!(effects(&interrupted)[0]["x"], 5.0);
    close(
        effects(&sample(&mut m, 85.0))[0]["x"].as_f64().unwrap(),
        0.0,
    );
    let settled = sample(&mut m, 135.0);
    assert!(effects(&settled).is_empty());
    assert!(settled["nextMs"].is_null());
}

#[test]
fn grouped_delays_apply_to_affected_marks_only() {
    let mut m = open(
        json!({"transition":{"durationMs":100,"easing":"linear","enter":"fade","staggerMs":40,"delayMs":10,"order":"x"}}),
        json!([]),
    );
    let targets = json!([point("right", 20.0), point("left", 10.0)]);
    assert_eq!(edit(&mut m, 0.0, targets.clone())["nextMs"], 10.0);
    let f = sample(&mut m, 60.0);
    assert_eq!(effects(&f)[0]["id"], "left");
    close(effects(&f)[0]["opacity"].as_f64().unwrap(), 0.5);
    close(effects(&f)[1]["opacity"].as_f64().unwrap(), 0.1);
    sample(&mut m, 200.0);
    edit(
        &mut m,
        200.0,
        json!([
            point("left", 10.0),
            point("right", 20.0),
            point("third", 30.0)
        ]),
    );
    let g = sample(&mut m, 260.0);
    assert_eq!(effects(&g).len(), 1);
    close(effects(&g)[0]["opacity"].as_f64().unwrap(), 0.5);
}

#[test]
fn bars_grow_from_signed_baseline_and_paths_reveal_to_completion() {
    for (y, baseline) in [(4, 20), (20, 20)] {
        let mark =
            json!({"kind":"rect","id":"b","x":3,"y":y,"height":16,"width":5,"baseline":baseline});
        let mut m = open(
            json!({"transition":{"enter":"grow","durationMs":100,"easing":"linear"}}),
            json!([mark]),
        );
        let f = sample(&mut m, 50.0);
        assert_eq!(effects(&f)[0]["height"], 8.0);
        assert_eq!(effects(&f)[0]["width"], 5.0);
        close(
            effects(&f)[0]["y"].as_f64().unwrap(),
            f64::from(y + baseline) / 2.0,
        );
    }
    let mut m = open(
        json!({"transition":{"enter":"reveal","durationMs":100,"easing":"linear"}}),
        json!([{"kind":"path","id":"line","x":1,"y":0}]),
    );
    close(
        effects(&sample(&mut m, 50.0))[0]["reveal"]
            .as_f64()
            .unwrap(),
        0.5,
    );
    assert!(effects(&sample(&mut m, 100.0)).is_empty());
}

#[test]
fn changed_records_survive_reduced_motion_and_reprojection_is_quiet() {
    let mut m = open(
        json!({"changes":true,"highlight":true,"trail":true,"transition":true,"stale":{"afterMs":25}}),
        json!([point("a", 0.0), point("r", 1.0)]),
    );
    let a = point("a", 5.0);
    let f = run(
        &mut m,
        json!({"op":"commit","now":10,"reduced":true,"marks":[a,point("b",2.0)]}),
    );
    assert_eq!(f["changes"], json!({"added":1,"updated":1,"removed":1}));
    assert_eq!(effects(&f)[0]["previous"], json!([0.0, 0.0]));
    assert!(effects(&f).iter().all(|m| m["highlight"] == 0.0));
    assert_eq!(effects(&f)[2]["change"], "removed");
    assert_eq!(f["trails"][0]["points"], json!([[0.0, 0.0], [5.0, 0.0]]));
    let shifted = json!({"op":"commit","now":20,"sourceChanged":false,"marks":[{"id":"a","x":15,"y":0,"fingerprint":"5"},point("b",2.0)]});
    let g = run(&mut m, shifted);
    assert_eq!(g["nextMs"], 15.0);
    assert!(g["trails"].as_array().unwrap().is_empty());
    assert!(g["marks"]
        .as_array()
        .unwrap()
        .iter()
        .all(|m| m["previous"].is_null()));
    assert_eq!(sample(&mut m, 36.0)["stale"], true);
    let resumed = run(
        &mut m,
        json!({"op":"reset","now":100,"sourceAt":20,"marks":[a]}),
    );
    assert_eq!(resumed["stale"], true);
    assert!(effects(&resumed).is_empty());
}

#[test]
fn freshness_schedules_boundaries_and_event_states_do_not_spin() {
    let mut m = open(json!({"stale":{"afterMs":10,"graded":true}}), json!([]));
    for (t, status, delay) in [
        (1.0, "fresh", Some(9.0)),
        (10.0, "aging", Some(5.0)),
        (15.0, "stale", Some(15.0)),
        (30.0, "expired", None),
    ] {
        let f = sample(&mut m, t);
        assert_eq!(f["status"], status);
        assert_eq!(f["nextMs"].as_f64(), delay);
    }
    for state in ["stopped", "failed", "settling"] {
        let mut m = open(json!({"stale":{"state":state}}), json!([]));
        let f = sample(&mut m, 100.0);
        assert_eq!(f["status"], state);
        assert!(f["nextMs"].is_null());
    }
}

#[test]
fn age_uses_input_order_or_elapsed_ms_with_a_finite_floor() {
    let rows = json!([point("old", 1.0), point("mid", 2.0), point("new", 3.0)]);
    let mut m = open(
        json!({"age":{"basis":"rank","curve":"linear","minOpacity":0.2}}),
        rows,
    );
    let f = sample(&mut m, 1000.0);
    assert_eq!(effects(&f).len(), 2); // Newest is at its base style.
    close(effects(&f)[0]["opacity"].as_f64().unwrap(), 0.6);
    close(effects(&f)[1]["opacity"].as_f64().unwrap(), 0.2);
    assert!(f["nextMs"].is_null());
    for curve in ["linear", "step", "exponential"] {
        let mut m = open(
            json!({"age":{"durationMs":100,"curve":curve,"minOpacity":0.25}}),
            json!([point("a", 1.0)]),
        );
        let f = sample(&mut m, 50.0);
        if curve == "step" {
            assert_eq!(f["nextMs"], 50.0);
        } else {
            assert_eq!(f["nextMs"], 0.0);
        }
        let end = sample(&mut m, 100.0);
        assert_eq!(effects(&end)[0]["opacity"], 0.25);
        assert!(end["nextMs"].is_null());
    }
}

#[test]
fn arc_length_flow_obeys_direction_vertex_tangents_and_caps() {
    let route =
        json!({"id":"edge","kind":"path","x":0,"y":0,"path":[[0,0],[0,0],[3,0],[3,4]],"value":2});
    let mut m = open(
        json!({"flow":{"speed":1,"spacing":100,"byValue":"speed"}}),
        json!([route]),
    );
    let f = sample(&mut m, 1500.0);
    let p = &f["particles"][0];
    assert_eq!(p["x"], 3.0);
    assert_eq!(p["y"], 0.0);
    close(p["angle"].as_f64().unwrap(), std::f64::consts::FRAC_PI_2);
    let quiet = run(&mut m, json!({"op":"sample","now":1600,"reduced":true}));
    assert_eq!(quiet["particles"][0]["stationary"], true);
    assert!(quiet["nextMs"].is_null());
    let routes: Vec<_> = (0..50)
        .map(|i| json!({"id":format!("{i}"),"x":0,"y":0,"path":[[0,0],[1000000,0]]}))
        .collect();
    let mut dense = open(json!({"flow":{"rate":1000,"speed":1}}), json!(routes));
    assert_eq!(
        sample(&mut dense, 20.0)["particles"]
            .as_array()
            .unwrap()
            .len(),
        1024
    );
}

#[test]
fn trails_support_new_ids_sharing_a_track_and_bound_the_history() {
    let mut m = open(json!({"trail":{"length":3}}), json!([]));
    for i in 0..12 {
        let f = edit(
            &mut m,
            i as f64,
            json!([{"id":i.to_string(),"group":"track","x":i,"y":1}]),
        );
        if i >= 2 {
            let t = &f["trails"][0];
            assert_eq!(t["id"], i.to_string());
            assert_eq!(
                t["points"],
                json!([
                    [f64::from(i - 2), 1.0],
                    [f64::from(i - 1), 1.0],
                    [f64::from(i), 1.0]
                ])
            );
        }
    }
    assert!(edit(&mut m, 15.0, json!([]))["trails"]
        .as_array()
        .unwrap()
        .is_empty());
}

#[test]
fn rejected_command_preserves_state_time_and_pending_transition() {
    let mut m = open(json!({"changes":true}), json!([point("a", 1.0)]));
    edit(&mut m, 5.0, json!([point("a", 4.0)]));
    let before = sample(&mut m, 7.0);
    for invalid in [
        json!({"op":"commit","now":100,"marks":[point("x",1.0),point("x",2.0)]}),
        json!({"op":"sample","now":6}),
        json!({"op":"commit","now":100,"sourceAt":110,"marks":[]}),
        json!({"op":"open","now":100,"animation":{"flow":{"speed":-1}},"marks":[]}),
        json!({"op":"open","now":100,"animation":{"transition":{"duraionMs":30}},"marks":[]}),
        json!({"op":"open","now":100,"animation":{"age":[]},"marks":[]}),
        json!({"op":"commit","now":100,"marks":[{"id":"bad","x":0,"y":1,"width":-3}]}),
    ] {
        assert!(
            m.command(&serde_json::to_vec(&invalid).unwrap()).is_err(),
            "{invalid}"
        );
    }
    assert_eq!(sample(&mut m, 7.0), before);
}

#[test]
fn one_changed_mark_in_many_returns_one_override_and_idle_sleep() {
    let marks: Vec<_> = (0..10_000)
        .map(|i| point(&format!("p{i}"), f64::from(i)))
        .collect();
    let mut m = open(
        json!({"transition":{"durationMs":100,"enter":"none"},"highlight":true,"changes":true}),
        json!(marks),
    );
    let mut next = marks;
    next[800] = point("p800", -5.0);
    let f = edit(&mut m, 1.0, json!(next));
    assert_eq!(effects(&f).len(), 1);
    assert_eq!(effects(&sample(&mut m, 50.0)).len(), 1);
    assert!(sample(&mut m, 501.0)["nextMs"].is_null());
}

#[test]
fn curved_routes_follow_the_authored_curve_in_both_directions() {
    for (curve, points, apex) in [
        ("quadratic", json!([[0, 0], [10, 20], [20, 0]]), 10.0),
        ("cubic", json!([[0, 0], [0, 20], [20, 20], [20, 0]]), 15.0),
    ] {
        for reversed in [false, true] {
            let mut path = points.as_array().unwrap().clone();
            if reversed {
                path.reverse();
            }
            let mark = json!({"id":"arc","kind":"path","x":0,"y":0,"pathCurve":curve,"path":path});
            let mut m = open(json!({"flow":true}), json!([mark]));
            let f = run(&mut m, json!({"op":"sample","now":12,"reduced":true}));
            let p = &f["particles"][0];
            close(p["x"].as_f64().unwrap(), 10.0);
            close(p["y"].as_f64().unwrap(), apex);
            let dx = p["angle"].as_f64().unwrap().cos();
            if reversed {
                assert!(dx < -0.99);
            } else {
                assert!(dx > 0.99);
            }
        }
    }
    let mut m = open(json!({}), json!([]));
    assert!(m.command(br#"{"op":"commit","now":1,"marks":[{"id":"p","x":0,"y":0,"pathCurve":"cubic","path":[[0,0],[1,1]]}]}"#).is_err());
}

#[test]
fn stationary_severity_and_texture_reduce_to_constant_ink() {
    let mark = json!({"id":"a","kind":"rect","x":0,"y":0,"value":10});
    let mut m = open(
        json!({"highlight":{"when":"attention","warningAbove":5,"criticalAbove":10},"texture":{"periodMs":1000,"amount":0.5}}),
        json!([mark]),
    );
    let f = sample(&mut m, 500.0);
    assert_eq!(effects(&f)[0]["attention"], "critical");
    assert_eq!(effects(&f)[0]["highlight"], 1.0);
    close(f["texture"].as_f64().unwrap(), 0.0);
    assert_eq!(f["nextMs"], 0.0);
    let mut warning = mark.clone();
    warning["value"] = json!(5);
    let reduced = run(
        &mut m,
        json!({"op":"commit","now":750,"reduced":true,"marks":[warning]}),
    );
    assert_eq!(effects(&reduced)[0]["attention"], "warning");
    close(effects(&reduced)[0]["highlight"].as_f64().unwrap(), 0.55);
    assert_eq!(reduced["texture"], 0.5);
    assert!(reduced["nextMs"].is_null());
    let mut manual = mark.clone();
    manual["attention"] = json!("warning");
    assert_eq!(
        effects(&edit(&mut m, 800.0, json!([manual])))[0]["attention"],
        "warning"
    );
    let empty = edit(&mut m, 900.0, json!([]));
    assert!(empty["texture"].is_null());
    for spec in [
        json!({"when":"attention","warningAbove":5,"criticalAbove":4}),
        json!({"when":"arrival","warningAbove":2}),
    ] {
        let wire = json!({"op":"open","now":0,"animation":{"highlight":spec},"marks":[]});
        assert!(m.command(&serde_json::to_vec(&wire).unwrap()).is_err());
    }
}

#[test]
fn change_ghost_and_reentry_are_continuous_at_interrupt_time() {
    let mut m = open(
        json!({"changes":true,"transition":{"durationMs":100,"easing":"linear","enter":"none"}}),
        json!([point("a", 0.0)]),
    );
    edit(&mut m, 1.0, json!([]));
    let mid = sample(&mut m, 51.0);
    close(effects(&mid)[0]["opacity"].as_f64().unwrap(), 0.7);
    let back = edit(&mut m, 51.0, json!([point("a", 2.0)]));
    close(effects(&back)[0]["opacity"].as_f64().unwrap(), 0.7);
    assert_eq!(effects(&back)[0]["change"], "added");
    let end = sample(&mut m, 151.0);
    assert_eq!(effects(&end)[0]["opacity"], 1.0);
    edit(&mut m, 160.0, json!([]));
    let expired = sample(&mut m, 261.0);
    close(effects(&expired)[0]["opacity"].as_f64().unwrap(), 0.4);
    let replace = edit(&mut m, 262.0, json!([point("b", 4.0)]));
    close(effects(&replace)[0]["opacity"].as_f64().unwrap(), 0.4);
    assert_eq!(effects(&sample(&mut m, 362.0)).len(), 1);
}

#[test]
fn ungrouped_series_connects_only_observations_and_rescale_drops_stale_ink() {
    let edge = json!({"id":"p","kind":"path","x":999,"y":5,"path":[[1,2],[5,8]]});
    let mut m = open(
        json!({"trail":{"by":"series"}}),
        json!([point("a", 1.0), edge, point("b", 2.0)]),
    );
    assert_eq!(
        sample(&mut m, 2.0)["trails"][0]["points"],
        json!([[1.0, 0.0], [2.0, 0.0]])
    );
    let shifted = json!({"id":"a","x":10,"y":0,"fingerprint":"1"});
    let reset = edit(
        &mut m,
        3.0,
        json!([shifted, point("b", 2.0), point("c", 20.0)]),
    );
    assert!(reset["trails"].as_array().unwrap().is_empty());
}

#[test]
fn patch_equals_full_through_retargets_exit_reentry_and_static_differences() {
    let config = json!({"transition":{"durationMs":24,"enter":"grow","exit":"shrink"},"age":{"durationMs":200},"highlight":true,"stale":{"afterMs":18},"texture":true,"changes":true,"flow":true});
    let initial = json!([point("a", 0.0), point("b", 5.0)]);
    let mut full = open(config.clone(), initial.clone());
    let mut sparse = open(config, initial.clone());
    let mut latest = initial.as_array().unwrap().clone();
    for step in 1..=120 {
        let now = step as f64 * 5.0;
        let id = if step % 2 == 0 { "a" } else { "b" };
        let mk = if step % 4 == 0 {
            json!({"kind":"rect","id":id,"x":step,"y":-3,"width":2,"height":6})
        } else {
            point(id, step as f64)
        };
        let mut remove = Vec::new();
        let mut upsert = Vec::new();
        if step % 5 == 0 && latest.iter().any(|m| m["id"] == id) {
            remove.push(id);
            latest.retain(|m| m["id"] != id);
        } else if step % 7 != 0 {
            upsert.push(mk.clone());
            if let Some(existing) = latest.iter_mut().find(|m| m["id"] == id) {
                *existing = mk;
            } else {
                latest.push(mk);
            }
        }
        let reduced = step % 13 == 0;
        let full_frame = run(
            &mut full,
            json!({"op":"commit","now":now,"sourceAt":now-1.5,"marks":latest,"reduced":reduced}),
        );
        let sparse_frame = run(
            &mut sparse,
            json!({"op":"patch","now":now,"sourceAt":now-1.5,"upsert":upsert,"remove":remove,"reduced":reduced}),
        );
        assert_eq!(full_frame, sparse_frame, "commit {step}");
        assert_eq!(
            sample(&mut full, now + 2.0),
            sample(&mut sparse, now + 2.0),
            "sample {step}"
        );
    }
}

#[test]
fn malformed_sparse_edits_and_explicit_nulls_are_transactional() {
    let mut m = open(json!({"changes":true}), json!([point("x", 0.0)]));
    let before = sample(&mut m, 1.0);
    for invalid in [
        r#"{"op":"patch","now":3,"upsert":[{"id":"x","x":10,"y":0}],"remove":["x"]}"#,
        r#"{"op":"patch","now":3,"upsert":[],"remove":["missing"]}"#,
        r#"{"op":"patch","now":3,"upsert":[],"remove":["x","x"]}"#,
        r#"{"op":"patch","now":3,"upsert":[],"remove":[],"sourceChanged":false}"#,
        r#"{"op":"open","now":1,"marks":[],"animation":{"flow":{"rate":null}}}"#,
        r#"{"op":"open","now":1,"marks":[],"animation":{"flow":{"spacing":null}}}"#,
        r#"{"op":"open","now":1,"marks":[],"animation":{"highlight":{"when":"attention","criticalAbove":null}}}"#,
        r#"{"op":"open","now":1,"marks":[],"animation":{"flow":true,"flow":false}}"#,
        r#"{"op":"open","now":1,"marks":[],"animation":{"flow":{"speed":1,"speed":2}}}"#,
    ] {
        assert!(m.command(invalid.as_bytes()).is_err(), "{invalid}");
        assert_eq!(sample(&mut m, 1.0), before);
    }
    for config in [
        json!({"age":{"basis":"rank"}}),
        json!({"trail":true}),
        json!({"transition":{"staggerMs":1}}),
    ] {
        let mut m = open(config, json!([point("a", 0.0)]));
        assert!(m
            .command(br#"{"op":"patch","now":1,"upsert":[],"remove":[]}"#)
            .is_err());
    }
}

#[test]
fn flow_density_styles_and_palette_share_the_existing_route() {
    let route = json!({"id":"edge","kind":"path","x":0,"y":0,"sourceGroup":"west","targetGroup":"east","path":[[0,0],[1000,0]]});
    let mut m = open(
        json!({"flow":{"colorBy":"target","color":"#aabbccff","colors":{"east":"#def"},"opacity":0.2,"maxPerPath":2,"spacing":1}}),
        json!([route]),
    );
    let packet = sample(&mut m, 0.0);
    let xs: Vec<_> = packet["particles"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["x"].as_f64().unwrap())
        .collect();
    assert_eq!(xs, [0.0, 500.0]);
    let mut hidden = open(json!({"flow":{"opacity":0}}), json!([route]));
    let quiet = sample(&mut hidden, 10.0);
    assert_eq!(quiet["particles"], json!([]));
    assert!(quiet["nextMs"].is_null());
    let colors: serde_json::Map<_, _> = (0..129).map(|i| (i.to_string(), json!("#fff"))).collect();
    for flow in [
        json!({"maxPerPath":0}),
        json!({"maxPerPath":33}),
        json!({"opacity":1.01}),
        json!({"color":null}),
        json!({"color":"red"}),
        json!({"colors":null}),
        json!({"colors":{"":"#abc"}}),
        json!({"colors":{"east":"url(#pattern)"}}),
        json!({"colors":colors}),
        json!({"colorBy":"record"}),
    ] {
        assert!(m
            .command(
                &serde_json::to_vec(
                    &json!({"op":"open","now":0,"marks":[],"animation":{"flow":flow}})
                )
                .unwrap()
            )
            .is_err());
    }
    assert!(m.command(br##"{"op":"open","now":0,"marks":[],"animation":{"flow":{"colors":{"east":"#abc","east":"#def"}}}}"##).is_err());
}

#[test]
fn reset_snaps_geometry_without_rejuvenating_unchanged_observations() {
    let a = point("a", 1.0);
    let mut m = open(
        json!({"age":{"durationMs":100,"minOpacity":0},"transition":true,"highlight":true}),
        json!([a, point("b", 2.0)]),
    );
    let f = run(
        &mut m,
        json!({"op":"reset","now":80,"sourceAt":60,"marks":[a,point("b",3.0)]}),
    );
    let poses = effects(&f);
    close(poses[0]["opacity"].as_f64().unwrap(), 0.2);
    close(poses[1]["opacity"].as_f64().unwrap(), 0.8);
    assert_eq!(poses[1]["x"], 3.0);
    assert!(poses.iter().all(|p| p["highlight"] == 0.0));
}

#[test]
fn pending_and_projected_remain_visible_through_reduced_motion_and_replacement() {
    let rect = |id: &str, state: &str| json!({"kind":"rect","id":id,"x":0,"y":0,"width":3,"height":1,"dataState":state});
    let mut m = open(
        json!({"dataState":{"p":"pending","q":"settled"},"texture":{"when":"pending","amount":0.4}}),
        json!([
            rect("p", "projected"),
            rect("q", "pending"),
            rect("r", "projected")
        ]),
    );
    let f = run(&mut m, json!({"op":"sample","now":3,"reduced":true}));
    let states: Vec<_> = effects(&f)
        .iter()
        .map(|v| (v["id"].as_str().unwrap(), v["dataState"].as_str().unwrap()))
        .collect();
    assert_eq!(states, [("p", "pending"), ("r", "projected")]);
    assert_eq!(f["texture"], 0.4);
    assert!(f["nextMs"].is_null());
    let f = run(
        &mut m,
        json!({"op":"patch","now":4,"reduced":false,"upsert":[rect("r","pending")],"remove":["p"]}),
    );
    assert_eq!(f["nextMs"], 0.0);
    assert_eq!(effects(&f)[0]["dataState"], "pending");
    let f = run(
        &mut m,
        json!({"op":"patch","now":5,"upsert":[rect("r","settled")],"remove":[]}),
    );
    assert!(f["texture"].is_null() && f["nextMs"].is_null() && effects(&f).is_empty());
    let f = edit(
        &mut m,
        6.0,
        json!([{"id":"point","x":1,"y":0,"dataState":"pending"}]),
    );
    assert_eq!(effects(&f)[0]["dataState"], "pending");
    assert!(f["texture"].is_null() && f["nextMs"].is_null());
}

#[test]
fn data_state_and_pending_texture_admission_is_atomic() {
    let mut m = open(
        json!({"dataState":{"p":"pending"}}),
        json!([point("p", 1.0)]),
    );
    let before = sample(&mut m, 1.0);
    let states: serde_json::Map<_, _> = (0..1025)
        .map(|i| (i.to_string(), json!("pending")))
        .collect();
    for config in [
        json!({"dataState":states}),
        json!({"dataState":null}),
        json!({"dataState":{"":"pending"}}),
        json!({"dataState":{"x":"unknown"}}),
        json!({"dataState":{"x":null}}),
        json!({"dataState":true}),
        json!({"texture":{"when":"projected"}}),
        json!({"texture":{"when":null}}),
    ] {
        assert!(m
            .command(
                &serde_json::to_vec(&json!({"op":"open","animation":config,"now":1,"marks":[]}))
                    .unwrap()
            )
            .is_err());
    }
    for value in [Value::Null, json!("forecast")] {
        assert!(m.command(&serde_json::to_vec(&json!({"op":"patch","now":1,"upsert":[{"id":"p","x":1,"y":0,"dataState":value}],"remove":[]})).unwrap()).is_err());
    }
    assert!(m.command(br#"{"op":"open","now":0,"marks":[],"animation":{"dataState":{"x":"pending","x":"projected"}}}"#).is_err());
    assert_eq!(before, sample(&mut m, 1.0));
}

#[test]
fn explicit_id_bounds_cover_composed_authored_keys_but_keep_group_names_compact() {
    let id = "😀".repeat(1024);
    let too_long = id.clone() + "x";
    let row = json!({"id":id,"x":0,"y":0,"group":"g".repeat(256)});
    let mut m = open(
        json!({"dataState":{(id.clone()):"pending"},"flow":{"colors":{(id.clone()):"#abc"}}}),
        json!([row]),
    );
    assert_eq!(sample(&mut m, 1.0)["marks"][0]["dataState"], "pending");
    for config in [
        json!({"dataState":{(too_long.clone()):"pending"}}),
        json!({"flow":{"colors":{(too_long.clone()):"#fff"}}}),
    ] {
        assert!(m
            .command(
                &serde_json::to_vec(&json!({"op":"open","animation":config,"now":1,"marks":[]}))
                    .unwrap()
            )
            .is_err());
    }
    for bad in [
        json!({"id":too_long,"x":0,"y":0}),
        json!({"id":"x","x":0,"y":0,"targetGroup":"x".repeat(257)}),
    ] {
        assert!(m
            .command(&serde_json::to_vec(&json!({"op":"commit","now":1,"marks":[bad]})).unwrap())
            .is_err());
    }
    assert_eq!(sample(&mut m, 1.0)["marks"][0]["dataState"], "pending");
}
