#![cfg(not(target_arch = "wasm32"))]

use proptest::prelude::*;
use semiotic4_static::annotation_placement::solve_layout_json;
use serde_json::{json, Value};

const SLOTS: [&str; 8] = ["ne", "nw", "se", "sw", "e", "w", "n", "s"];
type Rect = [i32; 4];

fn wire([x, y, width, height]: Rect) -> Value {
    json!({"x":x,"y":y,"width":width,"height":height})
}

fn overlap([x, y, w, h]: Rect, [xx, yy, ww, hh]: Rect) -> i32 {
    ((x + w).min(xx + ww) - x.max(xx)).max(0) * ((y + h).min(yy + hh) - y.max(yy)).max(0)
}

#[derive(Debug)]
struct Label {
    anchor: Rect,
    priority: u8,
    preferred: Option<usize>,
    previous: Option<usize>,
    allowance: i32,
}

impl Label {
    fn wire(&self, id: usize) -> Value {
        let mut obj = wire(self.anchor);
        obj["id"] = json!(id.to_string());
        obj["priority"] = json!(self.priority);
        obj["preferred"] = json!(self.preferred.map(|i| SLOTS[i]));
        obj["previous"] = json!(self.previous.map(|i| SLOTS[i]));
        obj["allowedDataOverlap"] = json!(self.allowance);
        obj
    }

    fn rectangle(&self, slot: &str, gap: i32) -> Rect {
        let [x, y, w, h] = self.anchor;
        let left = if slot.contains('w') {
            x - w - gap
        } else if slot.contains('e') {
            x + gap
        } else {
            x - w / 2
        };
        let top = if slot.contains('n') {
            y - h - gap
        } else if slot.contains('s') {
            y + gap
        } else {
            y - h / 2
        };
        [left, top, w, h]
    }
}

fn certified(
    labels: &[Label],
    obstacles: &[Rect],
    reserved: &[Rect],
    gap: i32,
    report: &Value,
) -> bool {
    let bounds = [0, 0, 32, 24];
    let Some(placements) = report["placements"].as_array() else {
        return false;
    };
    if placements.len() != labels.len() {
        return false;
    }
    let mut order: Vec<_> = (0..labels.len()).collect();
    order.sort_by_key(|&id| (std::cmp::Reverse(labels[id].priority), id));
    let mut occupied = reserved.to_vec();
    for (p, id) in placements.iter().zip(order) {
        let label = &labels[id];
        let mut preference: Vec<_> = (0..8).collect();
        if let Some(i) = label.preferred {
            preference.remove(i);
            preference.insert(0, i);
        }
        let (best, rect, raw, slot) = preference
            .into_iter()
            .enumerate()
            .map(|(rank, i)| {
                let rect = label.rectangle(SLOTS[i], gap);
                let raw: i32 = obstacles.iter().map(|&o| overlap(o, rect)).sum();
                let score = [
                    rect[2] * rect[3] - overlap(rect, bounds),
                    occupied.iter().map(|&o| overlap(o, rect)).sum(),
                    (raw - label.allowance).max(0),
                    i32::from(label.previous.is_some_and(|j| i != j)),
                    rank as i32,
                ];
                (score, rect, raw, SLOTS[i])
            })
            .min_by_key(|candidate| candidate.0)
            .unwrap();
        if p["rect"] != wire(rect)
            || p["id"] != id.to_string()
            || p["slot"] != slot
            || p["dataOverlap"] != raw
            || p["score"] != json!(best)
        {
            return false;
        }
        occupied.push(rect);
    }
    true
}

fn rects(max: usize) -> impl Strategy<Value = Vec<Rect>> {
    prop::collection::vec(
        (-4..36, -4..28, 0..24, 0..24).prop_map(|(x, y, w, h)| [x, y, w, h]),
        0..=max,
    )
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn certificate_agrees_with_each_of_eight_positions(
        bounds in prop::collection::vec(((-4..36,-4..28,1..18,1..18),0u8..3,prop::option::of(0usize..8),prop::option::of(0usize..8),0..128),1..=4),
        obstacles in rects(28), reserved in rects(3), gap in 0i32..5,
    ) {
        let labels: Vec<_> = bounds
            .into_iter()
            .map(
                |((x, y, w, h), priority, preferred, previous, allowance)| Label {
                    anchor: [x, y, w, h],
                    priority,
                    preferred,
                    previous,
                    allowance,
                },
            )
            .collect();
        let request = json!({"bounds":wire([0,0,32,24]), "gap":gap,
                "obstacles":obstacles.iter().copied().map(wire).collect::<Vec<_>>(),
                "reservedLabels":reserved.iter().copied().map(wire).collect::<Vec<_>>(),
                "labels":labels.iter().enumerate().map(|(id,label)|label.wire(id)).collect::<Vec<_>>()});
        let (bytes, _status, _telemetry) =
            solve_layout_json(&serde_json::to_vec(&request).unwrap()).unwrap();
        let mut result: Value = serde_json::from_slice(&bytes).unwrap();
        #[cfg(debug_assertions)]
        {
            let placements = result["placements"].as_array().unwrap();
            let cost = placements
                .iter()
                .map(|p| p["score"][0].as_u64().unwrap())
                .sum::<u64>();
            let violations = placements
                .iter()
                .filter(|p| p["score"][0] != 0 || p["score"][1] != 0)
                .count();
            prop_assert_eq!(_telemetry.objective_cost, Some(cost.into()));
            prop_assert_eq!(_telemetry.certified_lower_bound, 0.into());
            prop_assert_eq!(_status.hard_violations, violations);
        }
        prop_assert!(certified(&labels, &obstacles, &reserved, gap, &result));
        result["placements"][0]["rect"]["x"] = json!(999);
        prop_assert!(!certified(&labels, &obstacles, &reserved, gap, &result));
    }
}
