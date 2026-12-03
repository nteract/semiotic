//! Place branches of an ordered Hierarchies layer with the least total
//! horizontal parent–child displacement, holding the leaf coordinates fixed.

use crate::layout_kernel::{finish, LayoutKernel, LayoutResult};

#[derive(Clone, Copy, Default)]
struct Interval {
    low: u32,
    high: u32,
}

impl Interval {
    fn point(x: u32) -> Self {
        Self { low: x, high: x }
    }

    fn nearest(self, x: u32) -> u32 {
        x.clamp(self.low, self.high)
    }
}

/// One position and the full range of optimal positions for this subtree's
/// root when its own parent link is omitted.
#[derive(Clone, Copy, Debug)]
pub struct Anchor {
    pub x: u32,
    pub reference_x: u32,
    pub low: u32,
    pub high: u32,
}

#[derive(Debug)]
pub struct Placement {
    /// In the same index order as the input nodes.
    pub anchors: Vec<Anchor>,
    /// The attained sum of absolute coordinate differences over tree edges.
    pub horizontal_travel: u64,
    /// Sum of the unavoidable distances at every branching, computed before
    /// choosing internal positions.
    pub lower_bound: u64,
    /// The same edge measurement on the supplied reference coordinates.
    pub reference_travel: u64,
}

// Each child contributes two endpoints. Disjoint, ordered descendant leaf
// spans put all 2k endpoints in order without a sort.
fn endpoint(children: &[usize], minima: &[Interval], index: usize) -> u32 {
    let child = minima[children[index / 2]];
    if index % 2 == 0 {
        child.low
    } else {
        child.high
    }
}

// Linking a subtree to its parent adds the parent's location twice to the
// endpoint list. Only the two central endpoints (and their neighbors) matter.
fn linked_minima(children: &[usize], minima: &[Interval], node: usize, parent: u32) -> Interval {
    let interval = minima[node];
    let k = children.len();
    if parent < interval.low {
        Interval {
            low: if k == 1 {
                parent
            } else {
                parent.max(endpoint(children, minima, k - 2))
            },
            high: interval.low,
        }
    } else if parent > interval.high {
        Interval {
            low: interval.high,
            high: if k == 1 {
                parent
            } else {
                parent.min(endpoint(children, minima, k + 1))
            },
        }
    } else {
        Interval::point(parent)
    }
}

/// Minimize horizontal travel in two linear passes. Children appear in the
/// intended reading order. Leaves are pinned to their reference coordinates,
/// which must be nondecreasing in that order. Internal reference coordinates
/// select among equally short layouts. Coordinates may use any common
/// nonnegative integer unit. The lower bound also applies to real-valued
/// internal positions for those fixed leaves.
pub fn minimize_horizontal_travel(
    children: &[Vec<usize>],
    root: usize,
    reference_x: &[u32],
) -> Result<Placement, &'static str> {
    BranchPlacement {
        children,
        root,
        reference_x,
    }
    .layout()
    .map(|(geometry, _, _)| geometry)
}

struct BranchPlacement<'a> {
    children: &'a [Vec<usize>],
    root: usize,
    reference_x: &'a [u32],
}

impl LayoutKernel for BranchPlacement<'_> {
    type Geometry = Placement;
    type Error = &'static str;

    fn layout(self) -> Result<LayoutResult<Placement>, Self::Error> {
        let Self {
            children,
            root,
            reference_x,
        } = self;
        let n = children.len();
        // Each edge contributes at most u32::MAX to a u64 total.
        if root >= n || reference_x.len() != n || n > u32::MAX as usize {
            return Err("supply one reference coordinate per node and an existing root");
        }
        let mut order = Vec::with_capacity(n);
        let mut seen = vec![false; n];
        let mut stack = vec![root];
        let mut previous_leaf = None;
        while let Some(i) = stack.pop() {
            if i >= n || seen[i] {
                return Err("children must form a tree with each node reached once");
            }
            seen[i] = true;
            order.push(i);
            if children[i].is_empty() {
                if previous_leaf.is_some_and(|x| reference_x[i] < x) {
                    return Err("leaf coordinates must follow the given child order");
                }
                previous_leaf = Some(reference_x[i]);
            }
            stack.extend(children[i].iter().rev().copied());
        }
        if order.len() != n {
            return Err("every node must descend from the root");
        }

        let mut minima: Vec<_> = reference_x.iter().copied().map(Interval::point).collect();
        let mut spans = minima.clone();
        let mut lower_bound = 0;
        for &i in order.iter().rev() {
            let branch = &children[i];
            let k = branch.len();
            if k == 0 {
                continue;
            }
            let low = endpoint(branch, &minima, k - 1);
            let high = endpoint(branch, &minima, k);
            minima[i] = Interval { low, high };
            spans[i] = Interval {
                low: spans[branch[0]].low,
                high: spans[branch[k - 1]].high,
            };
            // Any point in the median interval minimizes the sum of distances
            // to the child intervals. Use its lower endpoint for the bound.
            for &child in branch {
                lower_bound += u64::from(low.abs_diff(minima[child].nearest(low)));
            }
        }

        let mut anchors: Vec<_> = minima
            .iter()
            .zip(reference_x)
            .map(|(interval, &preferred)| Anchor {
                x: interval.nearest(preferred),
                reference_x: preferred,
                low: interval.low,
                high: interval.high,
            })
            .collect();
        let mut horizontal_travel = 0;
        let mut reference_travel = 0;
        for parent in order {
            let x = anchors[parent].x;
            for &child in &children[parent] {
                if !children[child].is_empty() {
                    let options = linked_minima(&children[child], &minima, child, x);
                    anchors[child].x = options.nearest(spans[child].nearest(reference_x[child]));
                }
                horizontal_travel += u64::from(x.abs_diff(anchors[child].x));
                reference_travel += u64::from(reference_x[parent].abs_diff(reference_x[child]));
            }
        }
        debug_assert_eq!(horizontal_travel, lower_bound);
        Ok(finish(
            Placement {
                anchors,
                horizontal_travel,
                lower_bound,
                reference_travel,
            },
            |p| {
                let errors = children
                    .iter()
                    .zip(&p.anchors)
                    .filter(|(branch, anchor)| branch.is_empty() && anchor.x != anchor.reference_x)
                    .count();
                (
                    errors,
                    Some(p.horizontal_travel.into()),
                    p.lower_bound.into(),
                    n,
                )
            },
        ))
    }
}
