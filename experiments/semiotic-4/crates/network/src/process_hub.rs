//! Exact ordering when one lane participates in every transfer.
use crate::Edge;
use std::{cmp::Reverse, collections::HashMap};

/// Return an order minimizing flow-weighted travel and per-transfer intervening
/// rows. Every pair of transfers shares the hub, so none is a proper unrelated
/// crossing. The caller determines whether clearance is priced per transfer.
///
/// Recognition and aggregation take O(n + m). Sorting k incident lanes takes
/// O(k log k), and the output and working storage take O(n).
pub(crate) fn hub_order(
    n: usize,
    ends: &[(usize, usize)],
    edges: &[Edge],
    span: u64,
    per_transfer: u64,
) -> Option<(Vec<usize>, u64)> {
    if ends.len() != edges.len() {
        return None;
    }
    // A common hub must be an endpoint of the first transfer. Choose the
    // lower index on the single-neighbor support to keep direction irrelevant.
    let &(first, second) = ends.first()?;
    let candidates = [first.min(second), first.max(second)];
    let hub = candidates
        .into_iter()
        .find(|h| ends.iter().all(|&(u, v)| u == *h || v == *h))?;

    let mut incident = vec![None::<u128>; n];
    for (&(u, v), edge) in ends.iter().zip(edges) {
        if u >= n || v >= n || u == v {
            return None;
        }
        let leaf = if u == hub { v } else { u };
        let weight = u128::from(span) * u128::from(edge.value) + u128::from(per_transfer);
        let combined = incident[leaf].get_or_insert(0);
        *combined = combined.checked_add(weight)?;
    }
    let mut spokes: Vec<_> = incident
        .iter()
        .enumerate()
        .filter_map(|(v, &w)| w.map(|weight| (v, weight)))
        .collect();
    spokes.sort_unstable_by_key(|&(v, weight)| (Reverse(weight), v));

    // At most two lanes fit at each positive distance. Pairing the heaviest
    // spokes with the nearest available positions attains every capacity bound.
    let center = spokes.len() / 2;
    let mut order = vec![hub; spokes.len() + 1];
    let mut minimum = 0u128;
    let mut authored = 0u128;
    for (j, &(v, weight)) in spokes.iter().enumerate() {
        let distance = j / 2 + 1;
        let row = if j % 2 == 0 {
            center + distance
        } else {
            center - distance
        };
        order[row] = v;
        minimum = minimum.checked_add(weight.checked_mul(distance as u128)?)?;
        authored = authored.checked_add(weight.checked_mul(v.abs_diff(hub) as u128)?)?;
    }
    let offset = u128::from(per_transfer) * edges.len() as u128;
    let objective = u64::try_from(minimum.checked_sub(offset)?).ok()?;
    if authored == minimum {
        return Some(((0..n).collect(), objective));
    }
    order.extend((0..n).filter(|&v| v != hub && incident[v].is_none()));
    Some((order, objective))
}

/// Unavoidable cost above one step per transfer on an admitted graph. A lane
/// can place at most two neighbors at each positive distance. The excess at any
/// one lane is payable in full; summing across all lanes counts every cost twice.
pub(crate) fn degree_extra(
    n: usize,
    ends: &[(usize, usize)],
    edges: &[Edge],
    span: u64,
    per_transfer: u64,
) -> u64 {
    if span == 0 && per_transfer == 0 {
        return 0;
    }
    let mut pairs = HashMap::<(usize, usize), u128>::new();
    for (&(a, b), edge) in ends.iter().zip(edges) {
        *pairs.entry((a.min(b), a.max(b))).or_default() +=
            u128::from(span) * u128::from(edge.value) + u128::from(per_transfer);
    }
    let mut neighbors = vec![Vec::new(); n];
    for ((a, b), weight) in pairs {
        neighbors[a].push(weight);
        neighbors[b].push(weight);
    }
    let mut total = 0u128;
    let mut largest = 0;
    for row in &mut neighbors {
        row.sort_unstable_by(|a, b| b.cmp(a));
        let extra = row
            .iter()
            .enumerate()
            .map(|(i, weight)| (i / 2) as u128 * weight)
            .sum::<u128>();
        largest = largest.max(extra);
        total += extra;
    }
    largest
        .max(total.div_ceil(2))
        .try_into()
        .unwrap_or(u64::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn edges(ends: &[(usize, usize, u32)]) -> (Vec<(usize, usize)>, Vec<Edge>) {
        let pairs = ends.iter().map(|&(a, b, _)| (a, b)).collect();
        let edges = ends
            .iter()
            .enumerate()
            .map(|(i, &(a, b, value))| Edge {
                id: i.to_string(),
                source: a.to_string(),
                target: b.to_string(),
                value,
                start_time: Some(0),
                end_time: Some(1),
            })
            .collect();
        (pairs, edges)
    }

    #[test]
    fn every_six_lane_hub_and_neighbor_subset_matches_every_permutation() {
        let n = 6;
        let orders = crate::process_dp::exhaustive_orders(n);
        for hub in 0..n {
            let leaves: Vec<_> = (0..n).filter(|&v| v != hub).collect();
            for mask in 1..(1 << leaves.len()) {
                let mut transfers = Vec::new();
                for (i, &v) in leaves.iter().enumerate() {
                    if mask & (1 << i) != 0 {
                        transfers.push((v, hub, (i + 2) as u32));
                        if i % 2 == 0 {
                            transfers.push((hub, v, 1));
                            transfers.push((v, hub, 3));
                        }
                    }
                }
                let (ends, edges) = edges(&transfers);
                for (span, clearance) in [(1, 0), (0, 3), (2, 5)] {
                    let price = |order: &[usize]| {
                        let mut ranks = [0usize; 6];
                        for (i, &v) in order.iter().enumerate() {
                            ranks[v] = i;
                        }
                        transfers
                            .iter()
                            .map(|&(a, b, w)| {
                                let d = ranks[a].abs_diff(ranks[b]) as u64;
                                span * u64::from(w) * d + clearance * (d - 1)
                            })
                            .sum::<u64>()
                    };
                    let expected = orders.iter().map(|p| price(p)).min().unwrap();
                    let (order, objective) = hub_order(n, &ends, &edges, span, clearance).unwrap();
                    let mut ids = order.clone();
                    ids.sort_unstable();
                    assert_eq!(ids, (0..n).collect::<Vec<_>>());
                    assert_eq!(price(&order), expected);
                    assert_eq!(objective, expected);
                }
            }
        }
    }

    #[test]
    fn preserves_optimal_authored_order_and_rejects_other_supports() {
        let (ends, links) = edges(&[(1, 0, 3), (1, 2, 4), (1, 3, 1)]);
        assert_eq!(hub_order(4, &ends, &links, 3, 2).unwrap().0, [0, 1, 2, 3]);
        let (ends, links) = edges(&[(0, 1, 1), (1, 2, 1), (2, 3, 1)]);
        assert!(hub_order(4, &ends, &links, 0, 0).is_none());
        for raw in [vec![], vec![(0, 0, 4)], vec![(4, 0, 1)]] {
            let (ends, links) = edges(&raw);
            assert!(hub_order(4, &ends, &links, 1, 0).is_none());
        }
    }

    #[test]
    fn degree_floor_bounds_every_five_lane_support_and_is_tight_for_a_weighted_star() {
        let n = 5;
        let orders = crate::process_dp::exhaustive_orders(n);
        let pairs: Vec<_> = (0..n)
            .flat_map(|a| (a + 1..n).map(move |b| (a, b)))
            .collect();
        for mask in 0..(1 << pairs.len()) {
            let mut links = Vec::new();
            for (i, &(a, b)) in pairs.iter().enumerate() {
                if mask & (1 << i) != 0 {
                    links.push((a, b, (2 + i % 3) as u32));
                    links.push((b, a, 1));
                }
            }
            let (ends, transfers) = edges(&links);
            let bound = degree_extra(n, &ends, &transfers, 2, 7);
            let exact = orders
                .iter()
                .map(|order| {
                    let mut ranks = [0usize; 5];
                    for (i, &v) in order.iter().enumerate() {
                        ranks[v] = i;
                    }
                    links
                        .iter()
                        .map(|&(a, b, value)| {
                            (ranks[a].abs_diff(ranks[b]) - 1) as u64 * (2 * u64::from(value) + 7)
                        })
                        .sum::<u64>()
                })
                .min()
                .unwrap();
            assert!(bound <= exact, "support {mask}");
        }
        let (ends, transfers) = edges(&[(4, 0, 3), (4, 1, 9), (2, 4, 2), (3, 4, 8), (4, 3, 5)]);
        let bound = degree_extra(n, &ends, &transfers, 2, 7);
        let (_, exact) = hub_order(n, &ends, &transfers, 2, 7).unwrap();
        let baseline: u64 = transfers.iter().map(|e| 2 * u64::from(e.value)).sum();
        assert_eq!(bound + baseline, exact);
    }

    #[test]
    fn large_offset_remains_exact_and_an_unrepresentable_score_declines() {
        let (ends, links) = edges(&[(1, 0, 3), (0, 1, 2)]);
        assert_eq!(hub_order(4, &ends, &links, 1, u64::MAX).unwrap().1, 5);
        assert!(hub_order(4, &ends, &links, u64::MAX, 0).is_none());
    }
}
