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
