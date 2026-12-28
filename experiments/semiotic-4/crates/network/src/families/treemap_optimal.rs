//! Minimax strip treemaps inside one focused parent. A strip spans the full
//! selected axis and contains a contiguous run of authored children.
use super::{Graph, Input as FamilyInput, Kind, Node, WireEdge};
use crate::{goals::Goals, present};
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use semiotic_chart_core::object::objects;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cmp::Ordering;

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Axis {
    Horizontal,
    Vertical,
    Either,
}
fn both() -> Axis {
    Axis::Either
}
fn width() -> u64 {
    600
}
fn height() -> u64 {
    400
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    kind: String,
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Node>,
    #[serde(default, deserialize_with = "objects")]
    edges: Vec<WireEdge>,
    #[serde(default = "both")]
    axis: Axis,
    #[serde(default = "width")]
    width: u64,
    #[serde(default = "height")]
    height: u64,
    #[serde(default, deserialize_with = "present")]
    parent_id: Option<String>,
    #[serde(default)]
    include_scene: bool,
    /// What the chart is for. The dispatcher reads it and reports on it; the
    /// solver's result does not depend on it.
    #[serde(default, rename = "intent")]
    _intent: Option<serde::de::IgnoredAny>,
}

// Dimensions <= 4096 and total leaf weight <= 64 million. Each product in
// a ratio fits u64; multiplying numerator and denominator for a comparison
// fits u128. Scoring never converts a ratio to floating point.
#[derive(Clone, Copy, Debug)]
struct Ratio(u64, u64);
impl Ratio {
    const ONE: Self = Self(1, 1);
    fn wire(self) -> Value {
        let (mut a, mut b) = (self.0, self.1);
        while b > 0 {
            (a, b) = (b, a % b);
        }
        json!({"numerator":(self.0/a).to_string(),"denominator":(self.1/a).to_string()})
    }
}
impl PartialEq for Ratio {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other) == Ordering::Equal
    }
}
impl Eq for Ratio {}
impl PartialOrd for Ratio {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Ratio {
    fn cmp(&self, r: &Self) -> Ordering {
        (u128::from(self.0) * u128::from(r.1)).cmp(&(u128::from(r.0) * u128::from(self.1)))
    }
}

#[derive(Clone, Copy)]
struct Frame {
    across: u64,
    deep: u64,
    total: u64,
}
impl Frame {
    fn worst(self, sum: u64, small: u64, big: u64) -> Ratio {
        let across = self.across * self.total;
        let deep = self.deep * sum * sum;
        Ratio(across * big, deep).max(Ratio(deep, across * small))
    }
}
struct Plan {
    axis: Axis,
    ends: Vec<usize>,
    worst: Ratio,
}
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Work {
    strip_evaluations: usize,
    uniform_strip_counts: usize,
}

fn exact(axis: Axis, f: Frame, weights: &[u64], work: &mut Work) -> Plan {
    let n = weights.len();
    if weights.iter().all(|&w| w == weights[0]) {
        let unit = weights[0];
        let mut choice = None;
        for k in 1..=n {
            let short = n / k;
            let long = n.div_ceil(k);
            let worst = f.worst(short as u64 * unit, unit, unit).max(f.worst(
                long as u64 * unit,
                unit,
                unit,
            ));
            work.uniform_strip_counts += 1;
            if choice.is_none_or(|(_, score)| worst < score) {
                choice = Some((k, worst))
            }
        }
        let (k, worst) = choice.unwrap();
        let mut end = 0;
        let ends = (0..k)
            .map(|i| {
                end += n / k + usize::from(i < n % k);
                end
            })
            .collect();
        return Plan { axis, ends, worst };
    }
    let mut table = vec![Ratio::ONE; n + 1];
    let mut predecessor = vec![0; n + 1];
    for end in 1..=n {
        let (mut sum, mut small, mut big) = (0, u64::MAX, 0);
        for start in (0..end).rev() {
            let w = weights[start];
            sum += w;
            small = small.min(w);
            big = big.max(w);
            let price = table[start].max(f.worst(sum, small, big));
            work.strip_evaluations += 1;
            if start == end - 1 || price < table[end] {
                table[end] = price;
                predecessor[end] = start;
            }
        }
    }
    let mut ends = Vec::new();
    let mut end = n;
    while end > 0 {
        ends.push(end);
        end = predecessor[end];
    }
    ends.reverse();
    Plan {
        axis,
        ends,
        worst: table[n],
    }
}

fn greedy(axis: Axis, f: Frame, weights: &[u64]) -> Plan {
    let mut plan = Plan {
        axis,
        ends: vec![],
        worst: Ratio::ONE,
    };
    let mut start = 0;
    while start < weights.len() {
        let mut end = start + 1;
        let mut sum = weights[start];
        let mut small = sum;
        let mut big = sum;
        let mut current = f.worst(sum, small, big);
        while end < weights.len() {
            let w = weights[end];
            let next = f.worst(sum + w, small.min(w), big.max(w));
            if next > current {
                break;
            }
            end += 1;
            sum += w;
            small = small.min(w);
            big = big.max(w);
            current = next;
        }
        plan.worst = plan.worst.max(current);
        plan.ends.push(end);
        start = end;
    }
    plan
}

fn strips(plan: &Plan, g: &Graph<'_>, items: &[usize]) -> Vec<Vec<String>> {
    let mut start = 0;
    plan.ends
        .iter()
        .map(|&end| {
            let group = items[start..end]
                .iter()
                .map(|&i| g.nodes[i].id.clone())
                .collect();
            start = end;
            group
        })
        .collect()
}

fn scene(plan: &Plan, g: &Graph<'_>, items: &[usize], width: u64, height: u64) -> Value {
    let total = items.iter().map(|&i| g.values[i]).sum::<u64>() as f64;
    let flip = plan.axis == Axis::Vertical;
    let (across, deep) = if flip {
        (height as f64, width as f64)
    } else {
        (width as f64, height as f64)
    };
    let mut nodes = Vec::with_capacity(items.len());
    let mut start = 0;
    let mut preceding = 0;
    for &end in &plan.ends {
        let sum = items[start..end].iter().map(|&i| g.values[i]).sum::<u64>();
        let mut within = 0;
        for &i in &items[start..end] {
            let node = &g.nodes[i];
            let a = across * within as f64 / sum as f64;
            let b = deep * preceding as f64 / total;
            let w = across * g.values[i] as f64 / sum as f64;
            let h = deep * sum as f64 / total;
            let (left, top, w, h) = if flip { (b, a, h, w) } else { (a, b, w, h) };
            let mut mark = json!({"id":node.id,"label":node.label.as_ref().unwrap_or(&node.id),"value":g.values[i],
                "shape":"rect","strokeWidth":0,"left":left,"top":top,"width":w,"height":h,"x":left+w/2.0,"y":top+h/2.0});
            if let Some(p) = &node.parent {
                mark["parent"] = json!(p)
            }
            if let Some(p) = &node.group {
                mark["group"] = json!(p)
            }
            nodes.push(mark);
            within += g.values[i];
        }
        preceding += sum;
        start = end;
    }
    json!({"width":width,"height":height,"nodes":nodes,"edges":[]})
}

pub fn solve_json(bytes: &[u8]) -> Result<Value, String> {
    solve_layout(bytes)
        .map(|(geometry, _, _)| geometry)
        .map_err(String::from)
}

pub(crate) fn solve_layout(bytes: &[u8]) -> Result<LayoutResult<Value>, crate::Refusal> {
    crate::solve_kernel_json::<Input>(bytes)
}

impl LayoutKernel for Input {
    type Geometry = Value;
    type Error = crate::Refusal;

    fn layout(self) -> Result<LayoutResult<Value>, Self::Error> {
        let input = self;
        if input.kind != "treemap-optimal"
            || !(1..=4096).contains(&input.width)
            || !(1..=4096).contains(&input.height)
        {
            return Err(
                "expected treemap-optimal and integer width and height from 1 to 4096".into(),
            );
        }
        if input.nodes.is_empty()
            && input
                .parent_id
                .as_deref()
                .is_some_and(|id| !super::identifier(id))
        {
            return Err("expected a valid treemap parent ID".into());
        }
        let tree = FamilyInput {
            kind: Kind::Treemap,
            nodes: input.nodes,
            edges: input.edges,
            goals: Goals::default(),
            intent: None,
            branch_placement: None,
            orientation: None,
            edge_style: None,
            pad_angle: None,
            group_width: None,
            tiling: None,
        };
        let g = Graph::from_input(&tree)?;
        let root = g.root.unwrap();
        let focus = match input.parent_id {
            None => root,
            Some(id) => g
                .nodes
                .iter()
                .position(|n| n.id == id)
                .ok_or("unknown treemap parentId")?,
        };
        let children = &g.children[focus];
        let items = if children.is_empty() {
            std::slice::from_ref(&focus)
        } else {
            children
        };
        let weights: Vec<_> = items.iter().map(|&i| g.values[i]).collect();
        let total = weights.iter().sum();
        let mut work = Work::default();
        let axes: &[_] = match input.axis {
            Axis::Either => &[Axis::Horizontal, Axis::Vertical],
            Axis::Horizontal => &[Axis::Horizontal],
            Axis::Vertical => &[Axis::Vertical],
        };
        let mut chosen: Option<Plan> = None;
        let mut baseline: Option<Plan> = None;
        for &axis in axes {
            let (across, deep) = if axis == Axis::Horizontal {
                (input.width, input.height)
            } else {
                (input.height, input.width)
            };
            let frame = Frame {
                across,
                deep,
                total,
            };
            let opt = exact(axis, frame, &weights, &mut work);
            let old = greedy(axis, frame, &weights);
            if chosen.as_ref().is_none_or(|best| opt.worst < best.worst) {
                chosen = Some(opt)
            }
            if baseline.as_ref().is_none_or(|best| old.worst < best.worst) {
                baseline = Some(old)
            }
        }
        let chosen = chosen.unwrap();
        let baseline = baseline.unwrap();
        let optimum = chosen.worst.wire();
        let mut output = json!({"kind":"treemap-optimal","version":1,"parentId":g.nodes[focus].id,"axis":chosen.axis,"authoredAxis":baseline.axis,
        "method":if work.uniform_strip_counts>0{"balanced-uniform-strips"}else{"ordered-strip-dp"},
        "order":items.iter().map(|&i|&g.nodes[i].id).collect::<Vec<_>>(),
        "strips":strips(&chosen,&g,items),"authoredStrips":strips(&baseline,&g,items),
        "metrics":{"worstAspect":optimum,"stripCount":chosen.ends.len()},
        "authoredMetrics":{"worstAspect":baseline.worst.wire(),"stripCount":baseline.ends.len()},
        "lowerBound":optimum,"upperBound":optimum,"gap":0,"optimal":true,"work":work});
        if input.include_scene {
            output["scene"] = scene(&chosen, &g, items, input.width, input.height);
            output["authoredScene"] = scene(&baseline, &g, items, input.width, input.height);
        }
        Ok(finish(output, |_| {
            let ends = &chosen.ends;
            let errors = usize::from(ends.first() == Some(&0))
                + usize::from(ends.last() != Some(&items.len()))
                + ends.windows(2).filter(|pair| pair[0] >= pair[1]).count();
            let cost =
                semiotic_chart_core::layout_kernel::Cost::ratio(chosen.worst.0, chosen.worst.1);
            (
                errors,
                Some(cost),
                cost,
                work.strip_evaluations + work.uniform_strip_counts,
            )
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn partition_cost(frame: Frame, weights: &[u64], cuts: usize) -> Ratio {
        let mut start = 0;
        let mut worst = Ratio::ONE;
        for end in 1..=weights.len() {
            if end != weights.len() && cuts & (1 << (end - 1)) == 0 {
                continue;
            }
            let mass = weights[start..end].iter().sum::<u64>();
            for &weight in &weights[start..end] {
                let w = frame.across * weight * frame.total;
                let h = frame.deep * mass * mass;
                worst = worst.max(Ratio(w.max(h), w.min(h)));
            }
            start = end;
        }
        worst
    }

    #[test]
    fn equal_and_unequal_weights_match_every_ordered_cut() {
        let mut state = 9687u32;
        let mut next = |m: u32| {
            state = state.wrapping_mul(1664525).wrapping_add(1013904223);
            (state >> 8) % m
        };
        for case in 0..300 {
            let n = 1 + next(10) as usize;
            let weights: Vec<_> = (0..n)
                .map(|_| {
                    if case % 3 == 0 {
                        1_000_000
                    } else {
                        1 + u64::from(next(1_000_000))
                    }
                })
                .collect();
            let dims = (u64::from(next(4096)) + 1, u64::from(next(4096)) + 1);
            for (across, deep) in [dims, (dims.1, dims.0)] {
                let f = Frame {
                    across,
                    deep,
                    total: weights.iter().sum(),
                };
                let mut work = Work::default();
                let chosen = exact(Axis::Horizontal, f, &weights, &mut work);
                let brute = (0..1 << (n - 1))
                    .map(|cuts| partition_cost(f, &weights, cuts))
                    .min()
                    .unwrap();
                assert_eq!(chosen.worst, brute);
                let mask = chosen
                    .ends
                    .iter()
                    .filter(|&&k| k < n)
                    .fold(0, |bits, k| bits | (1 << (k - 1)));
                assert_eq!(partition_cost(f, &weights, mask), brute);
                assert!(greedy(Axis::Horizontal, f, &weights).worst >= brute);
            }
        }
    }

    #[test]
    fn extreme_weights_and_dimensions_remain_exact() {
        let mut weights = vec![1_000_000; 63];
        weights[62] = 1;
        let f = Frame {
            across: 1,
            deep: 4096,
            total: weights.iter().sum(),
        };
        let mut work = Work::default();
        let result = exact(Axis::Horizontal, f, &weights, &mut work);
        assert_eq!(work.strip_evaluations, 63 * 64 / 2);
        assert!(result.worst >= Ratio::ONE);
        assert_eq!(result.ends.last(), Some(&63));
        assert_eq!(
            Ratio(14, 4).wire(),
            json!({"numerator":"7","denominator":"2"})
        );
    }
}
