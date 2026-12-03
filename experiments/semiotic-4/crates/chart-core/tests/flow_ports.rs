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
