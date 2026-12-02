use semiotic4_physics::{solve_json, Point, Report, Score};
use serde_json::{json, Value};

fn p(x: i32, y: i32) -> Value {
    json!({"x":x,"y":y})
}

fn body(id: &str, x: i32, y: i32) -> Value {
    json!({"id":id,"radius":3,"position":p(x,y),"velocity":p(0,0),
        "target":p(x,y),"alternatives":[]})
}

fn frame(bodies: Vec<Value>) -> Value {
    json!({"version":1,"chart":"StreamPhysicsFrame","width":32,"height":32,
        "gravity":p(0,0),"ticks":0,"priority":"separation","budget":100_000,"bodies":bodies})
}

fn run(input: &Value) -> Report {
    solve_json(&serde_json::to_vec(input).unwrap()).unwrap()
}
fn point(x: i32, y: i32) -> Point {
    Point { x, y }
}

#[test]
fn semantic_frames_use_the_stepped_trajectory_including_stationary_states() {
    let mut req = frame(vec![body("resting", 20, 20)]);
    assert!(run(&req).semantic_frames().unwrap().matches.is_empty());
    req["ticks"] = json!(1);
    let report = run(&req).semantic_frames().unwrap();
    let direct =
        semiotic4_physics::semantic_frames_json(&serde_json::to_vec(&req).unwrap()).unwrap();
    assert_eq!(report.matches, direct.matches);
    assert_eq!(
        report.shared_layers(&["sequences", "dynamics"]).unwrap(),
        ["trajectory"]
    );
    assert!(report.shared_layers(&["flows"]).unwrap().is_empty());
}

#[test]
fn gravity_stops_at_inset_compartment_bounds_and_fixed_centers_do_not_move() {
    let mut live = body("moving", 12, 11);
    live["region"] = json!({"left":4,"top":6,"right":20,"bottom":22});
    live["velocity"] = p(-3, -2);
    let mut fixed = body("pinned", 17, 17);
    fixed["fixed"] = json!(true);
    let mut req = frame(vec![live, fixed]);
    req["gravity"] = p(0, 2);
    req["ticks"] = json!(6);
    let report = run(&req);
    let path: Vec<_> = report
        .trace
        .iter()
        .map(|s| (s[0].x, s[0].y, s[0].vx, s[0].vy))
        .collect();
    assert_eq!(
        path,
        [
            (12, 11, -3, -2),
            (9, 11, -3, 0),
            (7, 13, 0, 2),
            (7, 17, 0, 4),
            (7, 19, 0, 0),
            (7, 19, 0, 0),
            (7, 19, 0, 0)
        ]
    );
    assert!(report.trace.iter().all(|s| s[1] == report.trace[0][1]));
}

#[test]
fn approaching_tangent_disks_exchange_mobile_velocities_and_separating_disks_do_not() {
    let mut a = body("west", 8, 14);
    let mut b = body("east", 17, 14);
    a["velocity"] = p(2, 1);
    b["velocity"] = p(-1, 1);
    let mut req = frame(vec![a, b]);
    req["ticks"] = json!(2);
    let observe = run(&req);
    assert_eq!((observe.trace[1][0].vx, observe.trace[1][1].vx), (2, -1));
    req["contacts"] = json!("exchange");
    let trace = run(&req).trace;
    assert_eq!((trace[1][0].vx, trace[1][1].vx), (-1, 2));
    assert_eq!((trace[1][0].vy, trace[1][1].vy), (1, 1));
    assert_eq!((trace[2][0].x, trace[2][1].x), (9, 18));
    req["bodies"][0]["position"] = p(11, 14);
    req["bodies"][1]["position"] = p(15, 14);
    req["bodies"][0]["velocity"] = p(-1, 0);
    req["bodies"][1]["velocity"] = p(1, 0);
    assert_eq!(run(&req).trace[1][0].vx, -1);
}

#[test]
fn fixed_contact_reflects_and_sequential_impulses_follow_authored_body_order() {
    let mut a = body("mobile", 12, 6);
    a["velocity"] = p(1, 2);
    let mut b = body("peg", 13, 14);
    b["fixed"] = json!(true);
    let mut req = frame(vec![a, b]);
    req["contacts"] = json!("exchange");
    req["ticks"] = json!(1);
    let report = run(&req);
    assert_eq!((report.trace[1][0].vx, report.trace[1][0].vy), (1, -2));
    assert_eq!(report.trace[1][1], report.trace[0][1]);
    let mut req = frame(vec![body("A", 5, 10), body("B", 12, 10), body("C", 18, 10)]);
    req["bodies"][0]["velocity"] = p(1, 0);
    req["contacts"] = json!("exchange");
    req["ticks"] = json!(1);
    let report = run(&req);
    assert_eq!(
        report.trace[1].iter().map(|s| s.vx).collect::<Vec<_>>(),
        [0, 0, 1]
    );
}

#[test]
fn coincident_disks_show_the_separation_and_fidelity_tradeoff_across_three_stages() {
    let mut bodies = vec![body("a", 16, 16), body("b", 16, 16), body("c", 16, 16)];
    for b in &mut bodies {
        b["alternatives"] = json!([p(16, 16), p(10, 16), p(22, 16), p(22, 16)]);
    }
    let mut req = frame(bodies);
    let separated = run(&req);
    assert_eq!(separated.search_space, Some(27));
    assert_eq!(separated.evaluated, 27);
    assert_eq!(separated.local_evaluated, 7);
    assert_eq!(separated.status, "exhaustive");
    assert_eq!(
        separated.authored.score,
        Score {
            overlaps: 3,
            penetration: 108,
            displacement: 0
        }
    );
    assert_eq!(
        separated.local.score,
        Score {
            overlaps: 1,
            penetration: 36,
            displacement: 36
        }
    );
    assert_eq!(
        separated.optimized.score,
        Score {
            overlaps: 0,
            penetration: 0,
            displacement: 72
        }
    );
    assert_eq!(
        separated.optimized.positions,
        [point(16, 16), point(10, 16), point(22, 16)]
    );
    req["priority"] = json!("fidelity");
    let anchored = run(&req);
    assert_eq!(anchored.optimized.score, anchored.authored.score);
    assert_eq!(anchored.optimized.positions, anchored.authored.positions);
}

#[test]
fn legal_candidates_start_at_terminal_center_and_tangency_counts_zero() {
    let mut a = body("a", 4, 8);
    a["velocity"] = p(2, 0);
    a["alternatives"] = json!([p(6, 8), p(4, 8), p(6, 8)]);
    let mut req = frame(vec![a, body("b", 12, 8)]);
    req["ticks"] = json!(1);
    let report = run(&req);
    assert_eq!(report.authored.positions[0], point(6, 8));
    assert_eq!(report.authored.score.overlaps, 0);
    assert_eq!(report.search_space, Some(2));
}

#[test]
fn invalid_fields_and_out_of_compartment_centers_are_rejected() {
    let valid = frame(vec![body("a", 16, 16)]);
    for (field, val) in [
        ("version", json!(2)),
        ("chart", json!("any")),
        ("gravity", json!([0, 0])),
        ("ticks", json!(121)),
        ("contacts", Value::Null),
        ("width", json!(0)),
        ("priority", json!("energy")),
        ("bodies", json!([body("a", 16, 16), body("a", 16, 16)])),
    ] {
        let mut invalid = valid.clone();
        invalid[field] = val;
        assert!(
            solve_json(invalid.to_string().as_bytes()).is_err(),
            "{field}"
        );
    }
    for (field, val) in [
        ("radius", json!(-1)),
        ("id", json!("x\ny")),
        ("velocity", p(4097, 0)),
        ("position", p(2, 16)),
        ("target", p(33, 16)),
        ("alternatives", json!([p(16, 30)])),
        ("alternatives", json!(vec![p(8, 8); 17])),
        ("region", Value::Null),
        ("region", json!({"left":19,"top":0,"right":21,"bottom":32})),
    ] {
        let mut invalid = valid.clone();
        invalid["bodies"][0][field] = val;
        assert!(
            solve_json(invalid.to_string().as_bytes()).is_err(),
            "{field}"
        );
    }
    let mut invalid = valid.clone();
    invalid["bodies"][0]["fixed"] = json!(true);
    invalid["bodies"][0]["alternatives"] = json!([p(16, 16)]);
    assert!(solve_json(invalid.to_string().as_bytes()).is_err());
    let duplicate = valid
        .to_string()
        .replace("\"ticks\":0", "\"ticks\":0,\"ticks\":3");
    assert!(solve_json(duplicate.as_bytes()).is_err());
}

#[test]
fn bounded_search_counts_evaluations_and_retains_the_best_stage() {
    let mut bodies = vec![body("a", 16, 16), body("b", 16, 16), body("c", 16, 16)];
    for b in &mut bodies {
        b["alternatives"] = json!([p(10, 16), p(22, 16)]);
    }
    let mut req = frame(bodies);
    for budget in 1..27 {
        req["budget"] = json!(budget);
        let r = run(&req);
        assert_eq!(r.status, "budget-limited");
        assert!(r.evaluated <= budget && r.evaluated >= 1);
        let key = |s: Score| (s.overlaps, s.penetration, s.displacement);
        assert!(key(r.optimized.score) <= key(r.local.score));
        assert!(key(r.local.score) <= key(r.authored.score));
        if budget == 1 {
            assert_eq!(r.optimized.score, r.authored.score);
        }
        if budget == 26 {
            assert_eq!(r.optimized.score.overlaps, 0);
        }
    }
}

#[test]
fn large_domains_have_safe_integer_counts_and_a_density_adjusted_work_limit() {
    let bodies = (0..64)
        .map(|i| {
            let mut b = body(&format!("body-{i}"), 16, 16);
            b["alternatives"] = json!([p(10, 16), p(22, 16)]);
            b
        })
        .collect();
    let r = run(&frame(bodies));
    assert_eq!(r.search_space, None);
    assert_eq!(r.effective_budget, 10_000_000 / (1 + 64 + 64 * 63 / 2));
    assert!(r.evaluated <= r.effective_budget);
    assert_eq!(r.status, "budget-limited");
}

#[test]
fn a_two_evaluation_budget_can_reach_the_independent_global_lower_bound() {
    let request = include_bytes!("../../../fixtures/physics/lower-bound.json");
    let report = solve_json(request).unwrap();
    assert_eq!(report.search_space, Some(531_441));
    assert_eq!(report.status, "budget-limited");
    assert_eq!(report.evaluated, 2);
    assert_eq!(report.local_evaluated, 1);
    assert_eq!(report.local.positions, report.authored.positions);
    assert_eq!(report.authored.score.overlaps, 66);
    assert_eq!(
        report.optimized.score,
        Score {
            overlaps: 0,
            penetration: 0,
            displacement: 108
        }
    );
}
