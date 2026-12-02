use super::{
    graph::Graph, Layout, Priority, Request, Score, Stage, MAX_SAFE_INTEGER, MAX_TERM_VISITS,
};
use std::collections::HashMap;

type Order = Vec<Vec<usize>>;

#[derive(Clone)]
struct Candidate {
    order: Order,
    score: Score,
}
impl Candidate {
    fn stage(&self, r: &Request) -> Stage {
        Stage {
            order: self
                .order
                .iter()
                .map(|block| block.iter().map(|&i| r.nodes[i].id.clone()).collect())
                .collect(),
            score: self.score,
        }
    }
}

pub(crate) fn search_space(blocks: &[Vec<usize>]) -> Option<u64> {
    let mut size = 1u64;
    for block in blocks {
        for k in 2..=block.len() {
            size = size.checked_mul(k as u64)?;
            if size > MAX_SAFE_INTEGER {
                return None;
            }
        }
    }
    Some(size)
}

// Each block starts in input-index order. Its permutations form one digit of
// an odometer. On carry, restore the ascending order for the next block.
pub(crate) fn advance(order: &mut [Vec<usize>]) -> bool {
    for block in order.iter_mut().rev() {
        if let Some(i) = (1..block.len()).rev().find(|&i| block[i - 1] < block[i]) {
            let last = (i..block.len())
                .rev()
                .find(|&j| block[j] > block[i - 1])
                .unwrap();
            block.swap(i - 1, last);
            block[i..].reverse();
            return true;
        }
        block.reverse();
    }
    false
}

fn adjacent_to(order: &[Vec<usize>], original: &[Vec<usize>]) -> bool {
    let mut swapped = false;
    for (block, base) in order.iter().zip(original) {
        let Some(first) = block.iter().zip(base).position(|(a, b)| a != b) else {
            continue;
        };
        if swapped
            || first + 1 >= block.len()
            || block[first] != base[first + 1]
            || block[first + 1] != base[first]
            || block[first + 2..] != base[first + 2..]
        {
            return false;
        }
        swapped = true;
    }
    swapped
}

// Group order is shared across columns. Taking the first occurrence as its
// anchor preserves authored ties. An unlabeled node has its own anchor.
pub(crate) fn grouped_order(order: &Order, r: &Request) -> Order {
    let mut first = HashMap::new();
    let mut anchors = vec![0; r.nodes.len()];
    for (index, &node) in order.iter().flatten().enumerate() {
        anchors[node] = match r.nodes[node].group.as_deref() {
            Some(group) => *first.entry(group).or_insert(index),
            None => index,
        };
    }
    let mut grouped = order.clone();
    for block in &mut grouped {
        block.sort_by_key(|&node| anchors[node]);
    }
    grouped
}

fn best_neighbor(
    base: &Candidate,
    g: &Graph,
    priority: Priority,
    ranks: &mut [usize],
    allowance: u32,
) -> (Candidate, u32) {
    let mut next = base.clone();
    let mut order = base.order.clone();
    let mut evaluations = 0;
    for column in 0..order.len() {
        for i in 1..order[column].len() {
            if evaluations == allowance {
                return (next, evaluations);
            }
            order[column].swap(i - 1, i);
            let score = g.score(&order, ranks);
            evaluations += 1;
            if score.key(priority) < next.score.key(priority) {
                next = Candidate {
                    order: order.clone(),
                    score,
                };
            }
            order[column].swap(i - 1, i);
        }
    }
    (next, evaluations)
}

pub(crate) fn solve(r: &Request, g: &Graph) -> Layout {
    let space = search_space(&g.blocks);
    let limit = r.budget.min((MAX_TERM_VISITS / g.cost_per_order()) as u32);
    let mut ranks = vec![0; r.nodes.len()];
    let authored = Candidate {
        order: g.blocks.clone(),
        score: g.score(&g.blocks, &mut ranks),
    };
    let mut local = authored.clone();
    let mut best = authored.clone();
    let mut evaluated = 1;
    let mut local_evaluated = 1;
    let exact = space.is_some_and(|s| s <= u64::from(limit));
    if exact {
        let mut order = g.blocks.clone();
        while advance(&mut order) {
            let score = g.score(&order, &mut ranks);
            evaluated += 1;
            if adjacent_to(&order, &g.blocks) {
                local_evaluated += 1;
                if score.key(r.priority) < local.score.key(r.priority) {
                    local = Candidate {
                        order: order.clone(),
                        score,
                    };
                }
            }
            if score.key(r.priority) < best.score.key(r.priority) {
                best = Candidate {
                    order: order.clone(),
                    score,
                };
            }
        }
        debug_assert_eq!(Some(u64::from(evaluated)), space);
    } else {
        let (first, examined) =
            best_neighbor(&authored, g, r.priority, &mut ranks, limit - evaluated);
        evaluated += examined;
        local_evaluated = evaluated;
        local = first;
        best = local.clone();
        if evaluated < limit {
            let grouped = grouped_order(&local.order, r);
            let barycenter = g.barycenter_order(&local.order);
            let grouped_center = grouped_order(&barycenter, r);
            let seeds = [grouped, barycenter, grouped_center];
            for (i, seed) in seeds.iter().enumerate() {
                if evaluated == limit {
                    break;
                }
                if seed != &local.order && seed != &authored.order && !seeds[..i].contains(seed) {
                    let score = g.score(seed, &mut ranks);
                    evaluated += 1;
                    if score.key(r.priority) < best.score.key(r.priority) {
                        best = Candidate {
                            order: seed.clone(),
                            score,
                        };
                    }
                }
            }
        }
        // The authored neighborhood has already been scanned. Restart descent
        // only when an examined neighbor or group seed improved the incumbent.
        while evaluated < limit && best.score != authored.score {
            let (next, examined) =
                best_neighbor(&best, g, r.priority, &mut ranks, limit - evaluated);
            evaluated += examined;
            if next.score == best.score {
                break;
            }
            best = next;
        }
    }
    let authored = authored.stage(r);
    Layout {
        version: 1,
        kind: r.kind,
        priority: r.priority,
        graph: g.frame(r),
        blocks: authored.order.clone(),
        status: if exact {
            "exhaustive"
        } else {
            "budget-limited"
        },
        evaluated,
        local_evaluated,
        effective_budget: limit,
        search_space: space,
        authored,
        local: local.stage(r),
        optimized: best.stage(r),
    }
}
