//! Stateless opt-in treemap search. Plans depend only on the validated tree,
//! viewport and policy. The family ranker sees every distinct valid plan.
mod grid;
mod strips;
mod windmill;

use super::{
    geometry::positions, measure, orders, Candidate, Geometry, Goal, Graph, Input, Kind, Metrics,
};
use grid::{rounded, Rect, OVERFLOW, SCALE};
use semiotic_chart_core::object::object;
use serde::{de::IntoDeserializer, Deserialize, Deserializer, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeSet;

type Result<T> = std::result::Result<T, &'static str>;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Viewport {
    width: u32,
    height: u32,
}
impl Default for Viewport {
    fn default() -> Self {
        Self {
            width: 600,
            height: 400,
        }
    }
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Adaptive,
}
#[derive(Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Order {
    #[default]
    Free,
    Strips,
}
#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Continuity {
    #[default]
    Off,
}
// A JSON unit variant may also deserialize from {"variant": null}. The
// author wire accepts string choices only, including on an empty feed.
fn choice<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> std::result::Result<T, D::Error> {
    T::deserialize(String::deserialize(d)?.into_deserializer())
}
fn budget() -> usize {
    16
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Config {
    #[serde(deserialize_with = "choice")]
    mode: Mode,
    #[serde(default, deserialize_with = "choice")]
    order: Order,
    #[serde(default = "budget")]
    search_budget: usize,
    #[serde(default, deserialize_with = "choice")]
    continuity: Continuity,
    #[serde(default, deserialize_with = "object")]
    viewport: Viewport,
}

impl Config {
    // Pending feeds may only defer data validation.
    pub(super) fn validate(&self, input: &Input) -> std::result::Result<(), String> {
        if input.kind != Kind::Treemap {
            return Err("tiling applies only to treemap".into());
        }
        if self.search_budget > 32 {
            return Err("searchBudget must be in 0..32".into());
        }
        if !(1..=4096).contains(&self.viewport.width) || !(1..=4096).contains(&self.viewport.height)
        {
            return Err("tiling viewport must use integer dimensions in 1..4096".into());
        }
        input
            .goals
            .weights_for(measure::rules(Kind::Treemap).keys().copied(), &[])?;
        Ok(())
    }
}

fn mass(g: &Graph, ids: &[usize]) -> u128 {
    ids.iter().map(|&i| u128::from(g.values[i])).sum()
}

fn binary(g: &Graph, ids: &[usize], area: Rect, plot: Viewport, out: &mut [Rect]) -> Result<()> {
    area.valid()?;
    if ids.len() == 1 {
        out[ids[0]] = area;
        return Ok(());
    }
    let total = mass(g, ids);
    let mut prefix = 0;
    let (at, left) = ids[..ids.len() - 1]
        .iter()
        .enumerate()
        .map(|(i, &id)| {
            prefix += u128::from(g.values[id]);
            (i + 1, prefix)
        })
        .min_by_key(|&(_, w)| (2 * w).abs_diff(total))
        .ok_or("empty binary run")?;
    let (w, h) = area.physical(plot);
    let (a, b) = if w >= h {
        let x = area.x(left, total)?;
        (Rect { x1: x, ..area }, Rect { x0: x, ..area })
    } else {
        let y = area.flip().x(left, total)?;
        (Rect { y1: y, ..area }, Rect { y0: y, ..area })
    };
    binary(g, &ids[..at], a, plot, out)?;
    binary(g, &ids[at..], b, plot, out)
}

enum Plan {
    Binary(&'static str, Vec<usize>),
    Strips(bool),
    Windmill {
        parent: usize,
        center: usize,
        shift: usize,
    },
}
impl Plan {
    fn label(&self) -> (String, &'static str) {
        match self {
            Self::Binary(name, _) => (format!("Binary: {name}"), "binary"),
            Self::Strips(vertical) => (
                if *vertical {
                    "Vertical strips"
                } else {
                    "Horizontal strips"
                }
                .into(),
                "strips",
            ),
            Self::Windmill {
                parent,
                center,
                shift,
            } => (format!("Windmill {parent}/{center}/{shift}"), "windmill"),
        }
    }

    fn draw(&self, g: &Graph, plot: Viewport) -> Result<(Vec<Rect>, Vec<usize>)> {
        let mut children = g.children.clone();
        if let Self::Binary(_, order) = self {
            let ranks = positions(order);
            for ids in &mut children {
                ids.sort_by_key(|&i| ranks[i]);
            }
        }
        let root = g.root.ok_or("missing root")?;
        let mut boxes = vec![Rect::default(); g.nodes.len()];
        boxes[root] = Rect::ROOT;
        let mut traversal = Vec::with_capacity(g.nodes.len());
        let mut stack = vec![root];
        while let Some(i) = stack.pop() {
            traversal.push(i);
            let ids = &mut children[i];
            if ids.is_empty() {
                continue;
            }
            let area = boxes[i];
            match self {
                Self::Strips(vertical) => strips::tile(g, ids, area, plot, *vertical, &mut boxes)?,
                Self::Windmill {
                    parent,
                    center,
                    shift,
                } if *parent == i => {
                    windmill::tile(g, ids, area, plot, *center, *shift, &mut boxes)?
                }
                _ => binary(g, ids, area, plot, &mut boxes)?,
            }
            stack.extend(ids.iter().rev().copied());
        }
        grid::check(g, &boxes, &traversal)?;
        Ok((boxes, traversal))
    }
}

fn plans(g: &Graph, cfg: &Config) -> Vec<Plan> {
    let mut plans = Vec::new();
    if cfg.order == Order::Free {
        plans.extend(
            orders(g)
                .into_iter()
                .map(|(name, order)| Plan::Binary(name, order)),
        );
    }
    plans.extend([Plan::Strips(false), Plan::Strips(true)]);
    if cfg.order == Order::Strips || cfg.search_budget == 0 {
        return plans;
    }
    let mut bfs = vec![g.root.expect("validated hierarchy")];
    let mut parents = vec![];
    for i in 0..g.nodes.len() {
        let parent = bfs[i];
        let ids = &g.children[parent];
        bfs.extend(ids);
        if ids.len() >= 5 {
            let mut centers = ids.clone();
            centers.sort_by_key(|&id| g.values[id]);
            parents.push((parent, centers));
        }
    }
    let mut remaining = cfg.search_budget;
    for level in 0..parents.iter().map(|(_, ids)| ids.len()).max().unwrap_or(0) {
        for (parent, ids) in &parents {
            if let Some(&center) = ids.get(level) {
                for shift in 0..4 {
                    plans.push(Plan::Windmill {
                        parent: *parent,
                        center,
                        shift,
                    });
                    remaining -= 1;
                    if remaining == 0 {
                        return plans;
                    }
                }
            }
        }
    }
    plans
}

fn metrics(g: &Graph, boxes: &[Rect], order: &[usize], plot: Viewport) -> Result<Metrics> {
    let ranks = positions(order);
    let (mut excess, mut deficit, mut distance, mut inversions) = (0u128, 0u128, 0u128, 0u64);
    let centers = boxes
        .iter()
        .map(|r| r.center(plot))
        .collect::<Result<Vec<_>>>()?;
    for (i, &r) in boxes.iter().enumerate() {
        if g.children[i].is_empty() {
            let (w, h) = r.physical(plot);
            let short = w.min(h);
            excess += rounded(w.abs_diff(h) * 1_000_000, short)?;
            deficit += rounded((18 * SCALE).saturating_sub(short) * 1_000_000, SCALE)?;
        } else {
            inversions += measure::inversions(&g.children[i], &ranks);
        }
        if let Some(group) = &g.nodes[i].group {
            for j in 0..i {
                if g.nodes[j].group.as_ref() == Some(group) {
                    let dx = centers[i].0.abs_diff(centers[j].0);
                    let dy = centers[i].1.abs_diff(centers[j].1);
                    let square = dx * dx + dy * dy;
                    let floor = square.isqrt();
                    distance += floor + u128::from(square - floor * floor > floor);
                }
            }
        }
    }
    let units = |n, d| u64::try_from(rounded(n, d)?).map_err(|_| OVERFLOW);
    Ok(Metrics::from([
        (Goal::BalanceShapes, units(excess, 10_000)?),
        (Goal::LeaveRoom, units(deficit, 1_000_000)?),
        (Goal::KeepGroupsTogether, units(distance, 1024)?),
        (Goal::KeepOrder, inversions),
    ]))
}

pub(super) fn generate<'a>(g: &Graph<'a>, cfg: &Config) -> Result<(Vec<Candidate<'a>>, Value)> {
    let plot = cfg.viewport;
    let mut candidates = vec![];
    let mut seen = BTreeSet::new();
    let mut rejected = vec![];
    let mut kinds = vec![];
    let mut spent = 0;
    for plan in plans(g, cfg) {
        let (name, kind) = plan.label();
        if matches!(plan, Plan::Windmill { .. }) {
            spent += 1;
        }
        let proposal = plan.draw(g, plot).and_then(|(boxes, order)| {
            let key = (boxes, order);
            if seen.contains(&key) {
                return Err("duplicate");
            }
            let costs = metrics(g, &key.0, &key.1, plot)?;
            let marks = key.0.iter().copied().map(Rect::mark).collect();
            let geometry = Geometry::rectangles(marks, key.1.clone());
            seen.insert(key);
            Ok((geometry, costs))
        });
        match proposal {
            Err(reason) => rejected.push(json!({"plan":name,"reason":reason})),
            Ok((geometry, metrics)) => {
                kinds.push(kind);
                candidates.push(Candidate {
                    name,
                    order: geometry
                        .order
                        .iter()
                        .map(|&i| g.nodes[i].id.as_str())
                        .collect(),
                    metrics,
                    scene: geometry.scene(g),
                });
            }
        }
    }
    if kinds.first().is_none_or(|kind| *kind == "windmill") {
        return Err("no valid base treemap plan");
    }
    let report = json!({
        "version":1,"claim":"best-compared","policy":cfg,"plot":plot,
        "innerExtent":{"width":f64::from(plot.width)*94./100.,"height":f64::from(plot.height)*91./100.},
        "sourceOrder":g.nodes.iter().map(|n| &n.id).collect::<Vec<_>>(),
        "attempted":candidates.len()+rejected.len(),"accepted":candidates.len(),
        "rejections":rejected,"budgetUsed":spent,"fallback":spent>0 && !kinds.contains(&"windmill"),
        "continuity":{"mode":"off","filtered":0},"planTypes":kinds,
        "units":{"keepOrder":"sibling inversions","keepGroupsTogether":"CSS px","leaveRoom":"CSS px","balanceShapes":"hundredths"},
        "referencePlan":candidates[0].name,"referenceCosts":candidates[0].metrics,
    });
    Ok((candidates, report))
}
