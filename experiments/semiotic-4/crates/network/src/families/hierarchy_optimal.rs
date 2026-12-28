//! Exact leaf reading order with the parent tree and subtree contiguity fixed.
use super::{geometry::Geometry, Graph, Input as FamilyInput, Kind, Node, WireEdge};
use crate::goals::Goals;
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use semiotic_chart_core::object::{object, objects};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
struct Prices {
    #[serde(deserialize_with = "crate::algorithm_price")]
    keep_groups_together: u64,
    #[serde(deserialize_with = "crate::algorithm_price")]
    keep_order: u64,
}
fn defaults() -> Prices {
    Prices {
        keep_groups_together: 5,
        keep_order: 1,
    }
}
fn budget() -> u32 {
    100_000
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Request {
    kind: String,
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Node>,
    #[serde(default, deserialize_with = "objects")]
    edges: Vec<WireEdge>,
    #[serde(default = "defaults", deserialize_with = "object")]
    costs: Prices,
    #[serde(default = "budget")]
    search_budget: u32,
    #[serde(default)]
    include_scene: bool,
    /// What the chart is for. The dispatcher reads it and reports on it; the
    /// solver's result does not depend on it.
    #[serde(default, rename = "intent")]
    _intent: Option<serde::de::IgnoredAny>,
}
#[derive(Clone, Copy, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Metrics {
    group_changes: u64,
    reversed_siblings: u64,
}
impl Prices {
    fn cost(self, m: Metrics) -> u64 {
        self.keep_groups_together * m.group_changes + self.keep_order * m.reversed_siblings
    }
}
#[derive(Clone)]
struct Choice {
    traversal: Vec<usize>,
    metrics: Metrics,
}
type Ends = (usize, usize);
type Table = BTreeMap<Ends, Choice>;
struct Problem<'a> {
    children: &'a [Vec<usize>],
    groups: Vec<usize>,
    costs: Prices,
}
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Work {
    joins: u32,
    retained_states: usize,
    largest_sibling_set: usize,
}
impl Problem<'_> {
    fn preorder(&self, v: usize, group_order: bool, out: &mut Vec<usize>) -> usize {
        out.push(v);
        let mut branches: Vec<_> = self.children[v]
            .iter()
            .map(|&i| {
                let mut subtree = Vec::new();
                let first = self.preorder(i, group_order, &mut subtree);
                (first, subtree)
            })
            .collect();
        if group_order {
            branches.sort_by_key(|(key, _)| *key);
        }
        let first = branches
            .first()
            .map(|(key, _)| *key)
            .unwrap_or(self.groups[v]);
        for (_, nodes) in branches {
            out.extend(nodes);
        }
        first
    }
    fn score(&self, order: &[usize]) -> Metrics {
        let mut y = vec![0; order.len()];
        for (j, &v) in order.iter().enumerate() {
            y[v] = j;
        }
        let mut metrics = Metrics::default();
        let mut last = None;
        for &v in order {
            if self.children[v].is_empty() {
                let current = self.groups[v];
                metrics.group_changes +=
                    u64::from(last.is_some_and(|previous| previous != current));
                last = Some(current);
            }
            for (j, &a) in self.children[v].iter().enumerate() {
                metrics.reversed_siblings += self.children[v][..j]
                    .iter()
                    .filter(|&&b| y[b] > y[a])
                    .count() as u64;
            }
        }
        metrics
    }
    // For a given subset of children and the two boundary groups, every
    // outside continuation adds identical group and sibling-inversion charges.
    fn solve_node(&self, v: usize, work: &mut Work, limit: u32) -> Option<Table> {
        let siblings = &self.children[v];
        if siblings.is_empty() {
            return Some(BTreeMap::from([(
                (self.groups[v], self.groups[v]),
                Choice {
                    traversal: vec![v],
                    metrics: Metrics::default(),
                },
            )]));
        }
        if siblings.len() > 8 {
            return None;
        }
        let child_tables = siblings
            .iter()
            .map(|&i| self.solve_node(i, work, limit))
            .collect::<Option<Vec<_>>>()?;
        let full = (1 << siblings.len()) - 1;
        let mut table = vec![Table::new(); full + 1];
        for (j, choices) in child_tables.iter().enumerate() {
            table[1 << j] = choices.clone();
        }
        for mask in 1..full {
            let (done, future) = table.split_at_mut(mask + 1);
            let current = &done[mask];
            for (j, right) in child_tables.iter().enumerate() {
                if (1 << j) & mask != 0 {
                    continue;
                }
                let inversions = (mask >> (j + 1)).count_ones() as u64;
                let target = &mut future[(mask | (1 << j)) - mask - 1];
                for (&(first, last), a) in current {
                    for (&(next, end), b) in right {
                        if work.joins >= limit {
                            return None;
                        }
                        work.joins += 1;
                        let metrics = Metrics {
                            group_changes: a.metrics.group_changes
                                + b.metrics.group_changes
                                + u64::from(last != next),
                            reversed_siblings: a.metrics.reversed_siblings
                                + b.metrics.reversed_siblings
                                + inversions,
                        };
                        let key = (first, end);
                        if target.get(&key).is_none_or(|other| {
                            self.costs.cost(metrics) < self.costs.cost(other.metrics)
                        }) {
                            let mut traversal = a.traversal.clone();
                            traversal.extend_from_slice(&b.traversal);
                            target.insert(key, Choice { traversal, metrics });
                        }
                    }
                }
            }
        }
        work.retained_states += table.iter().map(BTreeMap::len).sum::<usize>();
        let mut result = table.pop()?;
        for chosen in result.values_mut() {
            chosen.traversal.insert(0, v);
        }
        Some(result)
    }
}
pub fn solve_json(bytes: &[u8]) -> Result<Value, String> {
    solve_layout(bytes)
        .map(|(geometry, _, _)| geometry)
        .map_err(String::from)
}

pub(crate) fn solve_layout(bytes: &[u8]) -> Result<LayoutResult<Value>, crate::Refusal> {
    crate::solve_kernel_json::<Request>(bytes)
}

impl LayoutKernel for Request {
    type Geometry = Value;
    type Error = crate::Refusal;

    fn layout(self) -> Result<LayoutResult<Value>, Self::Error> {
        let req = self;
        let (kind, base) = match req.kind.as_str() {
            "tree-optimal" => (Kind::Tree, "tree"),
            "cluster-optimal" => (Kind::Cluster, "cluster"),
            "partition-optimal" => (Kind::Partition, "partition"),
            _ => return Err("expected a tree, cluster or partition optimality profile".into()),
        };
        if req.search_budget > 1_000_000 {
            return Err("searchBudget must be 0..1000000".into());
        }
        let family = FamilyInput {
            kind,
            nodes: req.nodes,
            edges: req.edges,
            goals: Goals::default(),
            intent: None,
            branch_placement: None,
            orientation: None,
            edge_style: None,
            pad_angle: None,
            group_width: None,
            tiling: None,
        };
        let g = Graph::from_input(&family)?;
        let root = g.root.ok_or("expected a rooted hierarchy")?;
        let labels: BTreeSet<_> = g.nodes.iter().filter_map(|n| n.group.as_deref()).collect();
        let indices: BTreeMap<_, _> = labels
            .into_iter()
            .enumerate()
            .map(|(i, name)| (name, i + 1))
            .collect();
        let p = Problem {
            children: &g.children,
            groups: g
                .nodes
                .iter()
                .map(|n| n.group.as_deref().map_or(0, |s| indices[s]))
                .collect(),
            costs: req.costs,
        };
        let mut authored = Vec::new();
        p.preorder(root, false, &mut authored);
        let baseline = p.score(&authored);
        let classes: BTreeSet<_> = authored
            .iter()
            .filter(|&&v| g.children[v].is_empty())
            .map(|&v| p.groups[v])
            .collect();
        let mut lower = classes.len().saturating_sub(1) as u64 * req.costs.keep_groups_together;
        let mut best = Choice {
            traversal: authored.clone(),
            metrics: baseline,
        };
        let mut work = Work {
            largest_sibling_set: g.children.iter().map(Vec::len).max().unwrap_or(0),
            ..Work::default()
        };
        let mut method = "group-count-bound";
        if req.costs.cost(best.metrics) > lower {
            let mut grouped = Vec::new();
            p.preorder(root, true, &mut grouped);
            let metrics = p.score(&grouped);
            if req.costs.cost(metrics) < req.costs.cost(best.metrics) {
                best = Choice {
                    traversal: grouped,
                    metrics,
                };
            }
        }
        if req.costs.cost(best.metrics) > lower && work.largest_sibling_set <= 8 {
            if let Some(table) = p.solve_node(root, &mut work, req.search_budget) {
                let optimum = table
                    .into_values()
                    .min_by_key(|c| req.costs.cost(c.metrics))
                    .ok_or("empty hierarchy table")?;
                if req.costs.cost(optimum.metrics) < req.costs.cost(best.metrics) {
                    best = optimum;
                }
                lower = req.costs.cost(best.metrics);
                method = "boundary-group-dp";
            }
        }
        let upper = req.costs.cost(best.metrics);
        let ids = |v: &[usize]| v.iter().map(|&i| &g.nodes[i].id).collect::<Vec<_>>();
        let leaf_order = best
            .traversal
            .iter()
            .copied()
            .filter(|&i| g.children[i].is_empty())
            .collect::<Vec<_>>();
        let (best, invariants, telemetry) = finish(best, |b| {
            let errors = crate::permutation_errors(b.traversal.iter().copied(), g.nodes.len());
            (
                errors,
                Some(upper.into()),
                lower.into(),
                work.joins as usize,
            )
        });
        let mut out = json!({"kind":req.kind,"family":base,"costs":req.costs,"order":ids(&best.traversal),"leafOrder":ids(&leaf_order),
        "metrics":best.metrics,"authoredMetrics":baseline,"lowerBound":lower,"upperBound":upper,"gap":upper-lower,
        "optimal":upper==lower,"method":method,"work":work});
        if req.include_scene {
            out["scene"] = json!(Geometry::build(&g, kind, best.traversal).scene(&g));
            out["authoredScene"] = json!(Geometry::build(&g, kind, authored).scene(&g));
        }
        Ok((out, invariants, telemetry))
    }
}
