use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Write;
use std::process::{Command, Stdio};

fn via_cli(request: &Value) -> Value {
    let mut child = Command::new(env!("CARGO_BIN_EXE_semiotic4-network"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(request).unwrap())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).unwrap()
}

type Point = (i64, i64);

// Cross product sign tells which side of the line AB contains point P. Two
// finite segments intersect properly precisely when each separates the other's
// endpoints. This oracle needs no common x interval or interpolated height.
fn orientation(a: Point, b: Point, p: Point) -> i64 {
    ((b.0 - a.0) * (p.1 - a.1) - (b.1 - a.1) * (p.0 - a.0)).signum()
}

fn geometric_costs(order: &Value, edges: &Value) -> (u64, u64) {
    let mut positions = HashMap::new();
    for (x, column) in order.as_array().unwrap().iter().enumerate() {
        for (y, id) in column.as_array().unwrap().iter().enumerate() {
            assert!(positions
                .insert(id.as_str().unwrap(), (x as i64, y as i64))
                .is_none());
        }
    }
    let segments: Vec<_> = edges
        .as_array()
        .unwrap()
        .iter()
        .map(|edge| {
            (
                positions[edge["source"].as_str().unwrap()],
                positions[edge["target"].as_str().unwrap()],
            )
        })
        .collect();
    let mut crossings = 0;
    let mut obstructions = 0;
    for (i, &(a, b)) in segments.iter().enumerate() {
        for &p in positions.values() {
            if a.0 < p.0 && p.0 < b.0 && orientation(a, b, p) == 0 {
                obstructions += 1;
            }
        }
        for &(c, d) in &segments[..i] {
            let (abc, abd) = (orientation(a, b, c), orientation(a, b, d));
            if abc * abd < 0 && orientation(c, d, a) * orientation(c, d, b) < 0 {
                crossings += 1;
            }
            if abc == 0 && abd == 0 && a.0.max(c.0) < b.0.min(d.0) {
                obstructions += 1;
            }
        }
    }
    (crossings, obstructions)
}

fn check_stages(request: &Value, result: &Value) {
    for stage in ["authored", "local", "optimized"] {
        let (crossings, obstructions) = geometric_costs(&result[stage]["order"], &request["edges"]);
        assert_eq!(
            result[stage]["score"]["crossings"].as_u64(),
            Some(crossings),
            "{stage}"
        );
        assert_eq!(
            result[stage]["score"]["obstructions"].as_u64(),
            Some(obstructions),
            "{stage}"
        );
    }
}

#[test]
fn every_gallery_dag_order_agrees_with_orientation_predicate_via_cli() {
    let fixture: Value =
        serde_json::from_str(include_str!("../../../fixtures/network/dag.json")).unwrap();
    let mut observed = Vec::new();
    let mut minimum = u64::MAX;
    for mask in 0..8 {
        let mut request = fixture.clone();
        let columns = request["nodes"].as_array_mut().unwrap().chunks_exact_mut(2);
        assert_eq!(columns.len(), 3);
        for (column, block) in columns.enumerate() {
            if mask & (1 << column) != 0 {
                block.reverse();
            }
        }
        let result = via_cli(&request);
        assert_eq!(result["evaluated"], 8);
        assert!(!observed.contains(&result["authored"]["order"]));
        observed.push(result["authored"]["order"].clone());
        check_stages(&request, &result);
        minimum = minimum.min(geometric_costs(&result["authored"]["order"], &request["edges"]).0);
    }
    assert_eq!(
        via_cli(&fixture)["optimized"]["score"]["crossings"],
        minimum
    );
    for (priority, expected) in [
        ("clearance", (2, 0)),
        ("crossings", (1, 4)),
        ("groups", (2, 0)),
    ] {
        let mut request = fixture.clone();
        request["priority"] = json!(priority);
        let result = via_cli(&request);
        assert_eq!(result["evaluated"], 8);
        check_stages(&request, &result);
        assert_eq!(
            geometric_costs(&result["optimized"]["order"], &request["edges"]),
            expected
        );
    }
}

#[test]
fn shared_endpoints_and_parallel_links_contribute_to_overlapping_paths() {
    let request = json!({"version":1,"kind":"dag","priority":"clearance","nodes":[
        {"id":"a","layer":0},{"id":"b","layer":1},{"id":"c","layer":2}
    ],"edges":[
        {"id":"long","source":"a","target":"c","value":1},
        {"id":"left","source":"a","target":"b","value":1},
        {"id":"right","source":"b","target":"c","value":1},
        {"id":"duplicate","source":"a","target":"c","value":1}
    ]});
    let result = via_cli(&request);
    check_stages(&request, &result);
    // Two long links run through b. Five pairs overlap. Left and right only meet at b.
    assert_eq!(result["optimized"]["score"]["obstructions"], 7);
}

#[test]
fn varied_dag_rectangles_agree_with_orientation_predicate_via_cli() {
    let heights = [4, 3, 5, 2, 4];
    // Fixed seed keeps failures reproducible without an extra dependency.
    let mut state = 21047u32;
    let mut sample = |n: usize| {
        state = state.wrapping_mul(1664525).wrapping_add(1013904223);
        ((u64::from(state) * n as u64) >> 32) as usize
    };
    let nodes: Vec<_> = heights
        .iter()
        .enumerate()
        .flat_map(|(x, &height)| {
            (0..height).map(move |y| json!({"id": format!("{x}.{y}"), "layer":x}))
        })
        .collect();
    for _ in 0..12 {
        let mut edges = Vec::new();
        for id in 0..30 {
            let x = sample(heights.len() - 1);
            let z = x + 1 + sample(heights.len() - x - 1);
            edges.push(
                json!({"id":id.to_string(),"source":format!("{x}.{}",sample(heights[x])),
                               "target":format!("{z}.{}",sample(heights[z])),"value":1}),
            );
        }
        let request = json!({"version":1,"kind":"dag","nodes":nodes,"edges":edges,"budget":24});
        let result = via_cli(&request);
        check_stages(&request, &result);
    }
}
