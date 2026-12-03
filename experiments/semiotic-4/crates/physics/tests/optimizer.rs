use semiotic4_physics::{solve_json, Point, Score};
use serde_json::{json, Value};

fn point(x: i32, y: i32) -> Point {
    Point { x, y }
}

fn squared(a: Point, b: Point) -> u64 {
    (i64::from(a.x - b.x).pow(2) + i64::from(a.y - b.y).pow(2)) as u64
}

// Independent scoring and recursive product for tiny instances. The native
// exact solver cycles mixed-radix digits and its bounded solver uses deltas.
fn measure(positions: &[Point], targets: &[Point], radii: &[i32]) -> Score {
    let mut overlaps = 0;
    let mut penetration = 0;
    let mut displacement = 0;
    for i in 0..positions.len() {
        displacement += squared(positions[i], targets[i]);
        for j in i + 1..positions.len() {
            let distance = squared(positions[i], positions[j]);
            let threshold = (radii[i] + radii[j]).pow(2) as u64;
            if distance < threshold {
                overlaps += 1;
                penetration += threshold - distance;
            }
        }
    }
    Score {
        overlaps,
        penetration,
        displacement,
    }
}

fn configurations(
    choices: &[Vec<Point>],
    prefix: &mut Vec<Point>,
    visit: &mut impl FnMut(&[Point]),
) {
    if prefix.len() == choices.len() {
        visit(prefix);
    } else {
        for &candidate in &choices[prefix.len()] {
            prefix.push(candidate);
            configurations(choices, prefix, visit);
            prefix.pop();
        }
    }
}

#[test]
fn exact_and_partial_scans_agree_with_independent_cartesian_products_and_scores() {
    let mut state = 17u32;
    let mut sample = |max: u32| {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (u64::from(state) * u64::from(max) / (1u64 << 32)) as i32
    };
    for instance in 0..24 {
        let n = 3 + instance % 3;
        let mut choices = Vec::new();
        let mut targets = Vec::new();
        let mut radii = Vec::new();
        let mut bodies = Vec::new();
        for i in 0..n {
            let mut options = vec![point(13 + sample(5), 13 + sample(5))];
            for _ in 0..2 {
                let p = point(8 + sample(13), 8 + sample(13));
                if !options.contains(&p) {
                    options.push(p);
                }
            }
            let target = point(9 + sample(12), 9 + sample(12));
            let radius = 2 + sample(4);
            bodies.push(
                json!({"id":i.to_string(),"radius":radius,"position":options[0],
                "velocity":{"x":0,"y":0},"target":target,"alternatives":options[1..]}),
            );
            choices.push(options);
            radii.push(radius);
            targets.push(target);
        }
        for priority in ["separation", "fidelity"] {
            let key = |s: Score| {
                if priority == "separation" {
                    [s.overlaps, s.penetration, s.displacement]
                } else {
                    [s.displacement, s.overlaps, s.penetration]
                }
            };
            let mut minimum = [u64::MAX; 3];
            let mut first_move_minimum = minimum;
            let mut count = 0;
            configurations(&choices, &mut Vec::new(), &mut |pos| {
                let k = key(measure(pos, &targets, &radii));
                minimum = minimum.min(k);
                if pos
                    .iter()
                    .zip(&choices)
                    .filter(|(p, xs)| **p != xs[0])
                    .count()
                    <= 1
                {
                    first_move_minimum = first_move_minimum.min(k);
                }
                count += 1;
            });
            for budget in [1, 5, 12, 37, 100_000] {
                let r: Value = json!({"version":1,"chart":"StreamPhysicsFrame","width":32,
                    "height":32,"gravity":{"x":0,"y":0},"ticks":0,
                    "priority":priority,"budget":budget,"bodies":bodies});
                let report = solve_json(r.to_string().as_bytes()).unwrap();
                for stage in [&report.authored, &report.local, &report.optimized] {
                    assert_eq!(stage.score, measure(&stage.positions, &targets, &radii));
                    assert!(stage
                        .positions
                        .iter()
                        .zip(&choices)
                        .all(|(p, xs)| xs.contains(p)));
                }
                assert_eq!(report.search_space, Some(count));
                assert!(key(report.optimized.score) <= key(report.local.score));
                assert!(key(report.local.score) <= key(report.authored.score));
                assert!(key(report.optimized.score) >= minimum);
                if count <= budget as u64 {
                    assert_eq!(key(report.optimized.score), minimum);
                    assert_eq!(key(report.local.score), first_move_minimum);
                }
            }
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
use proptest::prelude::*;
use semiotic_chart_core::layout_kernel::LayoutKernel;

#[cfg(not(target_arch = "wasm32"))]
proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn finite_placement_certificate_encloses_cartesian_optimum(
        input in prop::collection::vec((prop::array::uniform6(8i32..=24),1i32..=8),1..=6),
        budget in 1u32..67, separation in any::<bool>(),
    ) {
        let mut choices = Vec::new();
        let mut targets = Vec::new();
        let mut radii = Vec::new();
        let mut bodies = Vec::new();
        for (id, ([x, y, xx, yy, tx, ty], radius)) in input.into_iter().enumerate() {
            let center = point(x, y);
            let alternative = point(xx, yy);
            let target = point(tx, ty);
            let mut options = vec![center];
            if center != alternative {
                options.push(alternative)
            }
            bodies.push(
                json!({"id":id.to_string(),"position":center,"alternatives":&options[1..],
                    "radius":radius,"target":target,"velocity":{"x":0,"y":0}}),
            );
            choices.push(options);
            targets.push(target);
            radii.push(radius);
        }
        let request:semiotic4_physics::Request=serde_json::from_value(json!({"version":1,"chart":"StreamPhysicsFrame",
                "width":32,"height":32,"ticks":0,"gravity":{"x":0,"y":0},"bodies":bodies,"budget":budget,
                "priority": if separation {"separation"} else {"fidelity"}})).unwrap();
        let (result, _invariants, _telemetry) = request.layout().unwrap();
        let score = |s: Score| {
            if separation {
                [s.overlaps, s.penetration, s.displacement]
            } else {
                [s.displacement, s.overlaps, s.penetration]
            }
        };
        let mut optimum = [u64::MAX; 3];
        configurations(&choices, &mut Vec::new(), &mut |placement| {
            optimum = optimum.min(score(measure(placement, &targets, &radii)));
        });
        let best = &result.optimized;
        prop_assert_eq!(best.positions.len(), choices.len());
        prop_assert!(best
            .positions
            .iter()
            .zip(&choices)
            .all(|(p, options)| options.contains(p)));
        prop_assert_eq!(best.score, measure(&best.positions, &targets, &radii));
        prop_assert!(optimum <= score(best.score));
        if result.status == "exhaustive" {
            prop_assert_eq!(optimum, score(best.score));
        }
        #[cfg(debug_assertions)]
        {
            prop_assert_eq!(_invariants.hard_violations, 0);
            prop_assert_eq!(_telemetry.objective_cost, Some(score(best.score)[0].into()));
            prop_assert!(_telemetry.certified_lower_bound <= optimum[0].into());
            prop_assert_eq!(_telemetry.iterations_used, result.evaluated as usize);
        }
    }
}
