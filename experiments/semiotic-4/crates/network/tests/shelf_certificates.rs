#![cfg(not(target_arch = "wasm32"))]

use proptest::prelude::*;
use semiotic4_network::author::optimal_layout_json;
use serde_json::{json, Value};
use std::cmp::Ordering;

fn ids(weights: &[u64]) -> Vec<String> {
    (0..weights.len()).map(|i| i.to_string()).collect()
}

fn shelves(witness: &Value, ids: &[String]) -> Option<Vec<std::ops::Range<usize>>> {
    let mut start = 0;
    let mut ranges = Vec::new();
    for shelf in witness.as_array()? {
        let row = shelf.as_array()?;
        let end = start + row.len();
        if row.is_empty() || row.iter().ne(ids.get(start..end)?.iter()) {
            return None;
        }
        ranges.push(start..end);
        start = end;
    }
    (start == ids.len()).then_some(ranges)
}

fn circle_certified(weights: &[u64], width: u64, gap: u64, report: &Value) -> bool {
    let diameters: Vec<_> = weights
        .iter()
        .map(|&v| (2.0 * (v as f64).sqrt()).ceil() as u64)
        .collect();
    let Some(rows) = shelves(&report["shelves"], &ids(weights)) else {
        return false;
    };
    let row_height = |r: &std::ops::Range<usize>| {
        let ds = &diameters[r.clone()];
        let used = ds.iter().sum::<u64>() + (ds.len() - 1) as u64 * gap;
        (used <= width).then_some(*ds.iter().max().unwrap())
    };
    let Some(heights): Option<Vec<_>> = rows.iter().map(row_height).collect() else {
        return false;
    };
    let height = heights.iter().sum::<u64>() + (rows.len() - 1) as u64 * gap;
    // Every legal cut mask is an ordered shelf partition, independently of the solver's DP.
    let optimum = (0..1 << (weights.len() - 1))
        .filter_map(|cuts: usize| {
            let mut start = 0;
            let mut height = 0;
            for end in 1..=weights.len() {
                if end == weights.len() || cuts & (1 << (end - 1)) != 0 {
                    height += row_height(&(start..end))? + if start > 0 { gap } else { 0 };
                    start = end;
                }
            }
            Some(height)
        })
        .min()
        .unwrap();
    if report["upperBound"] != height
        || report["lowerBound"] != optimum
        || height != optimum
        || report["gap"] != 0
        || report["optimal"] != true
        || report["metrics"]["height"] != height
        || report["diameters"] != json!(diameters)
    {
        return false;
    }
    let marks = report["scene"]["nodes"].as_array().unwrap();
    if marks.len() != weights.len() {
        return false;
    }
    let mut disks: Vec<(f64, f64, f64)> = Vec::new();
    for (i, mark) in marks.iter().enumerate() {
        let (Some(x), Some(y), Some(r)) =
            (mark["x"].as_f64(), mark["y"].as_f64(), mark["r"].as_f64())
        else {
            return false;
        };
        let expected_id = i.to_string();
        if mark["id"] != expected_id
            || r <= 0.
            || (r * r - weights[i] as f64).abs() > 1e-8
            || x - r < 12. - 1e-8
            || y - r < 12. - 1e-8
            || x + r > 12. + width as f64 + 1e-8
            || y + r > 12. + height as f64 + 1e-8
            || disks
                .iter()
                .any(|&(xx, yy, rr)| (x - xx).hypot(y - yy) + 1e-8 < r + rr + gap as f64)
        {
            return false;
        }
        disks.push((x, y, r));
    }
    true
}

#[derive(Clone, Copy, Debug)]
struct Aspect(u64, u64);

impl PartialEq for Aspect {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other) == Ordering::Equal
    }
}
impl Eq for Aspect {}

impl Ord for Aspect {
    fn cmp(&self, other: &Self) -> Ordering {
        (u128::from(self.0) * u128::from(other.1)).cmp(&(u128::from(self.1) * u128::from(other.0)))
    }
}
impl PartialOrd for Aspect {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn aspect(value: &Value) -> Option<Aspect> {
    let n = value["numerator"].as_str()?.parse().ok()?;
    let d = value["denominator"].as_str()?.parse().ok()?;
    (n > 0 && d > 0).then_some(Aspect(n, d))
}

fn strip_aspect(weights: &[u64], total: u64, across: u64, deep: u64) -> Aspect {
    let sum = weights.iter().sum::<u64>();
    weights
        .iter()
        .map(|w| {
            let (a, b) = (across * total * w, deep * sum * sum);
            Aspect(a.max(b), a.min(b))
        })
        .max()
        .unwrap()
}

fn treemap_certified(
    weights: &[u64],
    width: u64,
    height: u64,
    allowed: &str,
    report: &Value,
) -> bool {
    let total = weights.iter().sum();
    let Some(lower) = aspect(&report["lowerBound"]) else {
        return false;
    };
    let Some(upper) = aspect(&report["upperBound"]) else {
        return false;
    };
    if lower.cmp(&upper) != Ordering::Equal || report["gap"] != 0 || report["optimal"] != true {
        return false;
    }
    let selected = report["axis"].as_str().unwrap_or("");
    if !["horizontal", "vertical"].contains(&selected)
        || (allowed != "either" && selected != allowed)
    {
        return false;
    }
    let Some(rows) = shelves(&report["strips"], &ids(weights)) else {
        return false;
    };
    for (name, across, deep) in [("horizontal", width, height), ("vertical", height, width)] {
        if allowed != "either" && allowed != name {
            continue;
        }
        if selected == name {
            let primal = rows
                .iter()
                .map(|r| strip_aspect(&weights[r.clone()], total, across, deep))
                .max()
                .unwrap();
            if primal.cmp(&upper) != Ordering::Equal {
                return false;
            }
        }
        // A path from prefix 0 to n witnesses a complete partition beating the claimed bound.
        let mut reachable = vec![false; weights.len() + 1];
        reachable[0] = true;
        for end in 1..=weights.len() {
            reachable[end] = (0..end).any(|start| {
                reachable[start] && strip_aspect(&weights[start..end], total, across, deep) < lower
            });
        }
        if reachable[weights.len()] {
            return false;
        }
    }
    let Some(marks) = report["scene"]["nodes"].as_array() else {
        return false;
    };
    if marks.len() != weights.len() {
        return false;
    }
    let mut boxes: Vec<[f64; 4]> = Vec::new();
    for (i, mark) in marks.iter().enumerate() {
        let [Some(x), Some(y), Some(w), Some(h)] =
            ["left", "top", "width", "height"].map(|k| mark[k].as_f64())
        else {
            return false;
        };
        let area = width as f64 * height as f64 * weights[i] as f64 / total as f64;
        let expected_id = i.to_string();
        if mark["id"] != expected_id
            || w <= 0.
            || h <= 0.
            || (w * h - area).abs() > 1e-8 * area.max(1.)
            || x < -1e-8
            || y < -1e-8
            || x + w > width as f64 + 1e-8
            || y + h > height as f64 + 1e-8
            || (w / h).max(h / w) > upper.0 as f64 / upper.1 as f64 + 1e-8
            || boxes.iter().any(|&[xx, yy, ww, hh]| {
                x + 1e-8 < xx + ww && xx + 1e-8 < x + w && y + 1e-8 < yy + hh && yy + 1e-8 < y + h
            })
        {
            return false;
        }
        boxes.push([x, y, w, h]);
    }
    true
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn circle_shelves_are_feasible_and_minimum_height(
        weights in prop::collection::vec(1u64..129, 1..=8), gap in 0u64..9, extra in 0u64..90, uniform in any::<bool>(),
    ) {
        let mut weights = weights;
        if uniform {
            let w = weights[0];
            weights.fill(w)
        }
        let width = (2. * (*weights.iter().max().unwrap() as f64).sqrt()).ceil() as u64 + extra;
        let nodes: Vec<_> = weights
            .iter()
            .enumerate()
            .map(|(id, &value)| json!({"id":id.to_string(),"value":value}))
            .collect();
        let request = json!({"kind":"circlepack-optimal","nodes":nodes,"width":width,"clearance":gap,"includeScene":true});
        let (mut result, _status, _telemetry) =
            optimal_layout_json(&serde_json::to_vec(&request).unwrap()).unwrap();
        #[cfg(debug_assertions)]
        {
            let optimum = result["upperBound"].as_u64().unwrap().into();
            prop_assert_eq!(_status.hard_violations, 0);
            prop_assert_eq!(_telemetry.objective_cost, Some(optimum));
            prop_assert_eq!(_telemetry.certified_lower_bound, optimum);
        }
        prop_assert!(circle_certified(&weights, width, gap, &result));
        result["lowerBound"] = json!(result["lowerBound"].as_u64().unwrap() + 1);
        prop_assert!(!circle_certified(&weights, width, gap, &result));
    }

    #[test]
    fn treemap_strips_tile_the_viewport_and_attain_the_lower_bound(
        weights in prop::collection::vec(1u64..1025, 1..=8), width in 1u64..4097, height in 1u64..4097,
        axis in 0usize..3, uniform in any::<bool>(),
    ) {
        let mut weights = weights;
        if uniform {
            let w = weights[0];
            weights.fill(w)
        }
        let axis = ["horizontal", "vertical", "either"][axis];
        let mut nodes = vec![json!({"id":"root"})];
        nodes.extend(
            weights
                .iter()
                .enumerate()
                .map(|(id, &value)| json!({"id":id.to_string(),"parent":"root","value":value})),
        );
        let request = json!({"kind":"treemap-optimal","nodes":nodes,"width":width,"height":height,"axis":axis,"includeScene":true});
        let (mut result, _status, _telemetry) =
            optimal_layout_json(&serde_json::to_vec(&request).unwrap()).unwrap();
        #[cfg(debug_assertions)]
        {
            let aspect = aspect(&result["upperBound"]).unwrap();
            let optimum = semiotic_chart_core::layout_kernel::Cost::ratio(aspect.0, aspect.1);
            prop_assert_eq!(_status.hard_violations, 0);
            prop_assert_eq!(_telemetry.objective_cost, Some(optimum));
            prop_assert_eq!(_telemetry.certified_lower_bound, optimum);
        }
        prop_assert!(treemap_certified(&weights, width, height, axis, &result));
        // Forge both bounds together so a mere equality check would accept this certificate.
        result["upperBound"] = json!({"numerator":"999999999","denominator":"1"});
        result["lowerBound"] = result["upperBound"].clone();
        prop_assert!(!treemap_certified(&weights, width, height, axis, &result));
    }
}
