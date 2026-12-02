//! A path forest has a row order in which every transfer joins adjacent lanes.
//! Work with the undirected support: repeated and reversed transfers between
//! the same two nodes still represent just one neighbor.
use std::collections::HashMap;

pub(crate) struct AdjacentPathOrder {
    pub(crate) order: Vec<usize>,
    pub(crate) groups_contiguous: bool,
    pub(crate) preserves_input: bool,
    pub(crate) components: usize,
}

// Fixed-size slots give constant-time duplicate detection even for a pair
// carrying many parallel transfers. The sentinel is outside the node range.
fn add_neighbor(slots: &mut [usize; 2], neighbor: usize) -> Option<()> {
    if !slots.contains(&neighbor) {
        *slots.iter_mut().find(|x| **x == usize::MAX)? = neighbor;
    }
    Some(())
}

fn groups_contiguous(order: &[usize], groups: &[Option<&str>]) -> bool {
    let mut last = HashMap::new();
    for (position, &node) in order.iter().enumerate() {
        if let Some(group) = groups[node] {
            if last
                .insert(group, position)
                .is_some_and(|p| p + 1 != position)
            {
                return false;
            }
        }
    }
    true
}

/// On indexed vertices the support scan and traversal take worst-case O(n+m)
/// time and O(n) auxiliary storage. Checking named groups uses expected O(n)
/// additional time for bounded-length labels. Tie breaking uses authored
/// indices, independent of edge order and hash iteration.
pub(crate) fn adjacent_path_order(
    node_count: usize,
    edges: &[(usize, usize)],
    groups: &[Option<&str>],
) -> Option<AdjacentPathOrder> {
    if groups.len() != node_count {
        return None;
    }
    let mut neighbors = vec![[usize::MAX; 2]; node_count];
    let mut input_is_adjacent = true;
    for &(u, v) in edges {
        if u == v || u >= node_count || v >= node_count {
            return None;
        }
        add_neighbor(&mut neighbors[u], v)?;
        add_neighbor(&mut neighbors[v], u)?;
        input_is_adjacent &= u.abs_diff(v) == 1;
    }
    let mut order = Vec::with_capacity(node_count);
    let mut visited = vec![false; node_count];
    let mut components = 0;
    for start in 0..node_count {
        if visited[start] || neighbors[start][1] != usize::MAX {
            continue;
        }
        components += 1;
        let mut prev = usize::MAX;
        let mut current = start;
        loop {
            order.push(current);
            visited[current] = true;
            let next = neighbors[current]
                .iter()
                .copied()
                .find(|&v| v != prev && v != usize::MAX);
            let Some(next) = next else { break };
            prev = current;
            current = next;
        }
    }
    if order.len() != node_count {
        return None; // Unvisited degree-two vertices form a cycle.
    }
    if input_is_adjacent {
        // Among optimal adjacent orders, preserve the authored order if possible.
        order = (0..node_count).collect();
    }
    Some(AdjacentPathOrder {
        groups_contiguous: groups_contiguous(&order, groups),
        preserves_input: input_is_adjacent,
        components,
        order,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn components_ignore_orientation_multiplicity_and_edge_order() {
        let edges = [(3, 2), (2, 3), (2, 3), (0, 3), (4, 1)];
        let groups = [Some("a"), None, Some("a"), Some("a"), None, None];
        let paths = adjacent_path_order(6, &edges, &groups).unwrap();
        assert_eq!(paths.order, [0, 3, 2, 1, 4, 5]);
        assert_eq!(paths.components, 3);
        assert!(paths.groups_contiguous);
        assert!(!paths.preserves_input);
        let reversed: Vec<_> = edges.iter().rev().map(|&(u, v)| (v, u)).collect();
        assert_eq!(
            paths.order,
            adjacent_path_order(6, &reversed, &groups).unwrap().order
        );
    }

    #[test]
    fn preserves_optimal_authored_rows_and_detects_disconnected_groups() {
        let groups = [Some("same"), None, Some("same"), Some("other")];
        let paths = adjacent_path_order(4, &[(1, 0), (3, 2)], &groups).unwrap();
        assert_eq!(paths.order, [0, 1, 2, 3]);
        assert!(paths.preserves_input);
        assert!(!paths.groups_contiguous);
        let empty = adjacent_path_order(4, &[], &[None; 4]).unwrap();
        assert_eq!(empty.components, 4);
        assert!(empty.groups_contiguous && empty.preserves_input);
    }

    #[test]
    fn rejects_branches_cycles_and_invalid_endpoints() {
        for edges in [
            vec![(0, 1), (0, 2), (0, 3)],
            vec![(0, 1), (1, 2), (2, 0)],
            vec![(0, 0)],
            vec![(0, 4)],
        ] {
            assert!(adjacent_path_order(4, &edges, &[None; 4]).is_none());
        }
    }

    #[test]
    fn all_five_node_supports_match_permutations_and_production_geometry() {
        use crate::flow_scene::FlowGeometry;
        use crate::graph::Graph;
        use crate::{Edge, Kind, Node, Priority, Request};

        let n = 5;
        let pairs: Vec<_> = (0..n)
            .flat_map(|a| (a + 1..n).map(move |b| (a, b)))
            .collect();
        let groups = [Some("group"), Some("group"), None, Some("group"), None];
        let mut all_orders = vec![];
        let mut order = vec![(0..n).collect::<Vec<_>>()];
        loop {
            let mut ranks = vec![0usize; n];
            for (r, &v) in order[0].iter().enumerate() {
                ranks[v] = r;
            }
            all_orders.push(ranks);
            if !crate::search::advance(&mut order) {
                break;
            }
        }
        for mask in 0..1 << pairs.len() {
            let edges: Vec<_> = pairs
                .iter()
                .enumerate()
                .filter_map(|(i, &e)| (mask & (1 << i) != 0).then_some(e))
                .collect();
            let path = adjacent_path_order(n, &edges, &groups);
            let feasible = all_orders
                .iter()
                .any(|ranks| edges.iter().all(|&(a, b)| ranks[a].abs_diff(ranks[b]) == 1));
            assert_eq!(path.is_some(), feasible, "support {mask}");
            let Some(path) = path else { continue };
            let nodes = groups
                .iter()
                .enumerate()
                .map(|(i, group)| Node {
                    id: i.to_string(),
                    label: None,
                    group: group.map(str::to_owned),
                    layer: None,
                })
                .collect();
            // Overlapping but unequal time intervals, unequal widths, and both
            // directions on every link exercise the actual geometric scorer.
            let transfers: Vec<_> = edges
                .iter()
                .enumerate()
                .flat_map(|(i, &(a, b))| {
                    [(a, b), (b, a)]
                        .into_iter()
                        .enumerate()
                        .map(move |(j, (u, v))| Edge {
                            id: format!("{i}-{j}"),
                            source: u.to_string(),
                            target: v.to_string(),
                            start_time: Some((i + j) as u32),
                            end_time: Some((31 - i + j) as u32),
                            value: (1 + i * 7 + j) as u32,
                        })
                })
                .collect();
            let r = Request {
                version: 1,
                kind: Kind::Process,
                priority: Priority::Crossings,
                budget: 1,
                nodes,
                edges: transfers,
                overflow_gap: None,
                overflow_side: None,
            };
            let g = Graph::admit_author(&r).unwrap();
            let geometry = FlowGeometry::new(&r, &g.blocks);
            let mut ranks = vec![0; n];
            let score = g.score(&[path.order], &mut ranks);
            assert_eq!(geometry.process_penalties(&ranks), (0, 0), "support {mask}");
            assert_eq!(
                score.span,
                r.edges.iter().map(|e| u64::from(e.value)).sum::<u64>()
            );
            if path.groups_contiguous {
                assert_eq!(score.grouping, 1); // Three group members force one intervening row.
            }
        }
    }
}
