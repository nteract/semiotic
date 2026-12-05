#![cfg(not(target_arch = "wasm32"))]
//! The refined bounds of `dag-optimal` against exhaustive enumeration.
//!
//! The oracle shares nothing with the solver. It places every node at its
//! column and row, counts proper intersections of the drawn segments, and
//! tries every legal order.

use proptest::prelude::*;
use semiotic4_network::author::optimal_layout_json;
use serde_json::{json, Value};

type Point = (i64, i64);
fn orientation(a: Point, b: Point, p: Point) -> i64 {
    ((b.0 - a.0) * (p.1 - a.1) - (b.1 - a.1) * (p.0 - a.0)).signum()
}

#[derive(Clone, Debug)]
struct Case {
    /// Node counts per column. Node ids run column by column.
    widths: Vec<usize>,
    /// `(source, target, value)` by node id.
    links: Vec<(usize, usize, u64)>,
    prices: [u64; 3],
    fixed: Vec<usize>,
    sankey: bool,
}
impl Case {
    fn first(&self, column: usize) -> usize {
        self.widths[..column].iter().sum()
    }
    fn request(&self, budget: Option<u64>) -> Value {
        let mut nodes = vec![];
        for (column, &width) in self.widths.iter().enumerate() {
            for row in 0..width {
                nodes.push(json!({"id": (self.first(column) + row).to_string(), "layer": column}));
            }
        }
        let edges: Vec<_> = self
            .links
            .iter()
            .enumerate()
            .map(|(i, (s, t, v))| {
                json!({"id": i.to_string(), "source": s.to_string(), "target": t.to_string(), "value": v})
            })
            .collect();
        let mut out = json!({
            "kind": if self.sankey { "sankey-optimal" } else { "dag-optimal" },
            "nodes": nodes,
            "edges": edges,
            "fixedLayers": self.fixed,
            "costs": {"avoidCrossings": self.prices[0], "protectHeavyLinks": self.prices[1], "keepOrder": self.prices[2]},
        });
        if let Some(budget) = budget {
            out["searchBudget"] = json!(budget);
        }
        out
    }
    /// Price of one drawing. `order[column]` lists node ids from the top.
    fn price(&self, order: &[Vec<usize>]) -> u64 {
        let total: usize = self.widths.iter().sum();
        let mut at = vec![(0, 0); total];
        let mut reversed = 0;
        for (x, column) in order.iter().enumerate() {
            for (y, &v) in column.iter().enumerate() {
                at[v] = (x as i64, y as i64);
                reversed += column[..y].iter().filter(|&&u| u > v).count() as u64;
            }
        }
        let mut crossings = 0;
        let mut flow = 0;
        for (i, &(a, b, ab)) in self.links.iter().enumerate() {
            for &(c, d, cd) in &self.links[..i] {
                let (a, b, c, d) = (at[a], at[b], at[c], at[d]);
                if orientation(a, b, c) * orientation(a, b, d) < 0
                    && orientation(c, d, a) * orientation(c, d, b) < 0
                {
                    crossings += 1;
                    flow += ab.min(cd);
                }
            }
        }
        crossings * self.prices[0] + flow * self.prices[1] + reversed * self.prices[2]
    }
    fn free(&self, column: usize) -> bool {
        self.widths[column] > 1 && !self.fixed.contains(&column)
    }
    fn orders(&self) -> usize {
        (0..self.widths.len())
            .filter(|&c| self.free(c))
            .map(|c| (1..=self.widths[c]).product::<usize>())
            .product()
    }
    fn optimum(&self) -> u64 {
        fn visit(case: &Case, column: usize, order: &mut Vec<Vec<usize>>, best: &mut u64) {
            if column == case.widths.len() {
                *best = (*best).min(case.price(order));
                return;
            }
            if !case.free(column) {
                return visit(case, column + 1, order, best);
            }
            fn permute(
                case: &Case,
                column: usize,
                k: usize,
                order: &mut Vec<Vec<usize>>,
                best: &mut u64,
            ) {
                if k == order[column].len() {
                    return visit(case, column + 1, order, best);
                }
                for i in k..order[column].len() {
                    order[column].swap(k, i);
                    permute(case, column, k + 1, order, best);
                    order[column].swap(k, i);
                }
            }
            permute(case, column, 0, order, best);
        }
        let mut order: Vec<Vec<usize>> = (0..self.widths.len())
            .map(|c| (self.first(c)..self.first(c) + self.widths[c]).collect())
            .collect();
        let mut best = u64::MAX;
        visit(self, 0, &mut order, &mut best);
        best
    }
    /// The solver's order as node ids, after checking it is a legal drawing.
    fn drawn(&self, report: &Value) -> Vec<Vec<usize>> {
        let order: Vec<Vec<usize>> = report["order"]
            .as_array()
            .unwrap()
            .iter()
            .map(|column| {
                column
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|id| id.as_str().unwrap().parse().unwrap())
                    .collect()
            })
            .collect();
        assert_eq!(order.len(), self.widths.len());
        for (column, drawn) in order.iter().enumerate() {
            let mut sorted = drawn.clone();
            sorted.sort_unstable();
            let authored: Vec<usize> =
                (self.first(column)..self.first(column) + self.widths[column]).collect();
            assert_eq!(sorted, authored, "column {column} is not a permutation");
            if !self.free(column) {
                assert_eq!(drawn, &authored, "pinned column {column} moved");
            }
        }
        order
    }
}

fn cases(max_width: usize, max_columns: usize, max_links: usize) -> impl Strategy<Value = Case> {
    (
        prop::collection::vec(1..=max_width, 2..=max_columns),
        prop::collection::vec(
            (any::<u16>(), any::<u16>(), any::<u16>(), 0u8..6, 1u64..6),
            0..=max_links,
        ),
        (0u64..4, 0u64..3, 0u64..3),
        any::<u8>(),
        any::<bool>(),
    )
        .prop_map(|(widths, specs, prices, pins, sankey)| {
            let columns = widths.len();
            let mut case = Case {
                fixed: (0..columns)
                    .filter(|&c| pins & 3 == 0 && (pins >> (2 + c % 6)) & 1 == 1)
                    .collect(),
                widths,
                links: vec![],
                prices: [prices.0, prices.1, prices.2],
                sankey,
            };
            for (column, src, dst, span, value) in specs {
                // One link in six skips a column, where the kind allows it.
                let span = if !sankey && span == 0 && columns > 2 {
                    2
                } else {
                    1
                };
                let left = column as usize % (columns - span);
                let right = left + span;
                case.links.push((
                    case.first(left) + src as usize % case.widths[left],
                    case.first(right) + dst as usize % case.widths[right],
                    value,
                ));
            }
            case
        })
}

fn check(case: &Case, budget: Option<u64>, optimum: u64) -> Result<Value, TestCaseError> {
    let bytes = serde_json::to_vec(&case.request(budget)).unwrap();
    let (report, _status, _telemetry) = optimal_layout_json(&bytes).unwrap();
    #[cfg(debug_assertions)]
    prop_assert_eq!(_status.hard_violations, 0);
    let upper = report["upperBound"].as_u64().unwrap();
    let lower = report["lowerBound"].as_u64().unwrap();
    prop_assert_eq!(
        case.price(&case.drawn(&report)),
        upper,
        "reported score is not the drawn score"
    );
    prop_assert!(
        lower <= optimum,
        "lower bound {} passes the optimum {} ({}, budget {:?})",
        lower,
        optimum,
        report["method"],
        budget
    );
    prop_assert!(optimum <= upper);
    if std::env::var("DAG_REFINE_TALLY").is_ok() {
        eprintln!(
            "TALLY {} {:?} {}",
            report["method"],
            budget,
            report["work"].get("refinement").is_some()
        );
    }
    prop_assert_eq!(&report["gap"], &json!(upper - lower));
    prop_assert_eq!(&report["optimal"], &json!(upper == lower));
    Ok(report)
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    /// Every budget returns a legal drawing, its true price, and a lower bound
    /// that no legal order beats. A budget that covers the search proves the
    /// exhaustive optimum.
    #[test]
    fn refined_bounds_enclose_the_exhaustive_optimum(
        case in cases(4, 4, 14),
        budget in prop::sample::select(vec![1u64, 7, 30, 120, 500, 100_000]),
    ) {
        prop_assume!(case.orders() <= 8_000);
        let optimum = case.optimum();
        check(&case, Some(0), optimum)?;
        let report = check(&case, Some(budget), optimum)?;
        if budget == 100_000 && case.links.iter().all(|&(s, t, _)| {
            // Adjacent links only: the pair search is complete at this size.
            let column = |v: usize| (0..case.widths.len()).rfind(|&c| case.first(c) <= v).unwrap();
            column(t) == column(s) + 1
        }) {
            prop_assert_eq!(&report["optimal"], &json!(true), "{}", report["method"]);
        }
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(2_000))]
    /// Past the reach of enumeration, the certified column recurrence is the
    /// oracle. It runs when the budget covers every pair of neighboring column
    /// orders, and the refined search runs when the budget does not.
    #[test]
    fn refined_search_agrees_with_the_column_recurrence(
        mut case in cases(5, 6, 26),
        budget in prop::sample::select(vec![40u64, 900, 5_000, 12_000]),
    ) {
        case.sankey = true;
        let starts: Vec<usize> = (0..case.widths.len()).map(|c| case.first(c)).collect();
        case.links.retain(|&(s, t, _)| {
            let column = |v: usize| starts.iter().rposition(|&first| first <= v).unwrap();
            column(t) == column(s) + 1
        });
        let exact = serde_json::to_vec(&case.request(Some(1_000_000))).unwrap();
        let (exact, _, _) = optimal_layout_json(&exact).unwrap();
        prop_assert_eq!(&exact["optimal"], &json!(true));
        let optimum = exact["upperBound"].as_u64().unwrap();
        prop_assert_eq!(case.price(&case.drawn(&exact)), optimum);
        check(&case, Some(budget), optimum)?;
    }
}

#[test]
fn packed_and_full_prices_can_prefer_opposite_pair_states() {
    let mut case = Case {
        widths: vec![3, 3],
        links: vec![
            (2, 4, 2),
            (2, 5, 1),
            (2, 5, 1),
            (1, 4, 1),
            (2, 3, 3),
            (0, 3, 3),
            (1, 3, 1),
            (2, 5, 1),
            (2, 4, 3),
            (1, 4, 3),
            (0, 3, 1),
            (0, 5, 3),
            (2, 5, 1),
            (2, 5, 1),
        ],
        prices: [1, 1, 0],
        fixed: vec![],
        sankey: false,
    };
    let optimum = case.optimum();
    assert_eq!(optimum, 20);
    for sankey in [false, true] {
        case.sankey = sankey;
        for budget in 0..=50 {
            check(&case, Some(budget), optimum).unwrap();
        }
    }
}

/// A zero budget keeps the first answer: no refinement is recorded.
#[test]
fn a_zero_budget_keeps_the_first_answer() {
    let case = Case {
        widths: vec![3, 3],
        links: vec![
            (0, 3, 1),
            (1, 4, 1),
            (2, 5, 1),
            (0, 4, 1),
            (1, 5, 1),
            (2, 3, 1),
        ],
        prices: [1, 0, 0],
        fixed: vec![],
        sankey: false,
    };
    let run = |budget: u64| {
        let bytes = serde_json::to_vec(&case.request(Some(budget))).unwrap();
        optimal_layout_json(&bytes).unwrap().0
    };
    let first = run(0);
    assert!(first["work"].get("refinement").is_none());
    assert_eq!(first["method"], "bounded-sweeps");
    // A six-cycle between two columns has no four-cycle, so the pair floor is
    // zero, yet no order draws it without a crossing.
    assert_eq!(first["lowerBound"], 0);
    // Forty steps cannot afford the 36 neighboring column orders plus the six
    // of the first column, so the column recurrence stays out of it.
    let refined = run(40);
    assert_eq!(refined["optimal"], true);
    assert_eq!(refined["upperBound"], case.optimum());
    assert!(refined["upperBound"].as_u64().unwrap() > 0);
    assert!(refined["work"]["refinement"].is_object());
}

/// Twenty nodes in four free columns of five: 207 million legal drawings,
/// past the budget of the column recurrence at 30,000 steps and within it at
/// a million. The search has to carry the proof, and the recurrence checks it.
#[test]
fn the_pair_search_matches_the_column_recurrence_on_dense_columns() {
    let mut state = 0x2545_f491_4f6c_dd1du64;
    let mut next = |n: usize| {
        state = state
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        ((state >> 33) % n as u64) as usize
    };
    let mut searched = 0;
    let mut proved = 0;
    for round in 0..240 {
        let mut case = Case {
            widths: vec![5; 4],
            links: vec![],
            prices: [1 + next(2) as u64, next(2) as u64, (round % 3 == 0) as u64],
            fixed: if round % 5 == 0 {
                vec![next(4)]
            } else {
                vec![]
            },
            sankey: true,
        };
        for _ in 0..12 + next(10) {
            let left = next(3);
            case.links.push((
                case.first(left) + next(5),
                case.first(left + 1) + next(5),
                1 + next(4) as u64,
            ));
        }
        let run = |budget: u64| {
            let bytes = serde_json::to_vec(&case.request(Some(budget))).unwrap();
            optimal_layout_json(&bytes).unwrap().0
        };
        let exact = run(1_000_000);
        assert_eq!(exact["optimal"], true, "round {round}");
        let optimum = exact["upperBound"].as_u64().unwrap();
        assert_eq!(case.price(&case.drawn(&exact)), optimum);
        for budget in [300, 3_000, 30_000] {
            let report = run(budget);
            let upper = report["upperBound"].as_u64().unwrap();
            let lower = report["lowerBound"].as_u64().unwrap();
            assert_eq!(case.price(&case.drawn(&report)), upper, "round {round}");
            assert!(
                lower <= optimum && optimum <= upper,
                "round {round} budget {budget}: {lower}..{upper} around {optimum} by {}",
                report["method"]
            );
            assert_eq!(report["optimal"], json!(lower == upper));
            if report["work"].get("refinement").is_some() {
                searched += 1;
                proved += usize::from(report["method"] == "pair-search");
            }
        }
    }
    // The comparison means something only if the search really ran and closed.
    assert!(searched > 300, "refinement ran {searched} times");
    assert!(proved > 100, "the pair search proved {proved} optima");
}
