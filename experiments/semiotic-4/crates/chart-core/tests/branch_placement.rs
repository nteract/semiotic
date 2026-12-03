#![cfg(feature = "frames")]
use semiotic_chart_core::frames::branch_placement::minimize_horizontal_travel;

// Try every parent of every nonroot node in small, increasingly numbered
// trees. The oracle enumerates all internal positions on the small integer
// lattice and does not use the interval algorithm.
fn check_topology(children: &mut [Vec<usize>], next: usize) {
    if next < children.len() {
        for parent in 0..next {
            children[parent].push(next);
            check_topology(children, next + 1);
            children[parent].pop();
        }
        return;
    }
    let mut reference: Vec<_> = (0..children.len()).map(|i| (i % 4) as u32).collect();
    let mut leaf_rank = 0;
    let mut stack = vec![0];
    while let Some(i) = stack.pop() {
        if children[i].is_empty() {
            reference[i] = leaf_rank.min(3);
            leaf_rank += 1;
        }
        stack.extend(children[i].iter().rev().copied());
    }
    let result = minimize_horizontal_travel(children, 0, &reference).unwrap();
    let internal: Vec<_> = (0..children.len())
        .filter(|&i| !children[i].is_empty())
        .collect();
    let cost = |xs: &[u32]| -> u64 {
        children
            .iter()
            .enumerate()
            .map(|(i, branch)| {
                branch
                    .iter()
                    .map(|&j| u64::from(xs[i].abs_diff(xs[j])))
                    .sum::<u64>()
            })
            .sum()
    };
    let mut xs = reference.clone();
    let mut optimum = u64::MAX;
    for mut choices in 0..4u32.pow(internal.len() as u32) {
        for &i in &internal {
            xs[i] = choices % 4;
            choices /= 4;
        }
        optimum = optimum.min(cost(&xs));
    }
    let chosen: Vec<_> = result.anchors.iter().map(|a| a.x).collect();
    assert_eq!(result.lower_bound, optimum);
    assert_eq!(cost(&chosen), optimum);
    assert_eq!(result.horizontal_travel, optimum);
    if cost(&reference) == optimum
        && internal.iter().all(|&i| {
            // A parent's preferred coordinate in the subtree span is eligible for
            // preservation. The other test covers an out-of-span reference.
            let mut descendants = vec![i];
            let mut leaves = Vec::new();
            while let Some(v) = descendants.pop() {
                if children[v].is_empty() {
                    leaves.push(reference[v]);
                }
                descendants.extend(&children[v]);
            }
            (*leaves.iter().min().unwrap()..=*leaves.iter().max().unwrap()).contains(&reference[i])
        })
    {
        assert_eq!(chosen, reference);
    }
}

#[test]
fn all_small_tree_layouts_attain_the_global_bound() {
    for n in 1..=7 {
        check_topology(&mut vec![vec![]; n], 1);
    }
}

#[test]
fn validates_layers_and_preserves_leaf_and_subtree_bounds() {
    for (children, root, xs) in [
        (vec![], 0, vec![]),
        (vec![vec![]], 1, vec![0]),
        (vec![vec![]], 0, vec![]),
        (vec![vec![2], vec![]], 0, vec![0, 1]),
        (vec![vec![1], vec![0]], 0, vec![0, 1]),
        (vec![vec![1, 1], vec![]], 0, vec![0, 1]),
        (vec![vec![], vec![]], 0, vec![0, 1]),
        (vec![vec![1, 2], vec![], vec![]], 0, vec![0, 2, 1]),
    ] {
        assert!(minimize_horizontal_travel(&children, root, &xs).is_err());
    }
    let tree = [vec![], vec![2, 3, 0], vec![], vec![4], vec![]];
    let layout = minimize_horizontal_travel(&tree, 1, &[u32::MAX, 0, 0, u32::MAX, 17]).unwrap();
    assert_eq!(
        layout.anchors.iter().map(|a| a.x).collect::<Vec<_>>(),
        [u32::MAX, 17, 0, 17, 17]
    );
    assert_eq!(layout.horizontal_travel, u64::from(u32::MAX));
    assert!(layout.reference_travel > u64::from(u32::MAX));
}

#[cfg(not(target_arch = "wasm32"))]
use proptest::prelude::*;

#[cfg(not(target_arch = "wasm32"))]
proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn placements_attain_small_lattice_optimum(
        parents in prop::collection::vec(0usize..7,0..=6), references in prop::array::uniform7(0u32..4),
    ) {
        let mut children = vec![Vec::new(); parents.len() + 1];
        for (i, parent) in parents.iter().enumerate() {
            children[parent % (i + 1)].push(i + 1);
        }
        let mut stack = vec![0];
        let mut leaves = Vec::new();
        let mut branches = Vec::new();
        while let Some(node) = stack.pop() {
            if children[node].is_empty() {
                leaves.push(node)
            } else {
                branches.push(node)
            }
            stack.extend(children[node].iter().rev());
        }
        let mut reference = references[..children.len()].to_vec();
        let mut ordered: Vec<_> = leaves.iter().map(|&i| reference[i]).collect();
        ordered.sort_unstable();
        for (&node, x) in leaves.iter().zip(ordered) {
            reference[node] = x;
        }
        let result = minimize_horizontal_travel(&children, 0, &reference).unwrap();
        let cost = |placement: &[u32]| {
            parents
                .iter()
                .enumerate()
                .map(|(i, p)| u64::from(placement[p % (i + 1)].abs_diff(placement[i + 1])))
                .sum::<u64>()
        };
        let mut points = reference.clone();
        let minimum = (0..4usize.pow(branches.len() as u32))
            .map(|mut candidate| {
                for &i in &branches {
                    points[i] = (candidate % 4) as u32;
                    candidate /= 4;
                }
                cost(&points)
            })
            .min()
            .unwrap();
        let actual: Vec<_> = result.anchors.iter().map(|a| a.x).collect();
        prop_assert!(leaves.iter().all(|&i| actual[i] == reference[i]));
        prop_assert_eq!(cost(&actual), minimum);
        prop_assert_eq!(result.lower_bound, minimum);
        prop_assert_eq!(result.horizontal_travel, minimum);
    }
}
