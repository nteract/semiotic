#![cfg(not(target_arch = "wasm32"))]

use proptest::prelude::*;
use semiotic4_network::author::optimal_layout_json;
use serde_json::{json, Value};

type Edge = (usize, usize, u64);
type Point = (i32, i32);

fn orientation(a: Point, b: Point, c: Point) -> i32 {
    ((b.0 - a.0) * (c.1 - a.1) - (b.1 - a.1) * (c.0 - a.0)).signum()
}

// Three layers, two nodes per layer. Bits specify which authored pairs to reverse.
// A strict interior crossing has opposite orientations on both directed segments.
fn metrics(mask: u8, edges: &[Edge]) -> [u64; 3] {
    let position = |v: usize| {
        (
            (v / 2) as i32,
            ((v % 2) as u8 ^ ((mask >> (v / 2)) & 1)) as i32,
        )
    };
    let mut result = [0, 0, u64::from(mask.count_ones())];
    for (i, &(a, b, ab)) in edges.iter().enumerate() {
        let (a, b) = (position(a), position(b));
        for &(c, d, cd) in &edges[..i] {
            let (c, d) = (position(c), position(d));
            if orientation(a, b, c) * orientation(a, b, d) < 0
                && orientation(c, d, a) * orientation(c, d, b) < 0
            {
                result[0] += 1;
                result[1] += ab.min(cd);
            }
        }
    }
    result
}

fn certified(edges: &[Edge], prices: [u64; 3], fixed: u8, report: &Value) -> bool {
    let Some(order) = report["order"].as_array() else {
        return false;
    };
    if order.len() != 3 {
        return false;
    }
    let mut mask = 0;
    let Some(nodes) = report["scene"]["nodes"].as_array() else {
        return false;
    };
    if nodes.len() != 6 {
        return false;
    }
    for (layer, names) in order.iter().enumerate() {
        let pair = [(2 * layer).to_string(), (2 * layer + 1).to_string()];
        let Some(names) = names.as_array() else {
            return false;
        };
        let flipped = names.iter().eq(pair.iter().rev());
        if !flipped && names.iter().ne(pair.iter()) {
            return false;
        }
        mask |= u8::from(flipped) << layer;
        let y = |id: &Value| {
            nodes
                .iter()
                .find(|node| node["id"] == *id)?
                .get("y")?
                .as_f64()
        };
        if !matches!((y(&names[0]),y(&names[1])),(Some(first),Some(second)) if first < second) {
            return false;
        }
    }
    if mask & fixed != 0 {
        return false;
    }
    let cost = |m: [u64; 3]| {
        m.into_iter()
            .zip(prices)
            .map(|(metric, price)| metric * price)
            .sum::<u64>()
    };
    let actual = metrics(mask, edges);
    let incumbent = cost(actual);
    let optimum = (0..8)
        .filter(|candidate| candidate & fixed == 0)
        .map(|candidate| cost(metrics(candidate, edges)))
        .min()
        .unwrap();
    let Some(lower) = report["lowerBound"].as_u64() else {
        return false;
    };
    lower <= optimum
        && optimum <= incumbent
        && report["upperBound"] == incumbent
        && report["metrics"]
            == json!({"crossings":actual[0],"crossingFlow":actual[1],"reversedPairs":actual[2]})
        && report["gap"] == incumbent - lower
        && report["optimal"] == (incumbent == lower)
}

#[test]
fn malformed_order_and_scene_witnesses_return_false() {
    let nodes: Vec<_> = (0..6)
        .map(|i| json!({"id":i.to_string(),"layer":i/2}))
        .collect();
    let bytes = serde_json::to_vec(
        &json!({"kind":"dag-optimal","nodes":nodes,"edges":[],"includeScene":true}),
    )
    .unwrap();
    let (valid, _, _) = optimal_layout_json(&bytes).unwrap();
    assert!(certified(&[], [1, 0, 0], 0, &valid));

    let mut missing = valid.clone();
    missing.as_object_mut().unwrap().remove("order");
    assert!(!certified(&[], [1, 0, 0], 0, &missing));
    for (pointer, replacement) in [
        ("/order", Value::Null),
        ("/order", json!("0,1")),
        ("/order/0", json!(0)),
        ("/order/0", json!([])),
        ("/order/1", json!(["2", "2"])),
        ("/order/0/0", json!(7)),
        ("/scene/nodes", Value::Null),
        ("/scene/nodes/0/y", json!("bad")),
        ("/lowerBound", json!(-1)),
    ] {
        let mut forged = valid.clone();
        *forged.pointer_mut(pointer).unwrap() = replacement;
        assert!(!certified(&[], [1, 0, 0], 0, &forged), "{pointer}");
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn certified_bounds_enclose_every_legal_dag_or_sankey_order(
        specs in prop::collection::vec((0usize..3,0usize..2,0usize..2,1u64..10),0..=14),
        fixed in 0u8..8, prices in prop::array::uniform3(0u64..15), budget in 0u64..66, sankey in any::<bool>(),
    ) {
        let nodes: Vec<_> = (0..6)
            .map(|i| json!({"id":i.to_string(),"layer":i/2}))
            .collect();
        let edges: Vec<Edge> = specs
            .into_iter()
            .map(|(strip, src, dst, value)| {
                let (left, right) = if strip == 2 && !sankey {
                    (0, 2)
                } else {
                    (strip % 2, strip % 2 + 1)
                };
                (2 * left + src, 2 * right + dst, value)
            })
            .collect();
        let wire: Vec<_> = edges
            .iter()
            .enumerate()
            .map(|(i, (s, t, v))| {
                json!({"id":i.to_string(),
                "source":s.to_string(),"target":t.to_string(),"value":v})
            })
            .collect();
        let fixed_layers: Vec<_> = (0..3).filter(|&layer| fixed & (1 << layer) != 0).collect();
        let request = json!({"kind":if sankey {"sankey-optimal"} else {"dag-optimal"},"nodes":nodes,"edges":wire,
                "fixedLayers":fixed_layers, "costs":{"avoidCrossings":prices[0],"protectHeavyLinks":prices[1],"keepOrder":prices[2]},
                "searchBudget":budget,"includeScene":true});
        let (mut report, _status, _telemetry) =
            optimal_layout_json(&serde_json::to_vec(&request).unwrap()).unwrap();
        #[cfg(debug_assertions)]
        {
            prop_assert_eq!(_status.hard_violations, 0);
            prop_assert_eq!(
                _telemetry.objective_cost,
                Some(report["upperBound"].as_u64().unwrap().into())
            );
            prop_assert_eq!(
                _telemetry.certified_lower_bound,
                report["lowerBound"].as_u64().unwrap().into()
            );
        }
        prop_assert!(certified(&edges, prices, fixed, &report));
        report["lowerBound"] = json!(report["upperBound"].as_u64().unwrap() + 1);
        prop_assert!(!certified(&edges, prices, fixed, &report));
    }
}
