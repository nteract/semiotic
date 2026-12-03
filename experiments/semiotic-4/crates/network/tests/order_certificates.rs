#![cfg(not(target_arch = "wasm32"))]

use proptest::prelude::*;
use semiotic4_network::{author::optimal_layout_json, process_dp};
use serde_json::{json, Value};

type Edges = Vec<(usize, usize, u64)>;

fn permutations() -> Vec<[usize; 4]> {
    let mut orders = Vec::new();
    for a in 0..4 {
        for b in 0..4 {
            for c in 0..4 {
                if a != b && a != c && b != c {
                    orders.push([a, b, c, 6 - a - b - c]);
                }
            }
        }
    }
    orders
}

fn intervals(report: &Value, achieved: u64, minimum: u64) -> bool {
    let Some(lower) = report["lowerBound"].as_u64() else {
        return false;
    };
    lower <= minimum
        && minimum <= achieved
        && report["upperBound"] == achieved
        && report["gap"] == achieved - lower
        && report["optimal"] == (lower == achieved)
}

fn scores(order: &[usize; 4], edges: &Edges, groups: [u8; 4]) -> [u64; 6] {
    let mut row = [0usize; 4];
    for (position, &id) in order.iter().enumerate() {
        row[id] = position;
    }
    let mut inversions = 0;
    let mut gaps = 0;
    let mut travel = 0;
    let mut drift = 0;
    for a in 0..4 {
        drift += row[a].abs_diff(a) as u64;
        for b in 0..a {
            inversions += u64::from(row[a] < row[b]);
            if groups[a] == groups[b] {
                gaps += (row[a].abs_diff(row[b]) - 1) as u64;
            }
        }
    }
    let mut crossings = 0;
    let mut chord_pairs = std::collections::BTreeSet::new();
    for (index, &(a, b, v)) in edges.iter().enumerate() {
        travel += v * row[a].abs_diff(row[b]) as u64;
        let left = row[a].min(row[b]);
        let right = row[a].max(row[b]);
        for &(c, d, _) in &edges[..index] {
            if [c, d].iter().any(|id| *id == a || *id == b) {
                continue;
            }
            let inside = |vertex: usize| left < row[vertex] && row[vertex] < right;
            if inside(c) != inside(d) {
                crossings += 1;
                let e = (a.min(b), a.max(b));
                let f = (c.min(d), c.max(d));
                chord_pairs.insert((e.min(f), e.max(f)));
            }
        }
    }
    [
        crossings,
        chord_pairs.len() as u64,
        travel,
        gaps,
        inversions,
        drift,
    ]
}

fn order(report: &Value) -> Vec<usize> {
    report["order"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i.as_str().unwrap().parse().unwrap())
        .collect()
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn order_certificates_hold_over_every_four_node_permutation(
        edges in prop::collection::vec((0usize..4,0usize..4,1u64..12),0..=9),
        groups in prop::array::uniform4(0u8..3), prices in prop::array::uniform3(0u64..9), budget in 0usize..45,
    ) {
        let nodes: Vec<_> = (0..4)
            .map(|i| json!({"id":i.to_string(),"group":groups[i].to_string()}))
            .collect();
        let wire:Vec<_>=edges.iter().enumerate().map(|(i,(a,b,v))|json!({"id":i.to_string(),"source":a.to_string(),"target":b.to_string(),"value":v})).collect();
        let possibilities: Vec<_> = permutations()
            .into_iter()
            .map(|o| (o, scores(&o, &edges, groups)))
            .collect();
        let [p, q, r] = prices;
        for kind in [
            "arc-optimal",
            "radial-optimal",
            "chord-optimal",
            "matrix-optimal",
        ] {
            let cost = |[cross, chord, span, gaps, inv, _]: [u64; 6]| match kind {
                "matrix-optimal" => p * span + q * gaps + r * inv,
                "chord-optimal" => p * chord + r * inv,
                _ => p * cross + r * inv,
            };
            let weights = if kind == "matrix-optimal" {
                json!({"shortenLinks":p,"keepGroupsTogether":q,"keepOrder":r})
            } else {
                json!({"avoidCrossings":p,"keepOrder":r})
            };
            let request =
                json!({"kind":kind,"nodes":nodes,"edges":wire,"costs":weights,"searchBudget":budget});
            let (report, _, _) = optimal_layout_json(&serde_json::to_vec(&request).unwrap()).unwrap();
            let winner = order(&report);
            let achieved = possibilities
                .iter()
                .find(|(o, _)| winner == o)
                .map(|(_, s)| cost(*s))
                .unwrap();
            let minimum = possibilities.iter().map(|(_, s)| cost(*s)).min().unwrap();
            prop_assert!(intervals(&report, achieved, minimum));
        }
    }

    #[test]
    fn process_primal_and_bellman_certificate_agree_with_all_orders(
        input in prop::collection::vec((0usize..4,1usize..4,1u64..9),0..=9),
        groups in prop::array::uniform4(0u8..3), prices in prop::array::uniform3(0u64..9), budget in 0u32..45,
    ) {
        let edges: Edges = input
            .into_iter()
            .map(|(a, offset, v)| (a, (a + offset) % 4, v))
            .collect();
        let nodes: Vec<_> = (0..4)
            .map(|i| json!({"id":i.to_string(),"group":groups[i].to_string()}))
            .collect();
        let wire: Vec<_> = edges
            .iter()
            .enumerate()
            .map(|(i, (a, b, v))| {
                json!({"id":i.to_string(),"source":a.to_string(),"target":b.to_string(),"value":v,
                "startTime":i%3,"endTime":4+i%4})
            })
            .collect();
        let [p, q, r] = prices;
        let request = json!({"kind":"process-optimal","nodes":nodes,"edges":wire,"searchBudget":budget,
                "costs":{"shortenLinks":p,"keepGroupsTogether":q,"keepOrder":r}});
        let possibilities: Vec<_> = permutations()
            .into_iter()
            .map(|o| {
                let [_, _, span, gaps, _, drift] = scores(&o, &edges, groups);
                (o, p * span + q * gaps + r * drift)
            })
            .collect();
        let (report, _, _) = optimal_layout_json(&serde_json::to_vec(&request).unwrap()).unwrap();
        let winner = order(&report);
        let achieved = possibilities.iter().find(|(o, _)| winner == o).unwrap().1;
        let minimum = possibilities.iter().map(|(_, c)| *c).min().unwrap();
        prop_assert!(intervals(&report, achieved, minimum));
        let request =
            serde_json::from_value(json!({"kind":"process","version":1,"nodes":nodes,"edges":wire}))
                .unwrap();
        let weights = process_dp::StructuralWeights {
            span: p,
            group: q,
            displacement: r,
            per_transfer: 0,
        };
        let mut certificate = process_dp::solve(&request, weights, true).unwrap();
        prop_assert_eq!(certificate.objective, minimum);
        prop_assert!(process_dp::verify(&request, weights, &certificate).is_ok());
        certificate.table.as_mut().unwrap()[1] += 1;
        prop_assert!(process_dp::verify(&request, weights, &certificate).is_err());
    }

    #[test]
    fn hierarchy_bound_holds_for_every_sibling_reversal(
        groups in prop::array::uniform4(0u8..3), prices in prop::array::uniform2(0u64..11), budget in 0usize..75,
    ) {
        let [p, q] = prices;
        let mut nodes = vec![
            json!({"id":"0"}),
            json!({"id":"1","parent":"0"}),
            json!({"id":"2","parent":"0"}),
        ];
        nodes.extend((0..4).map(|n| {
            json!({"id":(3+n).to_string(),"parent":(1+n/2).to_string(),
                "group":groups[n].to_string(),"value":n+1})
        }));
        let choices: Vec<_> = (0u8..8)
            .map(|mask| {
                let mut traversal = vec![0];
                let mut leaves = vec![];
                for branch in [0, 1].map(|i| i ^ (mask as usize & 1)) {
                    traversal.push(1 + branch);
                    for row in [0, 1].map(|i| i ^ ((mask as usize >> (1 + branch)) & 1)) {
                        let leaf = 2 * branch + row;
                        traversal.push(3 + leaf);
                        leaves.push(groups[leaf]);
                    }
                }
                let switches = leaves.windows(2).filter(|pair| pair[0] != pair[1]).count() as u64;
                (traversal, p * switches + q * u64::from(mask.count_ones()))
            })
            .collect();
        let minimum = choices.iter().map(|(_, c)| *c).min().unwrap();
        for kind in ["tree-optimal", "cluster-optimal", "partition-optimal"] {
            let request = json!({"kind":kind,"nodes":nodes,"costs":{"keepGroupsTogether":p,"keepOrder":q},"searchBudget":budget});
            let (report, _, _) = optimal_layout_json(&serde_json::to_vec(&request).unwrap()).unwrap();
            let winner = order(&report);
            let achieved = choices.iter().find(|(o, _)| *o == winner).unwrap().1;
            prop_assert!(intervals(&report, achieved, minimum));
        }
    }
}
