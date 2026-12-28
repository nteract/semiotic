//! Exact uniform expansion of serialized force and orbit disk centers.
use super::{geometry::Scene, orders, Geometry, Graph, Input, Kind, Node, WireEdge};
use crate::goals::Goals;
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use semiotic_chart_core::object::objects;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cmp::Ordering;
use std::collections::BTreeSet;

const STROKE_HALF_MILLI: i64 = 625;
const TICKS: u64 = 1000;

#[derive(Default, Copy, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Layout {
    Authored,
    #[default]
    Candidates,
}
fn padding() -> u32 {
    12
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Wire {
    kind: String,
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Node>,
    #[serde(default, deserialize_with = "objects")]
    edges: Vec<WireEdge>,
    #[serde(default = "padding")]
    padding: u32,
    #[serde(default)]
    layout: Layout,
    #[serde(default)]
    include_scene: bool,
    /// What the chart is for. The dispatcher reads it and reports on it; the
    /// solver's result does not depend on it.
    #[serde(default, rename = "intent")]
    _intent: Option<serde::de::IgnoredAny>,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
struct Ratio {
    numerator: u64,
    denominator: u64,
}
impl Ratio {
    const ONE: Self = Self {
        numerator: 1,
        denominator: 1,
    };
    fn new(n: u64, d: u64) -> Self {
        let (mut a, mut b) = (n, d);
        while b > 0 {
            (a, b) = (b, a % b);
        }
        Self {
            numerator: n / a,
            denominator: d / a,
        }
    }
    fn cmp(self, other: Self) -> Ordering {
        (u128::from(self.numerator) * u128::from(other.denominator))
            .cmp(&(u128::from(other.numerator) * u128::from(self.denominator)))
    }
    fn ticks(self) -> u64 {
        let a = u128::from(self.numerator) * u128::from(TICKS).pow(2);
        let d = u128::from(self.denominator);
        let floor = (a / d).isqrt();
        (floor + u128::from(floor * floor * d < a)) as u64
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Disk {
    id: String,
    x_milli: i64,
    y_milli: i64,
    outer_radius_milli: i64,
}
fn milli(v: &Value) -> i64 {
    (v.as_f64().expect("numeric circle geometry") * 1000.).round() as i64
}
fn disks(scene: &Scene) -> Vec<Disk> {
    scene
        .nodes
        .iter()
        .map(|v| Disk {
            id: v["id"].as_str().unwrap().to_owned(),
            x_milli: milli(&v["x"]),
            y_milli: milli(&v["y"]),
            outer_radius_milli: milli(&v["r"]) + STROKE_HALF_MILLI,
        })
        .collect()
}

struct Fit {
    squared: Option<Ratio>,
    witness: Value,
    pairs: usize,
    borders: usize,
}
impl Fit {
    fn constraint(
        &mut self,
        required: i64,
        available_squared: i64,
        witness: impl FnOnce() -> Value,
    ) {
        if self.squared.is_none() {
            return;
        }
        if available_squared == 0 {
            self.squared = None;
            self.witness = witness();
            return;
        }
        let r = Ratio::new(required.pow(2) as u64, available_squared as u64);
        if r.cmp(self.squared.unwrap()).is_gt() {
            self.squared = Some(r);
            self.witness = witness();
        }
    }
    fn edge(&mut self, a: &Disk, b: &Disk, pad: i64) -> i64 {
        let d = (a.x_milli - b.x_milli).pow(2) + (a.y_milli - b.y_milli).pow(2);
        self.pairs += 1;
        self.constraint(
            a.outer_radius_milli + b.outer_radius_milli + pad,
            d,
            || json!({"kind":if d==0 {"coincident"}else{"pair"},"nodes":[a.id,b.id]}),
        );
        d
    }
}

fn fit(ds: &[Disk], pad: i64, width: i64, height: i64) -> Fit {
    let mut f = Fit {
        squared: Some(Ratio::ONE),
        witness: json!({"kind":"base"}),
        pairs: 0,
        borders: 0,
    };
    for d in ds {
        let (dist, side) = [
            (d.x_milli, "left"),
            (width - d.x_milli, "right"),
            (d.y_milli, "top"),
            (height - d.y_milli, "bottom"),
        ]
        .into_iter()
        .min()
        .unwrap();
        f.borders += 1;
        f.constraint(
            d.outer_radius_milli + pad,
            dist.max(0).pow(2),
            || json!({"kind":"border","node":d.id,"side":side}),
        );
    }
    if ds
        .iter()
        .any(|d| d.outer_radius_milli != ds[0].outer_radius_milli)
    {
        for (i, d) in ds.iter().enumerate() {
            for e in &ds[..i] {
                f.edge(d, e, pad);
            }
        }
        return f;
    }
    // All current force/orbit disks have the same painted radius, so only
    // a closest pair can be binding. Sweep x and query a y-ordered strip.
    let mut nodes = (0..ds.len()).collect::<Vec<_>>();
    nodes.sort_unstable_by_key(|&i| (ds[i].x_milli, ds[i].y_milli, i));
    let mut live = BTreeSet::<(i64, usize)>::new();
    let mut left = 0;
    let mut best = i64::MAX;
    for (at, &i) in nodes.iter().enumerate() {
        let d = &ds[i];
        while left < at && (d.x_milli - ds[nodes[left]].x_milli).pow(2) > best {
            live.remove(&(ds[nodes[left]].y_milli, nodes[left]));
            left += 1;
        }
        let gap = best.isqrt();
        for &(_, j) in live.range((d.y_milli - gap, 0)..=(d.y_milli + gap, usize::MAX)) {
            best = best.min(f.edge(d, &ds[j], pad));
            if best == 0 {
                return f;
            }
        }
        live.insert((d.y_milli, i));
    }
    f
}

fn expanded(scene: &Scene, ticks: u64) -> Value {
    let mut out = json!(scene);
    // Input coordinates have three decimal places. Integer scale ticks yield
    // six-place coordinates, with no second quantization of node centers.
    let coordinate = |v: &Value| json!((milli(v) * ticks as i64) as f64 / 1_000_000.);
    out["width"] = coordinate(&out["width"]);
    out["height"] = coordinate(&out["height"]);
    for d in out["nodes"].as_array_mut().unwrap() {
        d["x"] = coordinate(&d["x"]);
        d["y"] = coordinate(&d["y"]);
    }
    for guide in out["guides"].as_array_mut().unwrap() {
        for key in ["x", "y", "r"] {
            if guide.get(key).is_some() {
                guide[key] = coordinate(&guide[key]);
            }
        }
    }
    if ticks != TICKS {
        let transform = format!("scale({}.{:03})", ticks / TICKS, ticks % TICKS);
        for e in out["edges"].as_array_mut().unwrap() {
            e["transform"] = json!(&transform);
            if let Some(points) = e.get_mut("motionPath").and_then(Value::as_array_mut) {
                let scale = ticks as f64 / TICKS as f64;
                for point in points {
                    for axis in point.as_array_mut().expect("generated path vertex") {
                        *axis = json!(axis.as_f64().expect("generated coordinate") * scale);
                    }
                }
            }
        }
    }
    out
}

pub fn solve_json(bytes: &[u8]) -> Result<Value, String> {
    solve_layout(bytes)
        .map(|(geometry, _, _)| geometry)
        .map_err(String::from)
}

pub(crate) fn solve_layout(bytes: &[u8]) -> Result<LayoutResult<Value>, crate::Refusal> {
    crate::solve_kernel_json::<Wire>(bytes)
}

impl LayoutKernel for Wire {
    type Geometry = Value;
    type Error = crate::Refusal;

    fn layout(self) -> Result<LayoutResult<Value>, Self::Error> {
        let w = self;
        let kind = match w.kind.as_str() {
            "force-optimal" => Kind::Force,
            "orbit-optimal" => Kind::Orbit,
            _ => return Err("unknown disk layout".into()),
        };
        if w.padding > 128 {
            return Err("padding must be in 0..128 logical pixels".into());
        }
        let input = Input {
            kind,
            nodes: w.nodes,
            edges: w.edges,
            goals: Goals::default(),
            intent: None,
            branch_placement: None,
            orientation: None,
            edge_style: None,
            pad_angle: None,
            group_width: None,
            tiling: None,
        };
        let g = Graph::from_input(&input)?;
        let seeds = if w.layout == Layout::Authored {
            vec![("Authored order", (0..g.nodes.len()).collect())]
        } else {
            orders(&g)
        };
        let mut seen = BTreeSet::new();
        let mut candidates = vec![];
        let mut best = None;
        let mut selected = 0;
        let mut selected_scene = None;
        let mut original = None;
        let (mut pair_checks, mut border_checks) = (0, 0);
        for (name, order) in seeds {
            let geom = Geometry::build(&g, kind, order);
            if !seen.insert(geom.order.clone()) {
                continue;
            }
            let scene = geom.scene(&g);
            let ds = disks(&scene);
            let f = fit(
                &ds,
                1000 * i64::from(w.padding),
                i64::from(scene.width) * 1000,
                i64::from(scene.height) * 1000,
            );
            pair_checks += f.pairs;
            border_checks += f.borders;
            if candidates.is_empty() && w.include_scene {
                original = Some(json!(&scene));
            }
            if let Some(r) = f.squared {
                if best.is_none_or(|prev| r.cmp(prev).is_lt()) {
                    best = Some(r);
                    selected = candidates.len();
                    if w.include_scene {
                        selected_scene = Some(expanded(&scene, r.ticks()));
                    }
                }
            }
            candidates.push(json!({"name":name,"order":geom.order.iter().map(|&v|&g.nodes[v].id).collect::<Vec<_>>(),
            "nodes":ds,"scaleSquared":f.squared,"scaleTicks":f.squared.map(Ratio::ticks),"witness":f.witness}));
        }
        let winner = &candidates[selected];
        let authored = &candidates[0];
        let ticks = best.map(Ratio::ticks);
        let feasible = best.is_some();
        let mut out = json!({"kind":w.kind,"version":1,"layout":w.layout,"padding":w.padding,"method":"uniform-disk-clearance",
        "scope":"fixed-centers-per-candidate","order":winner["order"],"feasible":feasible,"optimal":feasible,
        "scaleSquared":best,"upperBound":ticks,"lowerBound":ticks,"gap":best.map(|_|0),
        "metrics":{"scaleTicks":ticks},"authoredMetrics":{"scaleTicks":authored["scaleTicks"]},"witness":winner["witness"],
        "baseWidth":600,"baseHeight":400,"selected":selected,"candidates":candidates,
        "work":{"candidateLayouts":candidates.len(),"pairChecks":pair_checks,"borderChecks":border_checks}});
        if let Some(base) = original {
            out["scene"] = selected_scene.unwrap_or_else(|| base.clone());
            out["authoredScene"] = base;
        }
        Ok(finish(out, |_| {
            let cost = best.map(|r| {
                semiotic_chart_core::layout_kernel::Cost::ratio(r.numerator, r.denominator)
            });
            // Every feasible uniform expansion has squared scale at least one.
            (
                usize::from(!feasible),
                cost,
                cost.unwrap_or_else(|| 1.into()),
                pair_checks + border_checks,
            )
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn disk(i: usize, x: i64, y: i64, r: i64) -> Disk {
        Disk {
            id: i.to_string(),
            x_milli: x,
            y_milli: y,
            outer_radius_milli: r,
        }
    }
    #[test]
    fn closest_pair_strip_matches_all_pair_inequalities_including_ties() {
        let mut seed = 952u64;
        for n in 1..=64 {
            let mut draw = || {
                seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
                ((seed >> 32) % 100 + 10) as i64 * 1000
            };
            let ds = (0..n)
                .map(|i| disk(i, draw(), draw(), 7625))
                .collect::<Vec<_>>();
            let pad = 14000;
            let actual = fit(&ds, pad, 600000, 400000);
            let mut expected = Some(Ratio::ONE);
            let mut apply = |a: i64, b: i64| {
                expected = expected.and_then(|old| {
                    if b == 0 {
                        None
                    } else {
                        let v = Ratio::new(a.pow(2) as u64, b as u64);
                        Some(if old.cmp(v).is_lt() { v } else { old })
                    }
                });
            };
            for (i, d) in ds.iter().enumerate() {
                let border = d
                    .x_milli
                    .min(600000 - d.x_milli)
                    .min(d.y_milli)
                    .min(400000 - d.y_milli);
                apply(d.outer_radius_milli + pad, border.pow(2));
                for e in &ds[..i] {
                    apply(
                        d.outer_radius_milli + e.outer_radius_milli + pad,
                        (d.x_milli - e.x_milli).pow(2) + (d.y_milli - e.y_milli).pow(2),
                    );
                }
            }
            assert!(actual.squared == expected);
            if let Some(x) = actual.squared {
                let k = u128::from(x.ticks());
                let req = u128::from(x.numerator) * 1000000;
                let d = u128::from(x.denominator);
                assert!((k - 1).pow(2) * d < req && req <= k.pow(2) * d);
            }
        }
    }

    #[test]
    fn border_and_coincidence_have_geometric_witnesses() {
        let a = fit(&[disk(0, 0, 10, 7625)], 10000, 600000, 400000);
        assert!(a.squared.is_none());
        assert_eq!(a.witness["kind"], "border");
        let b = fit(
            &[disk(0, 100000, 100000, 7625), disk(1, 100000, 100000, 7625)],
            0,
            600000,
            400000,
        );
        assert!(b.squared.is_none());
        assert_eq!(b.witness["kind"], "coincident");
    }
}
