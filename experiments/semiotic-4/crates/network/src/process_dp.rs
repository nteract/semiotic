//! Exact structural objective for a process Sankey with fixed lanes and times.
//! The caller admits the process drawing before optimizing its lane permutation.
use crate::{Kind, Request};
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use std::collections::HashMap;

/// At 20 lanes the value table uses 8 MiB and the cut table uses 4 MiB.
pub const MAX_DP_NODES: usize = 20;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct StructuralWeights {
    pub span: u64,
    /// Cost per intervening row per transfer, independent of its flow value.
    pub per_transfer: u64,
    pub group: u64,
    pub displacement: u64,
}

#[derive(Debug)]
pub struct DpResult {
    /// Authored node indices, from top to bottom.
    pub order: Vec<usize>,
    /// Minimum weighted sum after removing the group and transfer adjacency offsets.
    pub objective: u64,
    pub states: usize,
    pub transitions: u64,
    /// Each same-group pair costs one fewer row than its endpoint distance.
    pub group_offset: u64,
    /// Each transfer pays per_transfer times the number of intervening rows.
    pub transfer_offset: u64,
    /// Positive unordered pair weights in ascending authored index order.
    pub pair_weights: Vec<(usize, usize, u64)>,
    /// Optional Bellman values, including both offsets at the full mask.
    pub table: Option<Vec<u64>>,
    weights: StructuralWeights,
    cuts: Option<Vec<u64>>,
}

pub struct PrefixBounds<'a> {
    table: &'a [u64],
    cuts: &'a [u64],
    displacement: u64,
    offset: u64,
}

impl DpResult {
    /// Borrow the table for exact completion bounds. Assign lanes bottom-up so
    /// the original prefix values apply at their original authored ranks.
    pub fn prefix_bounds(&self, weights: StructuralWeights) -> Result<PrefixBounds<'_>, String> {
        if weights != self.weights {
            return Err("process weights differ from those used for the table".into());
        }
        Ok(PrefixBounds {
            table: self.table.as_deref().ok_or("missing process table")?,
            cuts: self.cuts.as_deref().ok_or("missing process cuts")?,
            displacement: weights.displacement,
            offset: self.group_offset + self.transfer_offset,
        })
    }
}

impl PrefixBounds<'_> {
    /// Given the mask of assigned bottom lanes and their accrued raw cost,
    /// assign an unused node immediately above them. Begin with (mask,cost) =
    /// (0,0). Return (new raw cost, minimum corrected score of any completion).
    pub fn advance(&self, mask: usize, prefix_cost: u64, node: usize) -> (u64, u64) {
        let full = self.table.len() - 1;
        let remaining = full ^ mask;
        debug_assert!(mask <= full && remaining & (1 << node) != 0);
        let row = remaining.count_ones() as usize - 1;
        let cut = self.cuts[mask.min(remaining)];
        let next = prefix_cost + cut + row.abs_diff(node) as u64 * self.displacement;
        let bound = next + self.table[remaining ^ (1 << node)] - self.offset;
        (next, bound)
    }
}

struct Problem {
    /// Symmetric row-major matrix, with zero diagonal.
    pairs: Vec<Vec<u64>>,
    group_offset: u64,
    transfer_offset: u64,
}

impl Problem {
    fn from_request(request: &Request, weights: StructuralWeights) -> Result<Self, String> {
        let n = request.nodes.len();
        if request.kind != Kind::Process || !(1..=MAX_DP_NODES).contains(&n) {
            return Err(format!(
                "expected a process graph with 1..{MAX_DP_NODES} lanes"
            ));
        }
        let ids: HashMap<_, _> = request
            .nodes
            .iter()
            .enumerate()
            .map(|(i, node)| (node.id.as_str(), i))
            .collect();
        if ids.len() != n {
            return Err("duplicate process lane ID".into());
        }

        // Accumulate in the upper triangle. Transfer direction and time have no
        // effect on distance, but every individual transfer contributes its value.
        let mut pairs = vec![vec![0u64; n]; n];
        for edge in &request.edges {
            let &a = ids
                .get(edge.source.as_str())
                .ok_or("unknown process source")?;
            let &b = ids
                .get(edge.target.as_str())
                .ok_or("unknown process target")?;
            if a == b {
                return Err("process self-loop".into());
            }
            let cost = u64::from(edge.value)
                .checked_mul(weights.span)
                .and_then(|cost| cost.checked_add(weights.per_transfer))
                .ok_or("process pair weight overflow")?;
            let cell = &mut pairs[a.min(b)][a.max(b)];
            *cell = cell
                .checked_add(cost)
                .ok_or("process pair weight overflow")?;
        }

        let mut group_offset = 0u128;
        let mut total = 0u128;
        for i in 0..n {
            for j in (i + 1)..n {
                if request.nodes[i].group.is_some()
                    && request.nodes[i].group == request.nodes[j].group
                {
                    pairs[i][j] = pairs[i][j]
                        .checked_add(weights.group)
                        .ok_or("process pair weight overflow")?;
                    group_offset += u128::from(weights.group);
                }
                pairs[j][i] = pairs[i][j];
                total += u128::from(pairs[i][j]);
            }
        }

        // A partial order crosses each pair at most n-1 times. Its accumulated
        // displacement is also bounded by n*(n-1). This bounds every table
        // entry, every comparison candidate, and the correction at the full mask.
        let upper = (n - 1) as u128 * (total + n as u128 * u128::from(weights.displacement));
        if upper > u128::from(u64::MAX) {
            return Err("process objective exceeds the supported integer range".into());
        }
        Ok(Self {
            pairs,
            group_offset: group_offset as u64,
            transfer_offset: (request.edges.len() as u128 * u128::from(weights.per_transfer))
                as u64,
        })
    }

    fn positive_pairs(&self) -> Vec<(usize, usize, u64)> {
        let mut triples = Vec::new();
        for (i, row) in self.pairs.iter().enumerate() {
            for (j, &weight) in row.iter().enumerate().skip(i + 1) {
                if weight > 0 {
                    triples.push((i, j, weight));
                }
            }
        }
        triples
    }
}

/// Shared complementary cut costs of a symmetric, zero-diagonal weight matrix.
pub(crate) fn subset_cuts(pairs: &[Vec<u64>]) -> Vec<u64> {
    let degree: Vec<u64> = pairs.iter().map(|row| row.iter().sum()).collect();
    let states = 1usize << pairs.len();
    // A subset and its complement cut the same pairs. Store just the half
    // without the highest bit; all its predecessors are in this half.
    let mut cuts = vec![0; states / 2];
    for mask in 1..cuts.len() {
        let prior = mask & (mask - 1);
        let v = mask.trailing_zeros() as usize;
        let mut inside = 0;
        let mut bits = prior;
        while bits != 0 {
            inside += pairs[v][bits.trailing_zeros() as usize];
            bits &= bits - 1;
        }
        // Edges from v into prior stop crossing. Edges from v to the
        // remainder start crossing. Parenthesize to respect the u64 bound.
        cuts[mask] = (cuts[prior] - inside) + (degree[v] - inside);
    }
    cuts
}

/// Minimize weighted link span, intervening rows per transfer and per same-group
/// pair, and authored drift.
/// Every lane order is represented by its successive prefixes. A pair pays its
/// weight once for each boundary between its ranks. Placing the next lane
/// charges its displacement at that row, independent of previous ranks.
///
/// Uses O(m + n*2^n) time and O(2^n + n²) working memory for m transfers.
pub fn solve(
    request: &Request,
    weights: StructuralWeights,
    include_table: bool,
) -> Result<DpResult, String> {
    StructuralPlacement {
        request,
        weights,
        include_table,
    }
    .layout()
    .map(|(geometry, _, _)| geometry)
}

struct StructuralPlacement<'a> {
    request: &'a Request,
    weights: StructuralWeights,
    include_table: bool,
}

impl LayoutKernel for StructuralPlacement<'_> {
    type Geometry = DpResult;
    type Error = String;

    fn layout(self) -> Result<LayoutResult<DpResult>, String> {
        let Self {
            request,
            weights,
            include_table,
        } = self;
        let problem = Problem::from_request(request, weights)?;
        let n = request.nodes.len();
        let states = 1 << n;
        let full = states - 1;
        let cuts = subset_cuts(&problem.pairs);
        let movement: Vec<Vec<u64>> = (0..n)
            .map(|row| {
                (0..n)
                    .map(|v| row.abs_diff(v) as u64 * weights.displacement)
                    .collect()
            })
            .collect();
        let (order, table, transitions) = subset_order(n, &cuts, |mask, v| {
            movement[mask.count_ones() as usize - 1][v]
        })?;
        Ok(finish(
            DpResult {
                order,
                objective: table[full] - problem.group_offset - problem.transfer_offset,
                states,
                transitions,
                group_offset: problem.group_offset,
                transfer_offset: problem.transfer_offset,
                pair_weights: problem.positive_pairs(),
                table: include_table.then_some(table),
                cuts: include_table.then_some(cuts),
                weights,
            },
            |result| {
                let errors = crate::permutation_errors(result.order.iter().copied(), n);
                (
                    errors,
                    Some(result.objective.into()),
                    result.objective.into(),
                    result.transitions as usize,
                )
            },
        ))
    }
}

/// Minimize the sum of prefix cuts and a nonnegative placement cost depending
/// only on the new subset and its last node. Ties prefer the authored order.
pub(crate) fn subset_order(
    n: usize,
    cuts: &[u64],
    extra: impl Fn(usize, usize) -> u64,
) -> Result<(Vec<usize>, Vec<u64>, u64), String> {
    let states = 1usize << n;
    let full = states - 1;
    let cut = |mask: usize| cuts[mask.min(full ^ mask)];
    let mut table = vec![0u64; states];
    let mut transitions = 0u64;
    for mask in 1..states {
        transitions += u64::from(mask.count_ones());
        let mut best = u64::MAX;
        let mut bits = mask;
        while bits != 0 {
            let v = bits.trailing_zeros() as usize;
            best = best.min(table[mask ^ (1 << v)] + extra(mask, v));
            bits &= bits - 1;
        }
        table[mask] = cut(mask) + best;
    }

    // Walk tight predecessor edges backwards. Prefer the latest authored lane
    // when last-place costs tie, preserving authored order on a complete tie.
    let mut order = vec![0; n];
    let mut mask = full;
    for row in (0..n).rev() {
        let v = (0..n)
            .rev()
            .find(|&v| {
                mask & (1 << v) != 0
                    && table[mask ^ (1 << v)] + extra(mask, v) == table[mask] - cut(mask)
            })
            .ok_or("subset table has no attaining predecessor")?;
        order[row] = v;
        mask ^= 1 << v;
    }
    Ok((order, table, transitions))
}

/// Replay a full certificate. Enumerates cuts independently in Gray-code order
/// and checks every Bellman inequality in wide arithmetic, even on malformed
/// tables. A legal permutation attaining the full-mask value proves tightness.
pub fn verify(
    request: &Request,
    weights: StructuralWeights,
    result: &DpResult,
) -> Result<(), String> {
    let problem = Problem::from_request(request, weights)?;
    let n = request.nodes.len();
    let states = 1usize << n;
    let table = result.table.as_deref().ok_or("missing process table")?;
    if table.len() != states
        || table[0] != 0
        || result.states != states
        || result.transitions != (n * (states / 2)) as u64
        || result.group_offset != problem.group_offset
        || result.transfer_offset != problem.transfer_offset
        || result.pair_weights != problem.positive_pairs()
    {
        return Err("inconsistent process certificate header".into());
    }
    let mut prev = 0usize;
    let mut cut = 0i128;
    for step in 1..states {
        let mask = step ^ (step >> 1);
        let flipped = (mask ^ prev).trailing_zeros() as usize;
        for (v, &weight) in problem.pairs[flipped].iter().enumerate() {
            if ((mask >> flipped) ^ (mask >> v)) & 1 == 0 {
                cut -= i128::from(weight);
            } else {
                cut += i128::from(weight);
            }
        }
        let row = mask.count_ones() as usize - 1;
        let mut tight = false;
        for v in 0..n {
            if mask & (1 << v) == 0 {
                continue;
            }
            let candidate = i128::from(table[mask ^ (1 << v)])
                + cut
                + row.abs_diff(v) as i128 * i128::from(weights.displacement);
            if i128::from(table[mask]) > candidate {
                return Err(format!("process Bellman inequality fails at subset {mask}"));
            }
            tight |= i128::from(table[mask]) == candidate;
        }
        if !tight {
            return Err(format!(
                "process subset {mask} has no attaining predecessor"
            ));
        }
        prev = mask;
    }

    if result.order.len() != n {
        return Err("wrong process permutation length".into());
    }
    let mut ranks = vec![n; n];
    let mut raw = 0u128;
    for (row, &v) in result.order.iter().enumerate() {
        if v >= n || ranks[v] != n {
            return Err("invalid process permutation".into());
        }
        ranks[v] = row;
        raw += row.abs_diff(v) as u128 * u128::from(weights.displacement);
    }
    for &(a, b, weight) in &result.pair_weights {
        raw += ranks[a].abs_diff(ranks[b]) as u128 * u128::from(weight);
    }
    if raw != u128::from(table[states - 1])
        || raw
            != u128::from(result.objective)
                + u128::from(result.group_offset)
                + u128::from(result.transfer_offset)
    {
        return Err("process permutation does not attain the reported objective".into());
    }
    Ok(())
}

#[cfg(test)]
pub(crate) fn exhaustive_orders(n: usize) -> Vec<Vec<usize>> {
    let mut current = [(0..n).collect::<Vec<_>>()];
    let mut out = Vec::new();
    loop {
        out.push(current[0].clone());
        if !crate::search::advance(&mut current) {
            return out;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Edge, Node, Priority};

    fn request(groups: &[Option<&str>], transfers: &[(usize, usize, u32)]) -> Request {
        Request {
            version: 1,
            kind: Kind::Process,
            priority: Priority::Crossings,
            nodes: groups
                .iter()
                .enumerate()
                .map(|(v, group)| Node {
                    id: v.to_string(),
                    label: None,
                    layer: None,
                    group: group.map(str::to_owned),
                })
                .collect(),
            edges: transfers
                .iter()
                .enumerate()
                .map(|(i, &(a, b, value))| Edge {
                    id: i.to_string(),
                    source: a.to_string(),
                    target: b.to_string(),
                    value,
                    start_time: Some(1),
                    end_time: Some(2),
                })
                .collect(),
            overflow_side: None,
            overflow_gap: None,
            budget: 20_000,
        }
    }

    // The oracle prices actual ranks using raw transfers and group gaps,
    // independently of the pair matrix, cut identity and addition order.
    fn direct(r: &Request, w: StructuralWeights, order: &[usize]) -> u64 {
        let mut rank = vec![0; order.len()];
        for (i, &v) in order.iter().enumerate() {
            rank[v] = i;
        }
        let mut cost = 0;
        for e in &r.edges {
            let a: usize = e.source.parse().unwrap();
            let b: usize = e.target.parse().unwrap();
            let distance = rank[a].abs_diff(rank[b]) as u64;
            cost += distance * u64::from(e.value) * w.span + (distance - 1) * w.per_transfer;
        }
        for (v, &i) in rank.iter().enumerate() {
            cost += i.abs_diff(v) as u64 * w.displacement;
            for (u, &j) in rank.iter().enumerate().take(v) {
                if r.nodes[v].group.is_some() && r.nodes[u].group == r.nodes[v].group {
                    cost += (i.abs_diff(j) - 1) as u64 * w.group;
                }
            }
        }
        cost
    }

    #[test]
    fn all_four_lane_directed_graphs_agree_with_raw_permutation_oracle() {
        let n = 4;
        let all = exhaustive_orders(n);
        let ends: Vec<_> = (0..n)
            .flat_map(|a| {
                (0..n)
                    .filter(move |&b| a != b)
                    .map(move |b| (a, b, (a + b + 1) as u32))
            })
            .collect();
        // Includes all 4,096 loop-free directed supports, disconnected
        // vertices, bidirectional pairs, weighted edges and drifting anchors.
        for bits in 0..(1 << ends.len()) {
            let links: Vec<_> = ends
                .iter()
                .enumerate()
                .filter_map(|(i, t)| (bits & (1 << i) != 0).then_some(*t))
                .collect();
            let r = request(&[Some("a"), Some("b"), Some("a"), Some("a")], &links);
            let w = StructuralWeights {
                span: 3,
                per_transfer: 3,
                group: 1 + bits as u64 % 7,
                displacement: bits as u64 % 11,
            };
            let result = solve(&r, w, true).unwrap();
            let optimum = all.iter().map(|p| direct(&r, w, p)).min().unwrap();
            assert_eq!(result.objective, optimum, "support {bits}");
            assert_eq!(direct(&r, w, &result.order), optimum);
            assert_eq!(result.states, 16);
            assert_eq!(result.transitions, 32);
            verify(&r, w, &result).unwrap();
        }
    }

    #[test]
    fn every_bottom_up_prefix_bound_equals_the_best_completion_with_group_and_drift() {
        let r = request(
            &[Some("a"), None, Some("a"), Some("a"), Some("b")],
            &[(4, 2, 8), (2, 4, 9), (4, 2, 3), (0, 2, 1), (2, 1, 12)],
        );
        let w = StructuralWeights {
            span: 2,
            per_transfer: 3,
            group: 7,
            displacement: 5,
        };
        let result = solve(&r, w, true).unwrap();
        assert_eq!(result.group_offset, 21);
        assert_eq!(result.transfer_offset, 15);
        assert!(result.pair_weights.contains(&(2, 4, 49)));
        let bounds = result.prefix_bounds(w).unwrap();
        let all = exhaustive_orders(r.nodes.len());
        let scores: Vec<_> = all.iter().map(|p| direct(&r, w, p)).collect();
        for order in &all {
            let mut mask = 0;
            let mut accrued = 0;
            for (row, &v) in order.iter().enumerate().rev() {
                let (next, bound) = bounds.advance(mask, accrued, v);
                mask |= 1 << v;
                accrued = next;
                let best = all
                    .iter()
                    .zip(&scores)
                    .filter(|(p, _)| p[row..] == order[row..])
                    .map(|(_, &cost)| cost)
                    .min()
                    .unwrap();
                assert_eq!(bound, best, "bottom suffix {:?}", &order[row..]);
            }
        }
    }

    #[test]
    fn empty_active_goals_preserve_authored_order_and_optional_table_is_omitted() {
        let r = request(&[None; 5], &[(0, 2, 10)]);
        let w = StructuralWeights::default();
        let result = solve(&r, w, false).unwrap();
        assert_eq!(result.order, vec![0, 1, 2, 3, 4]);
        assert_eq!(result.objective, 0);
        assert!(result.table.is_none());
        assert!(result.prefix_bounds(w).is_err());
        assert!(verify(&r, w, &result).is_err());
        let one = request(&[Some("singleton")], &[]);
        let result = solve(&one, w, true).unwrap();
        assert_eq!(
            (result.objective, result.states, result.transitions),
            (0, 2, 1)
        );
        verify(&one, w, &result).unwrap();
    }

    #[test]
    fn verifier_rejects_a_corrupt_subset_witness_pair_and_impossible_objective() {
        let r = request(&[Some("a"), Some("a"), None], &[(0, 2, 7)]);
        let w = StructuralWeights {
            span: 3,
            per_transfer: 3,
            group: 10,
            displacement: 1,
        };
        let mut result = solve(&r, w, true).unwrap();
        let good = result.table.as_ref().unwrap()[3];
        for bad in [0, u64::MAX] {
            result.table.as_mut().unwrap()[3] = bad;
            assert!(verify(&r, w, &result).is_err());
        }
        result.table.as_mut().unwrap()[3] = good;
        result.order = vec![0, 0, 2];
        assert!(verify(&r, w, &result).is_err());
        let mut result = solve(&r, w, true).unwrap();
        result.pair_weights[0].2 += 1;
        assert!(verify(&r, w, &result).is_err());
        let mut result = solve(&r, w, true).unwrap();
        result.objective = u64::MAX;
        assert!(verify(&r, w, &result).is_err());
    }

    #[test]
    fn dense_twenty_lane_limit_attains_the_closed_form_for_a_complete_graph() {
        let n = MAX_DP_NODES;
        let links: Vec<_> = (0..n)
            .flat_map(|i| (0..i).map(move |j| (i, j, 1)))
            .collect();
        let r = request(&[Some("all"); MAX_DP_NODES], &links);
        let w = StructuralWeights {
            span: 2,
            per_transfer: 3,
            group: 3,
            displacement: 1,
        };
        let result = solve(&r, w, true).unwrap();
        let total_pair_distance = ((n.pow(3) - n) / 6) as u64;
        let group_gap = total_pair_distance - links.len() as u64;
        assert_eq!(result.objective, 2 * total_pair_distance + 6 * group_gap);
        assert_eq!(result.order, (0..n).collect::<Vec<_>>());
        assert_eq!(result.states, 1_048_576);
        assert_eq!(result.transitions, 10_485_760);
        verify(&r, w, &result).unwrap();
    }

    #[test]
    fn bounds_and_unrepresentable_native_weights_are_rejected_before_solving() {
        assert!(solve(
            &request(&[None; MAX_DP_NODES + 1], &[]),
            StructuralWeights::default(),
            false
        )
        .is_err());
        let r = request(&[None; 2], &[(1, 0, 1)]);
        let huge = StructuralWeights {
            span: u64::MAX,
            ..StructuralWeights::default()
        };
        let exact = solve(&r, huge, true).unwrap();
        assert_eq!(exact.objective, u64::MAX);
        verify(&r, huge, &exact).unwrap();
        let r = request(&[None; 2], &[(1, 0, 2)]);
        assert!(solve(&r, huge, false).is_err());
        let mut r = request(&[None; 3], &[(0, 2, 1)]);
        assert!(solve(&r, huge, false).is_err());
        r.edges[0].target = "missing".into();
        assert!(solve(&r, StructuralWeights::default(), false).is_err());
    }
}
