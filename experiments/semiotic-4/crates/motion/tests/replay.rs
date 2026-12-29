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

fn events(f: &Value) -> Vec<String> {
    f.get("transitions")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .map(|e| match e["event"].as_str().unwrap() {
                    "start" => format!("start:{}", e["entrance"]),
                    _ => format!("end:{}:{}", e["reason"].as_str().unwrap(), e["entrance"]),
                })
                .collect()
        })
        .unwrap_or_default()
}
fn of<'a>(f: &'a Value, id: &str) -> Option<&'a Value> {
    effects(f).iter().find(|m| m["id"] == id)
}
fn refused(config: Value) -> &'static str {
    let mut m = Motion::default();
    m.command(
        &serde_json::to_vec(&json!({"op":"open","animation":config,"now":0,"marks":[]})).unwrap(),
    )
    .err()
    .expect("refused")
}

#[test]
fn control_points_ease_like_the_css_curve_and_bound_their_inputs() {
    // CSS `ease` at half time, to the precision browsers print.
    let mut m = open(
        json!({"transition":{"durationMs":100,"easing":[0.25,0.1,0.25,1],"enter":"none"}}),
        json!([point("a", 0.0)]),
    );
    edit(&mut m, 0.0, json!([point("a", 100.0)]));
    let half = effects(&sample(&mut m, 50.0))[0]["x"].as_f64().unwrap();
    assert!((half - 80.24).abs() < 0.01, "{half}");
    // The identity curve is linear time.
    let mut line = open(
        json!({"transition":{"durationMs":100,"easing":[0,0,1,1],"enter":"none"}}),
        json!([point("a", 0.0)]),
    );
    edit(&mut line, 0.0, json!([point("a", 100.0)]));
    close(
        effects(&sample(&mut line, 30.0))[0]["x"].as_f64().unwrap(),
        30.0,
    );
    // An overshooting curve passes its target and returns to it exactly.
    let mut back = open(
        json!({"transition":{"durationMs":100,"easing":[0.34,1.56,0.64,1],"enter":"none"}}),
        json!([point("a", 0.0)]),
    );
    edit(&mut back, 0.0, json!([point("a", 100.0)]));
    assert!(effects(&sample(&mut back, 70.0))[0]["x"].as_f64().unwrap() > 100.0);
    assert!(effects(&sample(&mut back, 100.0)).is_empty());
    for easing in [
        json!([1.2, 0, 0.5, 1]),
        json!([0.2, 0, -0.1, 1]),
        json!([0.2, 9, 0.5, 1]),
        json!([0.2, 0, 0.5]),
        json!([0.2, 0, 0.5, 1, 1]),
        json!("bounce"),
        json!(null),
    ] {
        let config = json!({"transition":{"easing":easing}});
        assert!(
            ["invalidEasing", "invalidMotionCommand"].contains(&refused(config.clone())),
            "{config}"
        );
    }
    assert_eq!(
        refused(json!({"transition":{"front":{"easing":[2,0,0,1]}}})),
        "invalidEasing"
    );
    assert_eq!(
        refused(json!({"transition":{"marks":{"a":{"easing":[2,0,0,1]}}}})),
        "invalidEasing"
    );
}

#[test]
fn a_front_crosses_the_entrance_and_each_mark_moves_as_it_arrives() {
    let config = json!({"transition":{"durationMs":400,"order":"x","enter":"fade","easing":"linear",
        "front":{"easing":"linear","markDurationMs":100}}});
    let marks = json!([
        point("far", 100.0),
        point("near", 0.0),
        point("mid", 50.0),
        {"id":"line","kind":"path","x":0,"y":0,"path":[[0,0],[100,0]]}
    ]);
    let mut m = Motion::default();
    let first = run(
        &mut m,
        json!({"op":"open","animation":config,"now":0,"marks":marks}),
    );
    assert_eq!(events(&first), ["start:true"]);
    // The line is uncovered by the front itself, over the whole crossing.
    let at = sample(&mut m, 200.0);
    close(of(&at, "line").unwrap()["reveal"].as_f64().unwrap(), 0.5);
    // The nearest mark has landed, the middle one starts now, the far one waits.
    assert!(of(&at, "near").is_none());
    close(of(&at, "mid").unwrap()["opacity"].as_f64().unwrap(), 0.0);
    close(of(&at, "far").unwrap()["opacity"].as_f64().unwrap(), 0.0);
    close(
        of(&sample(&mut m, 250.0), "mid").unwrap()["opacity"]
            .as_f64()
            .unwrap(),
        0.5,
    );
    let landing = sample(&mut m, 450.0);
    close(
        of(&landing, "far").unwrap()["opacity"].as_f64().unwrap(),
        0.5,
    );
    assert!(events(&landing).is_empty());
    assert_eq!(events(&sample(&mut m, 500.0)), ["end:done:true"]);

    // A later arrival into the retained drawing does not wait for a front.
    let mut more = marks.as_array().unwrap().clone();
    more.push(point("late", 100.0));
    let pushed = edit(&mut m, 600.0, Value::Array(more));
    assert_eq!(events(&pushed), ["start:false"]);
    close(
        of(&sample(&mut m, 800.0), "late").unwrap()["opacity"]
            .as_f64()
            .unwrap(),
        0.5,
    );
    assert_eq!(events(&sample(&mut m, 1000.0)), ["end:done:false"]);

    // A replacement that keeps no mark is an entrance again.
    let swapped = edit(
        &mut m,
        2000.0,
        json!([point("new-near", 0.0), point("new-far", 10.0)]),
    );
    assert_eq!(events(&swapped), ["start:true"]);
    let crossing = sample(&mut m, 2399.0);
    assert!(of(&crossing, "new-near").is_none());
    close(
        of(&crossing, "new-far").unwrap()["opacity"]
            .as_f64()
            .unwrap(),
        0.0,
    );
}

#[test]
fn an_eased_front_reaches_the_far_side_late_and_input_order_uses_rank() {
    // An ease-out front covers ground quickly, so the middle mark starts early.
    let mut m = Motion::default();
    run(
        &mut m,
        json!({"op":"open","now":0,"animation":{"transition":{"durationMs":1000,"order":"y","enter":"grow",
            "front":true}},"marks":[
            {"id":"top","kind":"rect","x":0,"y":0,"width":10,"height":10},
            {"id":"middle","kind":"rect","x":0,"y":50,"width":10,"height":10},
            {"id":"bottom","kind":"rect","x":0,"y":100,"width":10,"height":10}
        ]}),
    );
    // 1 - (1 - t)^3 = 0.5 at t = 1 - 0.5^(1/3).
    let start = (1.0 - 0.5f64.cbrt()) * 1000.0;
    let before = sample(&mut m, start - 1.0);
    close(
        of(&before, "middle").unwrap()["height"].as_f64().unwrap(),
        0.0,
    );
    assert!(
        of(&sample(&mut m, start + 20.0), "middle").unwrap()["height"]
            .as_f64()
            .unwrap()
            > 0.0
    );
    // The default mark duration is 200 ms after the front arrives.
    assert!(of(&sample(&mut m, start + 200.0), "middle").is_none());
    assert!(of(&sample(&mut m, 1199.0), "bottom").is_some());
    assert!(effects(&sample(&mut m, 1200.0)).is_empty());

    let mut ranked = Motion::default();
    run(
        &mut ranked,
        json!({"op":"open","now":0,"animation":{"transition":{"durationMs":300,"enter":"fade","easing":"linear",
            "front":{"easing":"linear","markDurationMs":100}}},
            "marks":[point("c", 5.0), point("a", 90.0), point("b", 1.0)]}),
    );
    let f = sample(&mut ranked, 200.0);
    assert!(of(&f, "c").is_none());
    close(of(&f, "a").unwrap()["opacity"].as_f64().unwrap(), 0.5);
    close(of(&f, "b").unwrap()["opacity"].as_f64().unwrap(), 0.0);
    assert_eq!(
        refused(json!({"transition":{"front":true,"staggerMs":20}})),
        "invalidTransitionTiming"
    );
    assert_eq!(
        refused(json!({"transition":{"front":{"durationMs":60001}}})),
        "invalidTransitionTiming"
    );
}

#[test]
fn duration_follows_the_farthest_mark_or_each_marks_own_distance() {
    let steps =
        json!([{"upTo":10,"durationMs":100},{"upTo":50,"durationMs":200},{"durationMs":400}]);
    let start = json!([point("short", 0.0), point("long", 0.0), point("still", 7.0)]);
    let moved = json!([
        point("short", 10.0),
        point("long", 60.0),
        point("still", 7.0)
    ]);
    // One duration for the update: the farthest mark sets it and all land together.
    let mut shared = open(
        json!({"transition":{"easing":"linear","enter":"none","travel":{"steps":steps}}}),
        start.clone(),
    );
    edit(&mut shared, 0.0, moved.clone());
    let f = sample(&mut shared, 200.0);
    close(of(&f, "short").unwrap()["x"].as_f64().unwrap(), 5.0);
    close(of(&f, "long").unwrap()["x"].as_f64().unwrap(), 30.0);
    assert!(of(&f, "still").is_none());
    assert!(effects(&sample(&mut shared, 400.0)).is_empty());
    // Each mark on its own distance: the short move lands first.
    let mut own = open(
        json!({"transition":{"easing":"linear","enter":"none","travel":{"steps":steps,"per":"mark"}}}),
        start,
    );
    edit(&mut own, 0.0, moved);
    let f = sample(&mut own, 50.0);
    close(of(&f, "short").unwrap()["x"].as_f64().unwrap(), 5.0);
    close(of(&f, "long").unwrap()["x"].as_f64().unwrap(), 7.5);
    assert!(of(&sample(&mut own, 100.0), "short").is_none());
    // A bar's growth and a revealed line's extent are distances too.
    let mut grown = Motion::default();
    run(
        &mut grown,
        json!({"op":"open","now":0,"animation":{"transition":{"easing":"linear","enter":"grow",
            "travel":{"steps":[{"upTo":20,"durationMs":100},{"durationMs":300}]}}},
            "marks":[{"id":"bar","kind":"rect","x":0,"y":0,"width":4,"height":80,"baseline":80}]}),
    );
    close(
        effects(&sample(&mut grown, 150.0))[0]["height"]
            .as_f64()
            .unwrap(),
        40.0,
    );
    let mut revealed = Motion::default();
    run(
        &mut revealed,
        json!({"op":"open","now":0,"animation":{"transition":{"easing":"linear","enter":"reveal",
            "travel":{"steps":[{"upTo":20,"durationMs":100},{"durationMs":300}]}}},
            "marks":[{"id":"line","kind":"path","x":0,"y":0,"path":[[0,0],[90,5]]}]}),
    );
    close(
        effects(&sample(&mut revealed, 150.0))[0]["reveal"]
            .as_f64()
            .unwrap(),
        0.5,
    );
    // A fade covers no distance and takes the first step.
    let mut faded = open(
        json!({"transition":{"easing":"linear","travel":{"steps":steps}}}),
        json!([]),
    );
    edit(&mut faded, 0.0, json!([point("a", 3.0)]));
    close(
        effects(&sample(&mut faded, 50.0))[0]["opacity"]
            .as_f64()
            .unwrap(),
        0.5,
    );
    for travel in [
        json!({"steps":[]}),
        json!({"steps":[{"durationMs":100},{"upTo":5,"durationMs":100}]}),
        json!({"steps":[{"upTo":5,"durationMs":100},{"upTo":5,"durationMs":100}]}),
        json!({"steps":[{"upTo":0,"durationMs":100}]}),
        json!({"steps":[{"upTo":5,"durationMs":60001}]}),
        json!({"steps":[{"upTo":5}]}),
        json!({"steps":[[5, 100]]}),
        json!({"steps":[{"upTo":5,"durationMs":100}],"per":"chart"}),
        json!([{"upTo":5,"durationMs":100}]),
    ] {
        let config = json!({"transition":{"travel":travel}});
        assert!(
            ["invalidTravel", "invalidMotionCommand"].contains(&refused(config.clone())),
            "{config}"
        );
    }
}

#[test]
fn removed_marks_leave_before_the_rest_of_an_exit_first_update_begins() {
    let config = json!({"transition":{"durationMs":100,"easing":"linear","sequence":"exitFirst"}});
    let mut m = open(config, json!([point("old", 0.0), point("kept", 10.0)]));
    sample(&mut m, 200.0);
    let swap = edit(
        &mut m,
        200.0,
        json!([point("kept", 30.0), point("new", 5.0)]),
    );
    assert_eq!(events(&swap), ["start:false"]);
    let leaving = sample(&mut m, 250.0);
    close(
        of(&leaving, "old").unwrap()["opacity"].as_f64().unwrap(),
        0.5,
    );
    // The arrival is out of sight and the retained mark has not moved yet.
    close(
        of(&leaving, "new").unwrap()["opacity"].as_f64().unwrap(),
        0.0,
    );
    close(of(&leaving, "kept").unwrap()["x"].as_f64().unwrap(), 10.0);
    let arriving = sample(&mut m, 350.0);
    assert!(of(&arriving, "old").is_none());
    close(
        of(&arriving, "new").unwrap()["opacity"].as_f64().unwrap(),
        0.5,
    );
    close(of(&arriving, "kept").unwrap()["x"].as_f64().unwrap(), 20.0);
    assert_eq!(events(&sample(&mut m, 400.0)), ["end:done:false"]);

    // With nothing to remove, nothing waits.
    edit(
        &mut m,
        500.0,
        json!([point("kept", 40.0), point("new", 5.0)]),
    );
    close(
        of(&sample(&mut m, 550.0), "kept").unwrap()["x"]
            .as_f64()
            .unwrap(),
        35.0,
    );

    // A mark with no entrance of its own appears when the old drawing has gone.
    let mut plain = open(
        json!({"transition":{"durationMs":100,"easing":"linear","enter":"none","sequence":"exitFirst"}}),
        json!([point("old", 0.0)]),
    );
    edit(&mut plain, 0.0, json!([point("new", 5.0)]));
    close(
        of(&sample(&mut plain, 99.0), "new").unwrap()["opacity"]
            .as_f64()
            .unwrap(),
        0.0,
    );
    assert!(effects(&sample(&mut plain, 100.0)).is_empty());
    // Without the sequence the same mark is simply there.
    let mut together = open(
        json!({"transition":{"durationMs":100,"easing":"linear","enter":"none"}}),
        json!([point("old", 0.0)]),
    );
    assert!(of(&edit(&mut together, 0.0, json!([point("new", 5.0)])), "new").is_none());
    // Marks that vanish at once hold nothing back.
    let mut abrupt = open(
        json!({"transition":{"durationMs":100,"easing":"linear","exit":"none","sequence":"exitFirst"}}),
        json!([point("old", 0.0)]),
    );
    edit(&mut abrupt, 0.0, json!([point("new", 5.0)]));
    close(
        of(&sample(&mut abrupt, 50.0), "new").unwrap()["opacity"]
            .as_f64()
            .unwrap(),
        0.5,
    );
    // A keyed patch follows the same sequence.
    let mut patched = open(
        json!({"transition":{"durationMs":100,"easing":"linear","sequence":"exitFirst"}}),
        json!([point("old", 0.0), point("kept", 10.0)]),
    );
    sample(&mut patched, 200.0);
    run(
        &mut patched,
        json!({"op":"patch","now":200,"upsert":[point("kept", 30.0)],"remove":["old"]}),
    );
    close(
        of(&sample(&mut patched, 250.0), "kept").unwrap()["x"]
            .as_f64()
            .unwrap(),
        10.0,
    );
    close(
        of(&sample(&mut patched, 350.0), "kept").unwrap()["x"]
            .as_f64()
            .unwrap(),
        20.0,
    );
    assert_eq!(
        refused(json!({"transition":{"sequence":"enterFirst"}})),
        "invalidMotionCommand"
    );
}

#[test]
fn a_mark_can_keep_its_own_delay_duration_and_curve() {
    let mut m = open(
        json!({"transition":{"durationMs":100,"easing":"linear","enter":"none","staggerMs":50,
            "marks":{"b":{"delayMs":300,"durationMs":40,"easing":"easeInOut"},"c":{"durationMs":0}}}}),
        json!([
            point("a", 0.0),
            point("b", 0.0),
            point("c", 0.0),
            point("d", 0.0)
        ]),
    );
    sample(&mut m, 10.0);
    edit(
        &mut m,
        10.0,
        json!([
            point("a", 10.0),
            point("b", 10.0),
            point("c", 10.0),
            point("d", 10.0)
        ]),
    );
    // The listed marks leave the stagger; the others keep their rank in it.
    let f = sample(&mut m, 60.0);
    close(of(&f, "a").unwrap()["x"].as_f64().unwrap(), 5.0);
    close(of(&f, "b").unwrap()["x"].as_f64().unwrap(), 0.0);
    assert!(of(&f, "d").is_some());
    close(of(&f, "d").unwrap()["x"].as_f64().unwrap(), 0.0);
    // Rank 2 began at 110 with no time to take: it is already there.
    assert!(of(&sample(&mut m, 110.0), "c").is_none());
    close(
        of(&sample(&mut m, 210.0), "d").unwrap()["x"]
            .as_f64()
            .unwrap(),
        5.0,
    );
    // easeInOut at half time is half way.
    close(
        of(&sample(&mut m, 330.0), "b").unwrap()["x"]
            .as_f64()
            .unwrap(),
        5.0,
    );
    assert!(effects(&sample(&mut m, 350.0)).is_empty());
    for marks in [
        json!({"a":{"delayMs":60001}}),
        json!({"a":{"durationMs":-1}}),
        json!({"a":{"speed":2}}),
        json!({"a":[10, 20]}),
        json!({"":{"delayMs":1}}),
    ] {
        let config = json!({"transition":{"marks":marks}});
        assert!(
            ["invalidTransitionTiming", "invalidMotionCommand"].contains(&refused(config.clone())),
            "{config}"
        );
    }
}

#[test]
fn a_frame_says_when_a_transition_starts_lands_or_is_cut() {
    let config = json!({"transition":{"durationMs":100,"easing":"linear"}});
    let mut m = Motion::default();
    let opened = run(
        &mut m,
        json!({"op":"open","animation":config,"now":0,"marks":[point("a", 0.0)]}),
    );
    assert_eq!(events(&opened), ["start:true"]);
    // A frame with nothing to report carries no member at all.
    let quiet = sample(&mut m, 50.0);
    assert!(quiet.get("transitions").is_none());
    // New data while marks are moving extends the transition.
    let extended = edit(&mut m, 60.0, json!([point("a", 20.0)]));
    assert!(extended.get("transitions").is_none());
    assert!(sample(&mut m, 120.0).get("transitions").is_none());
    assert_eq!(events(&sample(&mut m, 160.0)), ["end:done:true"]);
    assert!(sample(&mut m, 170.0).get("transitions").is_none());

    // A reader who asks for reduced motion cuts it short.
    assert_eq!(
        events(&edit(&mut m, 200.0, json!([point("a", 40.0)]))),
        ["start:false"]
    );
    let cut = run(&mut m, json!({"op":"sample","now":230,"reduced":true}));
    assert_eq!(events(&cut), ["end:interrupted:false"]);
    assert!(effects(&cut).is_empty());
    run(&mut m, json!({"op":"sample","now":240,"reduced":false}));

    // So does a reset after a pause, and a replay.
    edit(&mut m, 300.0, json!([point("a", 60.0)]));
    let reset = run(
        &mut m,
        json!({"op":"reset","now":320,"marks":[point("a", 60.0)]}),
    );
    assert_eq!(events(&reset), ["end:interrupted:false"]);
    edit(&mut m, 400.0, json!([point("a", 80.0)]));
    let replayed = run(
        &mut m,
        json!({"op":"open","animation":config,"now":420,"marks":[point("a", 80.0)]}),
    );
    assert_eq!(events(&replayed), ["end:interrupted:false", "start:true"]);
    assert_eq!(events(&sample(&mut m, 520.0)), ["end:done:true"]);

    // A still chart and a chart with no transition report nothing.
    let mut still = Motion::default();
    let f = run(
        &mut still,
        json!({"op":"open","animation":{"changes":true},"now":0,"marks":[point("a", 0.0)]}),
    );
    assert!(f.get("transitions").is_none());
    assert!(edit(&mut still, 10.0, json!([point("a", 5.0)]))
        .get("transitions")
        .is_none());
}

#[test]
fn a_front_needs_the_ordered_marks_a_patch_does_not_carry() {
    let mut m = open(
        json!({"transition":{"front":true}}),
        json!([point("a", 0.0)]),
    );
    sample(&mut m, 1000.0);
    let error = m
        .command(
            &serde_json::to_vec(
                &json!({"op":"patch","now":1000,"upsert":[point("b", 1.0)],"remove":[]}),
            )
            .unwrap(),
        )
        .err();
    assert_eq!(error, Some("motionPatchRequiresOrderedCommit"));
}

#[test]
fn zero_default_duration_still_applies_per_mark_timing_after_a_deadline() {
    let mut m = open(
        json!({"transition":{"durationMs":0,"easing":"linear","marks":{"a":{"durationMs":100}}}}),
        json!([]),
    );
    let first = run(
        &mut m,
        json!({"op":"patch","now":0,"upsert":[point("a",0.0)],"remove":[]}),
    );
    assert_eq!(events(&first), ["start:true"]);
    let next = edit(&mut m, 120.0, json!([point("a", 50.0)]));
    assert_eq!(events(&next), ["end:done:true", "start:false"]);
    close(
        of(&sample(&mut m, 170.0), "a").unwrap()["x"]
            .as_f64()
            .unwrap(),
        25.0,
    );
}

#[test]
fn overshoot_keeps_opacity_reveal_and_dimensions_drawable() {
    for (enter, channel) in [
        ("fade", "opacity"),
        ("reveal", "reveal"),
        ("grow", "height"),
    ] {
        let mut m = open(
            json!({"transition":{"easing":[0.3,-2,0.7,3],"enter":enter,"durationMs":100}}),
            json!([{"id":"r","kind":"rect","x":0,"y":0,"width":10,"height":10}]),
        );
        let early = sample(&mut m, 20.0);
        assert_eq!(of(&early, "r").unwrap()[channel], 0.0);
        let late = sample(&mut m, 80.0);
        if enter != "grow" {
            assert!(of(&late, "r").is_none());
        }
    }
}

#[test]
fn an_overshooting_front_starts_marks_on_its_first_crossing() {
    let mut m = open(
        json!({"transition":{"durationMs":1000,"order":"x","easing":"linear",
        "front":{"easing":[0.3333333333333333,3,0.6666666666666666,-1],"markDurationMs":100}}}),
        json!([point("left", 0.0), point("far", 0.95), point("right", 1.0)]),
    );
    // At one quarter the front has already passed the right edge, before turning back.
    let f = sample(&mut m, 250.0);
    for id in ["far", "right"] {
        assert!(of(&f, id).is_none_or(|m| m["opacity"].as_f64().unwrap() > 0.0));
    }
}

#[test]
fn retargets_wait_for_outstanding_exits_in_commits_and_patches() {
    for patch in [false, true] {
        let mut m = open(
            json!({"transition":{"durationMs":100,"enter":"none","easing":"linear","sequence":"exitFirst"}}),
            json!([point("a", 0.0), point("b", 0.0)]),
        );
        edit(&mut m, 200.0, json!([point("b", 10.0)]));
        let cmd = if patch {
            json!({"op":"patch","now":250,"upsert":[point("b",40.0)],"remove":[]})
        } else {
            json!({"op":"commit","now":250,"marks":[point("b",40.0)]})
        };
        run(&mut m, cmd);
        close(
            of(&sample(&mut m, 275.0), "b").unwrap()["x"]
                .as_f64()
                .unwrap(),
            0.0,
        );
        close(
            of(&sample(&mut m, 350.0), "b").unwrap()["x"]
                .as_f64()
                .unwrap(),
            20.0,
        );
    }
}

#[test]
fn an_entrance_front_holds_its_first_mark_for_the_base_delay() {
    let mut m = open(
        json!({"transition":{"enter":"none","front":true,"delayMs":500}}),
        json!([point("a", 0.0), point("b", 100.0)]),
    );
    close(
        of(&sample(&mut m, 499.0), "a").unwrap()["opacity"]
            .as_f64()
            .unwrap(),
        0.0,
    );
    assert!(of(&sample(&mut m, 500.0), "a").is_none());
}

#[test]
fn signed_horizontal_bars_grow_along_the_value_axis() {
    for x in [4, 20] {
        let mut motion = open(
            json!({"transition":{"enter":"grow","durationMs":100,"easing":"linear"}}),
            json!([{"kind":"rect","id":"b","x":x,"y":3,"width":16,"height":5,"baselineX":20}]),
        );
        let frame = sample(&mut motion, 50.0);
        let mark = &effects(&frame)[0];
        assert_eq!(mark["width"], 8.0);
        assert_eq!(mark["height"], 5.0);
        close(mark["x"].as_f64().unwrap(), f64::from(x + 20) / 2.0);
    }
}

#[test]
fn spline_retargets_from_the_sampled_controls_even_for_a_stationary_knot() {
    let marks = |y| json!([{"id":"p","x":50,"y":90,"spline":[20,y,50,90,80,y]}]);
    let mut m = open(
        json!({"transition":{"durationMs":100,"easing":"linear","enter":"none"}}),
        marks(90),
    );
    edit(&mut m, 100., marks(40));
    let first = sample(&mut m, 150.);
    assert_eq!(
        first["marks"][0]["spline"],
        json!([20., 65., 50., 90., 80., 65.])
    );
    let restart = edit(&mut m, 150., marks(75));
    assert_eq!(restart["marks"][0]["spline"], first["marks"][0]["spline"]);
    assert_eq!(sample(&mut m, 200.)["marks"][0]["spline"][1], 70.);
}

#[test]
fn host_texture_clock_does_not_invent_readings_or_keep_settled_frames_awake() {
    let mut player = open(
        json!({"texture":{"when":"pending","amount":0.5}}),
        json!([{"id":"scene","x":0,"y":0,"textureActive":true}]),
    );
    let frame = sample(&mut player, 750.);
    assert_eq!(frame["marks"], json!([]));
    assert_eq!(frame["texture"], 0.);
    let still = run(
        &mut player,
        json!({"op":"commit","now":800,"marks":[
        {"id":"scene","x":0,"y":0,"textureActive":false}]}),
    );
    assert!(still["texture"].is_null());
    assert!(still["nextMs"].is_null());
}

#[test]
fn a_stationary_cell_retargets_from_its_visible_color() {
    let marks = |color: Value| json!([{"id":"cell","kind":"rect","x":0,"y":0,"width":80,"height":40,"fillRgb":color}]);
    let mut m = open(
        json!({"transition":{"durationMs":100,"easing":"linear","enter":"none"}}),
        marks(json!([10, 20, 30])),
    );
    edit(&mut m, 100., marks(json!([90, 60, 10])));
    let halfway = sample(&mut m, 150.);
    assert_eq!(halfway["marks"][0]["fillRgb"], json!([50, 40, 20]));
    let changed = edit(&mut m, 150., marks(json!([70, 0, 120])));
    assert_eq!(
        changed["marks"][0]["fillRgb"],
        halfway["marks"][0]["fillRgb"]
    );
    assert_eq!(
        sample(&mut m, 200.)["marks"][0]["fillRgb"],
        json!([60, 20, 70])
    );
    assert_eq!(sample(&mut m, 250.)["marks"], json!([]));
}
