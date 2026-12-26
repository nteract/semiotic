#![cfg(not(target_arch = "wasm32"))]

use proptest::prelude::*;
use semiotic4_network::author::author_json;
use serde_json::{json, Value};
use std::collections::BTreeMap;

fn close(actual: &Value, expected: f64) -> bool {
    (actual.as_f64().unwrap() - expected).abs() < 1e-10
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn inventory_matches_minimum_stock_and_timed_strips(
        transfers in prop::collection::vec((0usize..3, 1usize..3, 0u32..8, 1u32..4, 1i64..8), 1..10)
    ) {
        // Independent oracle. Batch by clock tick, then try every feasible
        // opening balance, including zero. Ties must admit same-tick reuse.
        let mut batches = vec![BTreeMap::<u32, (i64, i64)>::new(); 3];
        let mut edges = vec![];
        for (i, &(a, step, start, duration, amount)) in transfers.iter().enumerate() {
            let b = (a + step) % 3;
            batches[a].entry(start).or_default().1 += amount;
            batches[b].entry(start + duration).or_default().0 += amount;
            edges.push(json!({"id":i.to_string(), "source":a.to_string(), "target":b.to_string(),
                "startTime":start, "endTime":start+duration, "value":amount}));
        }
        let request = json!({"kind":"process","nodes":[{"id":"0"},{"id":"1"},{"id":"2"}],"edges":edges});
        let report = author_json(&serde_json::to_vec(&request).unwrap()).unwrap();
        let scene = &report["candidates"][report["ranking"]["selected"].as_u64().unwrap() as usize]["scene"];
        let inventory = &scene["inventory"];
        let lanes = inventory["lanes"].as_array().unwrap();
        let links = inventory["links"].as_array().unwrap();
        prop_assert_eq!(lanes.len(), batches.len());
        prop_assert_eq!(links.len(), transfers.len());
        let first = transfers.iter().map(|t| t.2).min().unwrap();
        let last = transfers.iter().map(|t| t.2+t.3).max().unwrap();
        let x = |t:u32| 0.05 + 0.9 * f64::from(t-first) / f64::from(last-first);
        let mut capacity = 0;
        for (lane, events) in lanes.iter().zip(batches) {
            let total: i64 = events.values().map(|pair| pair.1).sum();
            let opening = (0..=total).find(|&initial| {
                let mut stock = initial;
                events.values().all(|&(arrive, leave)| {
                    stock += arrive - leave;
                    stock >= 0
                })
            }).unwrap();
            let mut stock = opening;
            let mut peak = opening;
            let mut levels = vec![];
            let mut expected = vec![];
            let mut left = 0.;
            for (t, (arrive, leave)) in events {
                if stock > 0 { expected.push((left, x(t), stock)); }
                left = x(t);
                peak = peak.max(stock + arrive);
                stock += arrive - leave;
                levels.push(json!([t, stock]));
            }
            if stock > 0 { expected.push((left, 1., stock)); }
            prop_assert_eq!(&lane["opening"], opening);
            prop_assert_eq!(&lane["peak"], peak);
            prop_assert_eq!(&lane["closing"], stock);
            prop_assert_eq!(lane["levels"].as_array().unwrap(), &levels);
            let spans = lane["spans"].as_array().unwrap();
            prop_assert_eq!(spans.len(), expected.len());
            for (span, (a,b,q)) in spans.iter().zip(expected) {
                prop_assert!(close(&span["left"], a) && close(&span["right"], b));
                prop_assert_eq!(&span["amount"], q);
            }
            capacity += peak;
        }
        prop_assert!(close(&inventory["unit"], 0.75 / capacity as f64));
        for (strip, &(_, _, t, duration, amount)) in links.iter().zip(&transfers) {
            prop_assert!(close(&strip["left"], x(t)) && close(&strip["right"], x(t+duration)));
            prop_assert_eq!(&strip["amount"], amount);
        }
    }
}
