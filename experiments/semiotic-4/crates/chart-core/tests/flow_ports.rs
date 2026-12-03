#![cfg(feature = "frames")]
use semiotic_chart_core::frames::flow_ports::{place, Endpoint, Route, Transfer};

fn transfer(a: (usize, usize), b: (usize, usize), route: Route) -> Transfer {
    Transfer {
        source: Endpoint {
            column: a.0,
            row: a.1,
        },
        target: Endpoint {
            column: b.0,
            row: b.1,
        },
        route,
    }
}

#[test]
fn different_spans_returns_and_parallel_records_keep_separate_witnesses() {
    use Route::*;
    let links = [
        transfer((0, 0), (1, 2), Forward),
        transfer((0, 0), (2, 1), Forward),
        transfer((0, 0), (1, 0), Forward),
        transfer((0, 0), (0, 1), TopReturn),
        transfer((1, 2), (0, 0), BottomReturn),
        transfer((0, 0), (1, 2), Forward),
    ];
    let p = place(&links);
    assert_eq!(p.outgoing, [3, 2, 1, 0, 5, 4]);
    assert_eq!(p.incoming, [4, 3, 2, 0, 5, 1]);
    assert_eq!(p.quality.forward_links, 4);
    assert_eq!(p.quality.input_order_crossings, 1);
    assert_eq!(p.quality.minimum_crossings, 0);
}

#[test]
fn crossings_match_a_pairwise_oracle_over_all_input_orders() {
    let links = [(0, 2), (0, 0), (1, 2), (1, 0), (0, 2), (1, 1)]
        .map(|(left, right)| transfer((0, left), (1, right), Route::Forward));
    fn visit(links: &mut [Transfer], start: usize) {
        if start < links.len() {
            for i in start..links.len() {
                links.swap(i, start);
                visit(links, start + 1);
                links.swap(i, start);
            }
            return;
        }
        let placed = place(links);
        let ordinal = |order: &[usize], i| order.iter().position(|&k| k == i).unwrap();
        let (mut old, mut new, mut forced) = (0, 0, 0);
        for (i, a) in links.iter().enumerate() {
            for (j, b) in links.iter().enumerate().take(i) {
                let source = a.source.row.cmp(&b.source.row);
                let target = a.target.row.cmp(&b.target.row);
                forced += u128::from(
                    source.is_lt() && target.is_gt() || source.is_gt() && target.is_lt(),
                );
                old += u128::from(source.then(i.cmp(&j)) != target.then(i.cmp(&j)));
                let at = |order: &[usize]| ordinal(order, i).cmp(&ordinal(order, j));
                new += u128::from(at(&placed.outgoing) != at(&placed.incoming));
            }
        }
        assert_eq!(
            (
                placed.quality.input_order_crossings,
                placed.quality.minimum_crossings
            ),
            (old, new)
        );
        assert_eq!(new, forced);
    }
    visit(&mut links.clone(), 0);
    let empty = place(&[]);
    assert_eq!(empty.quality.minimum_crossings, 0);
}

#[cfg(not(target_arch = "wasm32"))]
use proptest::prelude::*;

#[cfg(not(target_arch = "wasm32"))]
proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn minimum_crossings_equal_unavoidable_endpoint_inversions(
        edges in prop::collection::vec((0usize..3,1usize..4,0usize..4,0usize..4,0usize..3),0..=16),
    ) {
        let transfers: Vec<_> = edges
            .into_iter()
            .map(|(col, span, a, b, mode)| {
                let route = [Route::TopReturn, Route::Forward, Route::BottomReturn][mode];
                let (from, to) = if route == Route::Forward {
                    (col, col + span)
                } else {
                    (col + span, col)
                };
                transfer((from, a), (to, b), route)
            })
            .collect();
        let result = place(&transfers);
        let positions = |ids: &[usize]| {
            let mut ranks = vec![None; transfers.len()];
            for (i, &id) in ids.iter().enumerate() {
                if id >= ranks.len() || ranks[id].replace(i).is_some() {
                    return None;
                }
            }
            ranks.into_iter().collect::<Option<Vec<_>>>()
        };
        let outgoing = positions(&result.outgoing).unwrap();
        let incoming = positions(&result.incoming).unwrap();
        let mut forced = 0;
        let mut drawn = 0;
        let mut authored = 0;
        for (i, a) in transfers.iter().enumerate() {
            for (j, b) in transfers[..i].iter().enumerate() {
                if a.route != Route::Forward
                    || b.route != Route::Forward
                    || a.source.column != b.source.column
                    || a.target.column != b.target.column
                {
                    continue;
                }
                let left = a.source.row.cmp(&b.source.row);
                let right = a.target.row.cmp(&b.target.row);
                forced += u128::from(left.is_lt() && right.is_gt() || left.is_gt() && right.is_lt());
                drawn += u128::from((outgoing[i] < outgoing[j]) != (incoming[i] < incoming[j]));
                authored += u128::from(
                    ((a.source.row, i) < (b.source.row, j)) != ((a.target.row, i) < (b.target.row, j)),
                );
            }
        }
        prop_assert_eq!(drawn, forced);
        prop_assert_eq!(result.quality.minimum_crossings, forced);
        prop_assert_eq!(result.quality.input_order_crossings, authored);
    }
}
