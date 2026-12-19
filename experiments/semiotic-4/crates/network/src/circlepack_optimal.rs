//! Minimum-height ordered shelves for disks with exact area weights.
//! A value v gives radius sqrt(v) inside the least integer diameter >= 2 sqrt(v).
use crate::present;
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use semiotic_chart_core::object::objects;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Leaf {
    id: String,
    value: u32,
    #[serde(default, deserialize_with = "present")]
    label: Option<String>,
    #[serde(default, deserialize_with = "present")]
    group: Option<String>,
}
fn width() -> u32 {
    128
}
fn clearance() -> u32 {
    4
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    kind: String,
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Leaf>,
    #[serde(default)]
    edges: Vec<serde::de::IgnoredAny>,
    #[serde(default = "width")]
    width: u32,
    #[serde(default = "clearance")]
    clearance: u32,
    #[serde(default)]
    include_scene: bool,
    /// What the chart is for. The dispatcher reads it and reports on it; the
    /// solver's result does not depend on it.
    #[serde(default, rename = "intent")]
    _intent: Option<serde::de::IgnoredAny>,
}
fn diameter(value: u32) -> u32 {
    let area = 4 * value;
    let d = area.isqrt();
    d + u32::from(d * d < area)
}
// Each entry is the exclusive upper index of a shelf.
fn next_fit(ds: &[u32], width: u32, gap: u32) -> Vec<usize> {
    let mut ends = vec![];
    let mut used = 0;
    for (i, &d) in ds.iter().enumerate() {
        if used > 0 && used + gap + d > width {
            ends.push(i);
            used = 0;
        }
        used = if used == 0 { d } else { used + gap + d };
    }
    ends.push(ds.len());
    ends
}
fn height(ds: &[u32], ends: &[usize], gap: u32) -> u32 {
    let mut start = 0;
    let mut h = 0;
    for &end in ends {
        h += ds[start..end].iter().max().unwrap();
        if start > 0 {
            h += gap;
        }
        start = end;
    }
    h
}
struct Shelves {
    ends: Vec<usize>,
    height: u32,
    transitions: usize,
    method: &'static str,
}
fn solve(ds: &[u32], width: u32, gap: u32, greedy: &[usize]) -> Shelves {
    // A one-shelf packing already attains the height of the tallest disk.
    // For equal diameters next-fit fills every shelf except possibly the last.
    if greedy.len() == 1 || ds.iter().all(|&d| d == ds[0]) {
        return Shelves {
            ends: greedy.to_vec(),
            height: height(ds, greedy, gap),
            transitions: 0,
            method: if greedy.len() == 1 {
                "single-shelf"
            } else {
                "equal-diameters"
            },
        };
    }
    let n = ds.len();
    let mut heights = vec![0; n + 1];
    let mut next = vec![n; n];
    let mut transitions = 0;
    for i in (0..n).rev() {
        let mut used = 0;
        let mut tallest = 0;
        let mut best = u32::MAX;
        for j in i..n {
            used += ds[j] + if j == i { 0 } else { gap };
            if used > width {
                break;
            }
            tallest = tallest.max(ds[j]);
            transitions += 1;
            let h = tallest + heights[j + 1] + if i == 0 { 0 } else { gap };
            if h <= best {
                best = h;
                next[i] = j + 1;
            }
        }
        heights[i] = best;
    }
    let mut ends = vec![];
    let mut i = 0;
    while i < n {
        i = next[i];
        ends.push(i);
    }
    Shelves {
        ends,
        height: heights[0],
        transitions,
        method: "shelf-dp",
    }
}
fn scene(nodes: &[Leaf], ds: &[u32], ends: &[usize], width: u32, gap: u32, h: u32) -> Value {
    let margin = 12.;
    let mut top = margin;
    let mut start = 0;
    let mut marks = vec![];
    for &end in ends {
        let row = *ds[start..end].iter().max().unwrap() as f64;
        let mut left = margin;
        for i in start..end {
            let n = &nodes[i];
            marks.push(json!({"shape":"circle","strokeWidth":0,"id":n.id,"label":n.label.as_ref().unwrap_or(&n.id),"group":n.group,"value":n.value,
                "x":left+f64::from(ds[i])/2.,"y":top+row/2.,"r":f64::from(n.value).sqrt()}));
            left += f64::from(ds[i] + gap);
        }
        top += row + f64::from(gap);
        start = end;
    }
    json!({"width":width+24,"height":h+24,"nodes":marks,"edges":[]})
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
        let q = self;
        const LIMITS: &str = "expected 1..128 flat circlepack leaves, zero edges, width 1..4096 and clearance 0..128";
        if q.kind != "circlepack-optimal"
            || q.nodes.len() > 128
            || !q.edges.is_empty()
            || !(1..=4096).contains(&q.width)
            || q.clearance > 128
        {
            return Err(LIMITS.into());
        }
        if q.nodes.is_empty() {
            return Err(crate::Refusal::Empty(LIMITS));
        }
        let valid =
            |s: &str| !s.trim().is_empty() && s.len() <= 128 && !s.chars().any(char::is_control);
        let mut ids = HashSet::new();
        let mut ds = vec![];
        for node in &q.nodes {
            if !valid(&node.id)
                || !ids.insert(&node.id)
                || [node.label.as_deref(), node.group.as_deref()]
                    .into_iter()
                    .flatten()
                    .any(|s| !valid(s))
                || !(1..=1_000_000).contains(&node.value)
            {
                return Err(
                    "expected unique leaf ids, valid labels/groups and values 1..1000000".into(),
                );
            }
            let d = diameter(node.value);
            if d > q.width {
                return Err(format!("leaf {} requires at least {d} width", node.id).into());
            }
            ds.push(d);
        }
        let baseline = next_fit(&ds, q.width, q.clearance);
        let old = height(&ds, &baseline, q.clearance);
        let winner = solve(&ds, q.width, q.clearance, &baseline);
        let groups = |ends: &[usize]| {
            let mut start = 0;
            ends.iter()
                .map(|&end| {
                    let row: Vec<_> = q.nodes[start..end].iter().map(|n| &n.id).collect();
                    start = end;
                    row
                })
                .collect::<Vec<_>>()
        };
        let order = q.nodes.iter().map(|n| &n.id).collect::<Vec<_>>();
        let mut out = json!({"kind":q.kind,"version":1,"order":order,"authoredOrder":order,"width":q.width,"clearance":q.clearance,
        "diameters":ds,"method":winner.method,"shelves":groups(&winner.ends),"authoredShelves":groups(&baseline),
        "metrics":{"height":winner.height,"shelves":winner.ends.len()},"authoredMetrics":{"height":old,"shelves":baseline.len()},
        "upperBound":winner.height,"lowerBound":winner.height,"optimal":true,"gap":0,
        "work":{"suffixStates":if winner.transitions==0{0}else{ds.len()+1},"feasibleShelves":winner.transitions}});
        if q.include_scene {
            out["scene"] = scene(
                &q.nodes,
                &ds,
                &winner.ends,
                q.width,
                q.clearance,
                winner.height,
            );
            out["authoredScene"] = scene(&q.nodes, &ds, &baseline, q.width, q.clearance, old);
        }
        Ok(finish(out, |_| {
            let mut start = 0;
            let mut errors = 0;
            for &end in &winner.ends {
                if let Some(row) = ds.get(start..end).filter(|row| !row.is_empty()) {
                    let width = row.iter().sum::<u32>() + (row.len() as u32 - 1) * q.clearance;
                    errors += usize::from(width > q.width);
                } else {
                    errors += 1;
                }
                start = end;
            }
            errors += usize::from(start != ds.len());
            let cost = u64::from(winner.height).into();
            (errors, Some(cost), cost, winner.transitions)
        }))
    }
}
