//! Factor the zero-displacement pair objective into independent components.
//! Internal lane distances can only shrink when outside vertices are removed;
//! concatenating independently optimal component orders retains those distances.
use crate::process_dp::{self, StructuralWeights, MAX_DP_NODES};
use crate::{Kind, Request};
use std::collections::HashMap;

/// At most two full 20-node tables' worth of work (20,971,520 transitions).
/// Tables are constructed one component at a time, so peak memory is unchanged.
const MAX_COMPONENT_STATES: usize = 2 << MAX_DP_NODES;

pub(crate) struct ComponentSolution {
    pub(crate) order: Vec<usize>,
    pub(crate) objective: u64,
    pub(crate) states: usize,
    pub(crate) transitions: u64,
    pub(crate) components: usize,
}

pub(crate) fn solve_components(
    r: &Request,
    ends: &[(usize, usize)],
    weights: StructuralWeights,
) -> Result<Option<ComponentSolution>, String> {
    if weights.displacement != 0 {
        return Ok(None);
    }
    if r.kind != Kind::Process || ends.len() != r.edges.len() {
        return Err("expected indexed process transfers".into());
    }
    let n = r.nodes.len();
    let mut neighbors = vec![vec![]; n];
    let mut connect = |u: usize, v: usize| {
        neighbors[u].push(v);
        neighbors[v].push(u);
    };
    let active_transfers = weights.span != 0 || weights.per_transfer != 0;
    if active_transfers {
        for &(u, v) in ends {
            if u >= n || v >= n || u == v {
                return Err("invalid indexed process transfer".into());
            }
            connect(u, v);
        }
    }
    if weights.group != 0 {
        let mut anchors = HashMap::new();
        for (i, node) in r.nodes.iter().enumerate() {
            if let Some(group) = node.group.as_deref() {
                let &mut anchor = anchors.entry(group).or_insert(i);
                if anchor != i {
                    connect(anchor, i);
                }
            }
        }
    }

    let mut component = vec![usize::MAX; n];
    let mut sizes = vec![];
    for i in 0..n {
        if component[i] != usize::MAX {
            continue;
        }
        let id = sizes.len();
        component[i] = id;
        let mut todo = vec![i];
        let mut size = 0;
        while let Some(v) = todo.pop() {
            size += 1;
            for &u in &neighbors[v] {
                if component[u] == usize::MAX {
                    component[u] = id;
                    todo.push(u);
                }
            }
        }
        if size > MAX_DP_NODES {
            return Ok(None);
        }
        sizes.push(size);
    }
    if sizes.len() <= 1 {
        return Ok(None);
    }
    let states: usize = sizes.iter().filter(|&&k| k > 1).map(|k| 1usize << k).sum();
    if states > MAX_COMPONENT_STATES {
        return Ok(None);
    }

    let mut members = vec![vec![]; sizes.len()];
    let mut links = vec![vec![]; sizes.len()];
    // Both component order and local indexing follow ascending authored index.
    for (i, &id) in component.iter().enumerate() {
        members[id].push(i);
    }
    if active_transfers {
        for (edge, &(u, _)) in r.edges.iter().zip(ends) {
            links[component[u]].push(edge.clone());
        }
    }
    let mut solution = ComponentSolution {
        order: Vec::with_capacity(n),
        objective: 0,
        states,
        transitions: 0,
        components: sizes.len(),
    };
    for (nodes, edges) in members.into_iter().zip(links) {
        if nodes.len() == 1 {
            solution.order.push(nodes[0]);
            continue;
        }
        let local = Request {
            version: r.version,
            kind: r.kind,
            nodes: nodes.iter().map(|&v| r.nodes[v].clone()).collect(),
            edges,
            budget: r.budget,
            priority: r.priority,
            overflow_side: None,
            overflow_gap: None,
        };
        let result = process_dp::solve(&local, weights, false)?;
        solution.objective = solution
            .objective
            .checked_add(result.objective)
            .ok_or("component objective exceeds the supported integer range")?;
        solution.transitions += result.transitions;
        solution
            .order
            .extend(result.order.iter().map(|&v| nodes[v]));
    }
    Ok(Some(solution))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Edge, Node, Priority};

    fn model(groups: Vec<Option<String>>, ends: &[(usize, usize)]) -> Request {
        Request {
            version: 1,
            kind: Kind::Process,
            priority: Priority::default(),
            budget: 1,
            overflow_side: None,
            overflow_gap: None,
            nodes: groups
                .into_iter()
                .enumerate()
                .map(|(i, group)| Node {
                    id: i.to_string(),
                    group,
                    layer: None,
                    label: None,
                })
                .collect(),
            edges: ends
                .iter()
                .enumerate()
                .map(|(i, &(u, v))| Edge {
                    id: i.to_string(),
                    source: u.to_string(),
                    target: v.to_string(),
                    value: (i % 5 + 1) as u32,
                    start_time: Some(0),
                    end_time: Some(10),
                })
                .collect(),
        }
    }

    #[test]
    fn decomposition_matches_one_global_table_with_interleaved_groups_and_transfers() {
        let ends = [(0, 4), (4, 2), (2, 0), (0, 4), (3, 5), (6, 7)];
        let mut groups = vec![None; 8];
        for i in [1, 3, 5] {
            groups[i] = Some("alpha".into());
        }
        for i in [4, 6] {
            groups[i] = Some("beta".into());
        }
        let request = model(groups, &ends);
        for span in [0, 3] {
            for per_transfer in [0, 7] {
                for group in [0, 9] {
                    let w = StructuralWeights {
                        span,
                        per_transfer,
                        group,
                        displacement: 0,
                    };
                    let result = solve_components(&request, &ends, w).unwrap().unwrap();
                    let oracle = process_dp::solve(&request, w, false).unwrap();
                    assert_eq!(result.objective, oracle.objective);
                    let mut rank = [0usize; 8];
                    for (i, &v) in result.order.iter().enumerate() {
                        rank[v] = i;
                    }
                    let distance: u64 = ends
                        .iter()
                        .zip(&request.edges)
                        .map(|(&(u, v), e)| {
                            let d = rank[u].abs_diff(rank[v]) as u64;
                            u64::from(e.value) * w.span * d + w.per_transfer * (d - 1)
                        })
                        .sum();
                    let gaps: u64 = [(1, 3), (1, 5), (3, 5), (4, 6)]
                        .iter()
                        .map(|&(u, v)| w.group * (rank[u].abs_diff(rank[v]) as u64 - 1))
                        .sum();
                    assert_eq!(distance + gaps, result.objective);
                    assert!(result.states < oracle.states);
                }
            }
        }
    }

    #[test]
    fn permits_large_forests_and_rejects_global_anchors_and_excess_work_before_dp() {
        let n = 90;
        let ends: Vec<_> = (0..n).filter(|i| i % 3 != 2).map(|i| (i, i + 1)).collect();
        let request = model(vec![None; n], &ends);
        let w = StructuralWeights {
            span: 1,
            ..Default::default()
        };
        let result = solve_components(&request, &ends, w).unwrap().unwrap();
        assert_eq!(
            (result.components, result.states, result.transitions),
            (30, 240, 360)
        );
        assert!(solve_components(
            &request,
            &ends,
            StructuralWeights {
                displacement: 1,
                ..w
            }
        )
        .unwrap()
        .is_none());
        let connected = model(vec![Some("together".into()); 5], &[]);
        let grouped = StructuralWeights {
            group: 1,
            ..Default::default()
        };
        assert!(solve_components(&connected, &[], grouped)
            .unwrap()
            .is_none());
        for group_size in [20, 21] {
            let request = model(
                (0..63)
                    .map(|i| Some((i / group_size).to_string()))
                    .collect(),
                &[],
            );
            let w = StructuralWeights {
                group: 1,
                ..Default::default()
            };
            assert!(solve_components(&request, &[], w).unwrap().is_none());
        }
    }
}
