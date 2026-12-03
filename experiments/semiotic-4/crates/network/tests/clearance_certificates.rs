#![cfg(not(target_arch = "wasm32"))]

use proptest::prelude::*;
use semiotic4_network::author::optimal_layout_json;
use semiotic_chart_core::layout_kernel::Cost;
use serde_json::{json, Value};

// Each margin or pair gives one necessary and sufficient lower bound on the
// squared expansion, including non-shrinking. Enumerate them without pruning.
fn required_scale(disks: &[Value], pad: i64) -> Option<Cost> {
    let mut largest = Cost::from(1);
    let mut check = |need: i64, distance_squared: i64| {
        if distance_squared == 0 {
            return None;
        }
        largest = largest.max(Cost::ratio(need.pow(2) as u64, distance_squared as u64));
        Some(())
    };
    for (i, d) in disks.iter().enumerate() {
        let [x, y, r] = ["xMilli", "yMilli", "outerRadiusMilli"].map(|k| d[k].as_i64().unwrap());
        for margin in [x, 600000 - x, y, 400000 - y] {
            check(r + pad, margin.max(0).pow(2))?;
        }
        for other in &disks[..i] {
            let dx = x - other["xMilli"].as_i64().unwrap();
            let dy = y - other["yMilli"].as_i64().unwrap();
            check(
                r + other["outerRadiusMilli"].as_i64().unwrap() + pad,
                dx.pow(2) + dy.pow(2),
            )?;
        }
    }
    Some(largest)
}

fn exact_ratio(value: &Value) -> Option<Cost> {
    let (num, den) = (value["numerator"].as_u64()?, value["denominator"].as_u64()?);
    (den > 0).then(|| Cost::ratio(num, den))
}

fn witness_attains(disks: &[Value], pad: i64, witness: &Value, expected: Option<Cost>) -> bool {
    let find = |id: &Value| disks.iter().find(|disk| &disk["id"] == id);
    let kind = witness["kind"].as_str();
    let (distance_squared, required) = match kind {
        Some("base") => return expected == Some(1.into()),
        Some("pair" | "coincident") => {
            let Some(ids) = witness["nodes"].as_array() else {
                return false;
            };
            if ids.len() != 2 || ids[0] == ids[1] {
                return false;
            }
            let (Some(a), Some(b)) = (find(&ids[0]), find(&ids[1])) else {
                return false;
            };
            let distance = ["xMilli", "yMilli"]
                .iter()
                .map(|k| (a[k].as_i64().unwrap() - b[k].as_i64().unwrap()).pow(2))
                .sum::<i64>();
            if (kind == Some("coincident")) != (distance == 0) {
                return false;
            }
            (
                distance,
                a["outerRadiusMilli"].as_i64().unwrap()
                    + b["outerRadiusMilli"].as_i64().unwrap()
                    + pad,
            )
        }
        Some("border") => {
            let Some(d) = find(&witness["node"]) else {
                return false;
            };
            let (x, y) = (d["xMilli"].as_i64().unwrap(), d["yMilli"].as_i64().unwrap());
            let margin = match witness["side"].as_str() {
                Some("left") => x,
                Some("right") => 600000 - x,
                Some("top") => y,
                Some("bottom") => 400000 - y,
                _ => return false,
            };
            (
                margin.max(0).pow(2),
                d["outerRadiusMilli"].as_i64().unwrap() + pad,
            )
        }
        _ => return false,
    };
    if distance_squared == 0 {
        return expected.is_none();
    }
    expected == Some(Cost::ratio(required.pow(2) as u64, distance_squared as u64))
}

fn certified(report: &Value, pad: i64) -> bool {
    let candidates = report["candidates"].as_array().unwrap();
    let mut cheapest = None;
    for c in candidates {
        let disks = c["nodes"].as_array().unwrap();
        let need = required_scale(disks, pad);
        if need != exact_ratio(&c["scaleSquared"])
            || !witness_attains(disks, pad, &c["witness"], need)
        {
            return false;
        }
        let Some(bound) = need else {
            if !c["scaleTicks"].is_null() {
                return false;
            }
            continue;
        };
        let Some(ticks) = c["scaleTicks"].as_u64() else {
            return false;
        };
        if ticks == 0
            || Cost::ratio(ticks.pow(2), 1_000_000) < bound
            || Cost::ratio((ticks - 1).pow(2), 1_000_000) >= bound
        {
            return false;
        }
        cheapest = Some(cheapest.map_or(bound, |previous: Cost| previous.min(bound)));
    }
    let Some(selected) = report["selected"]
        .as_u64()
        .and_then(|i| candidates.get(i as usize))
    else {
        return false;
    };
    exact_ratio(&report["scaleSquared"]) == cheapest
        && report["witness"] == selected["witness"]
        && report["scaleSquared"] == selected["scaleSquared"]
        && report["feasible"] == cheapest.is_some()
        && report["upperBound"] == selected["scaleTicks"]
        && report["lowerBound"] == report["upperBound"]
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn force_and_orbit_scale_satisfies_all_pairs_and_borders(
        values in prop::collection::vec(1u32..513,1..=7), padding in 0u32..=128,
        connections in prop::collection::vec((0usize..7,0usize..7),0..=8), candidates in any::<bool>(),
    ) {
        let n = values.len();
        let nodes: Vec<_> = values
            .iter()
            .enumerate()
            .map(|(i, v)| json!({"id":i.to_string(),"group":(i%2).to_string(),"value":v}))
            .collect();
        let edges:Vec<_>=connections.into_iter().enumerate().map(|(i,(a,b))|json!({"id":i.to_string(),"source":(a%n).to_string(),"target":(b%n).to_string()})).collect();
        for kind in ["force-optimal", "orbit-optimal"] {
            let mut selected_nodes = nodes.clone();
            let selected_edges = if kind == "orbit-optimal" {
                for (i, node) in selected_nodes.iter_mut().enumerate() {
                    if 2 * i + 1 < n {
                        node.as_object_mut().unwrap().remove("value");
                    }
                    if i > 0 {
                        node["parent"] = json!(((i - 1) / 2).to_string());
                    }
                }
                &[][..]
            } else {
                &edges[..]
            };
            let input = json!({"kind":kind,"nodes":selected_nodes,"edges":selected_edges,"padding":padding,"layout":if candidates {"candidates"} else {"authored"}});
            let (mut report, _status, _telemetry) =
                optimal_layout_json(&serde_json::to_vec(&input).unwrap()).unwrap();
            prop_assert!(certified(&report, i64::from(padding) * 1000));
            #[cfg(debug_assertions)]
            {
                prop_assert_eq!(
                    _telemetry.objective_cost,
                    exact_ratio(&report["scaleSquared"])
                );
                prop_assert_eq!(
                    _status.hard_violations,
                    usize::from(report["feasible"] == false)
                );
            }
            report["candidates"][0]["witness"] = json!({"kind":"border","node":"missing","side":"left"});
            prop_assert!(!certified(&report, i64::from(padding) * 1000));
        }
    }
}
