//! Joint return-side assignment for a circular Sankey with fixed node rows,
//! visibility and closed column intervals. A circulation transports one unit
//! across an interval precisely when its return is drawn above the nodes.
use crate::flow_scene::FlowGeometry;
use crate::graph::Graph;
use crate::returns::{Mode, ReturnRouting, Routing};
use crate::{Edge, Kind, Node, Priority, Request, Side, MAX_EDGES};
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use semiotic_chart_core::object::{object, objects};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{cmp::Reverse, collections::BinaryHeap};

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    kind: String,
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Node>,
    #[serde(deserialize_with = "objects")]
    edges: Vec<Edge>,
    #[serde(default, deserialize_with = "object")]
    routing: Routing,
    #[serde(default)]
    extra_tracks: usize,
    #[serde(default)]
    include_scene: bool,
    /// What the chart is for. The dispatcher reads it and reports on it; the
    /// solver's result does not depend on it.
    #[serde(default, rename = "intent")]
    _intent: Option<serde::de::IgnoredAny>,
}

#[derive(Clone, Copy)]
struct Link {
    start: usize,
    end: usize, // Exclusive. A fade has start == end.
    pin: Option<Side>,
    top: u64,
    bottom: u64,
}

#[derive(Clone, Serialize)]
struct Prices {
    top: Vec<u64>,
    bottom: Vec<u64>,
}
impl Prices {
    fn zero(columns: usize) -> Self {
        Self {
            top: vec![0; columns],
            bottom: vec![0; columns],
        }
    }
    fn from_potential(p: &[i64]) -> Self {
        let mut out = Self::zero(p.len() - 1);
        for (j, w) in p.windows(2).enumerate() {
            let delta = w[0] - w[1];
            out.top[j] = delta.max(0) as u64;
            out.bottom[j] = (-delta).max(0) as u64;
        }
        out
    }
}

#[derive(Clone, Copy)]
struct Arc {
    to: usize,
    reverse: usize,
    residual: i32,
    cost: i64,
}
struct Network {
    arcs: Vec<Vec<Arc>>,
    balance: Vec<i32>,
}
#[derive(Clone, Copy)]
struct Handle {
    from: usize,
    index: usize,
    upper: i32,
}

impl Network {
    fn new(n: usize) -> Self {
        Self {
            arcs: vec![vec![]; n],
            balance: vec![0; n],
        }
    }
    fn add(&mut self, from: usize, to: usize, lower: i32, upper: i32, cost: i64) -> Handle {
        // Starting at the cheapest bound makes every residual arc nonnegative.
        // A zero-cost timeline arc can start at zero whenever its bounds allow.
        let initial = if cost < 0 {
            upper
        } else if cost > 0 {
            lower
        } else {
            0.clamp(lower, upper)
        };
        self.balance[from] -= initial;
        self.balance[to] += initial;
        let index = self.arcs[from].len();
        let reverse = self.arcs[to].len() + usize::from(from == to);
        self.arcs[from].push(Arc {
            to,
            reverse,
            residual: upper - initial,
            cost,
        });
        self.arcs[to].push(Arc {
            to: from,
            reverse: index,
            residual: initial - lower,
            cost: -cost,
        });
        Handle { from, index, upper }
    }
    fn balance_flow(&mut self, timeline: usize, work: &mut Work) -> Result<Vec<i64>, Prices> {
        let (s, t) = (timeline, timeline + 1);
        let mut remaining = 0;
        for v in 0..timeline {
            let excess = self.balance[v];
            if excess > 0 {
                self.add(s, v, 0, excess, 0);
                remaining += excess;
            } else if excess < 0 {
                self.add(v, t, 0, -excess, 0);
            }
        }
        let n = self.arcs.len();
        let mut potential = vec![0; n];
        while remaining > 0 {
            work.shortest_paths += 1;
            let mut previous = vec![None; n];
            let mut distance = vec![i64::MAX; n];
            distance[s] = 0;
            let mut queue = BinaryHeap::from([Reverse((0, s))]);
            while let Some(Reverse((d, from))) = queue.pop() {
                if d != distance[from] {
                    continue;
                }
                if from == t {
                    break;
                }
                for (index, a) in self.arcs[from].iter().enumerate() {
                    if a.residual == 0 {
                        continue;
                    }
                    let reduced = a.cost + potential[from] - potential[a.to];
                    debug_assert!(reduced >= 0);
                    if d + reduced < distance[a.to] {
                        distance[a.to] = d + reduced;
                        previous[a.to] = Some((from, index));
                        queue.push(Reverse((distance[a.to], a.to)));
                    }
                }
            }
            if distance[t] == i64::MAX {
                // No path to the sink. The cut's indicator produces column
                // prices whose compulsory toll exceeds both sides' capacity.
                let cut: Vec<_> = distance[..timeline]
                    .iter()
                    .map(|d| i64::from(*d == i64::MAX))
                    .collect();
                return Err(Prices::from_potential(&cut));
            }
            for v in 0..n {
                potential[v] += distance[v].min(distance[t]);
            }
            let mut v = t;
            let mut amount = remaining;
            while v != s {
                let (u, i) = previous[v].unwrap();
                amount = amount.min(self.arcs[u][i].residual);
                v = u;
            }
            v = t;
            while v != s {
                let (u, i) = previous[v].unwrap();
                let rev = self.arcs[u][i].reverse;
                self.arcs[u][i].residual -= amount;
                self.arcs[v][rev].residual += amount;
                v = u;
            }
            remaining -= amount;
            work.augmentations += 1;
        }
        potential.truncate(timeline);
        Ok(potential)
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Work {
    flow_solves: usize,
    shortest_paths: usize,
    augmentations: usize,
}
struct Placement {
    sides: Vec<Side>,
    prices: Prices,
}
struct Problem {
    links: Vec<Link>,
    depth: Vec<i32>,
}

impl Problem {
    fn new(links: Vec<Link>, cols: usize) -> Self {
        let mut deltas = vec![0; cols + 1];
        for e in &links {
            deltas[e.start] += 1;
            deltas[e.end] -= 1;
        }
        let mut now = 0;
        let depth = deltas[..cols]
            .iter()
            .map(|d| {
                now += d;
                now
            })
            .collect();
        Self { links, depth }
    }
    fn place(&self, cap: usize, price_access: bool, work: &mut Work) -> Result<Placement, Prices> {
        work.flow_solves += 1;
        let cols = self.depth.len();
        let k = cap as i32;
        let mut net = Network::new(cols + 3);
        for (j, &total) in self.depth.iter().enumerate() {
            if total > 2 * k {
                let mut prices = Prices::zero(cols);
                prices.top[j] = 1;
                prices.bottom[j] = 1;
                return Err(prices);
            }
            // Backward timeline flow equals the number of full top returns
            // crossing this column. Its bounds enforce both side capacities.
            net.add(j + 1, j, total - k, k, 0);
        }
        let handles: Vec<_> = self
            .links
            .iter()
            .map(|e| {
                let lower = i32::from(e.pin == Some(Side::Top));
                let upper = i32::from(e.pin != Some(Side::Bottom));
                let cost = if price_access {
                    e.top as i64 - e.bottom as i64
                } else {
                    0
                };
                net.add(e.start, e.end, lower, upper, cost)
            })
            .collect();
        let potential = net.balance_flow(cols + 1, work)?;
        let sides = handles
            .iter()
            .map(|h| {
                if h.upper - net.arcs[h.from][h.index].residual == 1 {
                    Side::Top
                } else {
                    Side::Bottom
                }
            })
            .collect();
        Ok(Placement {
            sides,
            prices: Prices::from_potential(&potential),
        })
    }
    fn access(&self, sides: &[Side]) -> u64 {
        self.links
            .iter()
            .zip(sides)
            .map(|(e, side)| if *side == Side::Top { e.top } else { e.bottom })
            .sum()
    }
    /// Without pins on full paths, alternating global track colors attains
    /// half the maximum concurrent count rounded up. Integer column buckets
    /// release finished tracks before placing any that begin at that column.
    fn unpinned(&self, extra: usize, work: &mut Work) -> Result<Solved, String> {
        let c = self.depth.len();
        let mut starts = vec![Vec::new(); c];
        let mut released = vec![Vec::new(); c + 1];
        let mut minimum_sides = vec![Side::Top; self.links.len()];
        for (i, e) in self.links.iter().enumerate() {
            if e.start < e.end {
                starts[e.start].push(i)
            } else {
                minimum_sides[i] = e.pin.unwrap_or(Side::Top)
            }
        }
        let mut free = Vec::new();
        let mut tracks = 0usize;
        for j in 0..c {
            free.append(&mut released[j]);
            for &i in &starts[j] {
                let slot = free.pop().unwrap_or_else(|| {
                    tracks += 1;
                    tracks - 1
                });
                minimum_sides[i] = if slot % 2 == 0 {
                    Side::Top
                } else {
                    Side::Bottom
                };
                released[self.links[i].end].push(slot);
            }
        }
        let minimum = tracks.div_ceil(2);
        let cap = (minimum + extra).min(tracks);
        let mut floor_prices = Prices::zero(c);
        if let Some(j) = self
            .depth
            .iter()
            .position(|&d| d > 0 && d as usize == tracks)
        {
            floor_prices.top[j] = 1;
            floor_prices.bottom[j] = 1;
        }
        let nearest: Vec<_> = self
            .links
            .iter()
            .zip(&minimum_sides)
            .map(|(e, &tie)| {
                e.pin.unwrap_or(match e.top.cmp(&e.bottom) {
                    std::cmp::Ordering::Less => Side::Top,
                    std::cmp::Ordering::Greater => Side::Bottom,
                    std::cmp::Ordering::Equal => tie,
                })
            })
            .collect();
        let mut changes = vec![0i32; c + 1];
        for (e, s) in self.links.iter().zip(&nearest) {
            if *s == Side::Top {
                changes[e.start] += 1;
                changes[e.end] -= 1;
            }
        }
        let mut top = 0;
        let fits = self.depth.iter().zip(changes).all(|(&total, change)| {
            top += change;
            top.max(total - top) <= cap as i32
        });
        let chosen = if fits {
            Placement {
                sides: nearest,
                prices: Prices::zero(c),
            }
        } else {
            self.place(cap, true, work)
                .map_err(|_| "inconsistent interval sweep")?
        };
        Ok(Solved {
            method: if fits {
                "balanced-interval-sweep"
            } else {
                "sweep-and-circulation"
            },
            minimum,
            cap,
            floor_prices,
            minimum_sides,
            chosen,
        })
    }
    fn optimize(&self, upper: usize, extra: usize, work: &mut Work) -> Result<Solved, String> {
        if self
            .links
            .iter()
            .all(|e| e.start == e.end || e.pin.is_none())
        {
            return self.unpinned(extra, work);
        }
        let mut lo = (*self.depth.iter().max().unwrap_or(&0) as usize).div_ceil(2);
        let mut hi = upper;
        while lo < hi {
            let mid = (lo + hi) / 2;
            if self.place(mid, false, work).is_ok() {
                hi = mid
            } else {
                lo = mid + 1
            }
        }
        let minimum = lo;
        let floor_prices = if minimum == 0 {
            Prices::zero(self.depth.len())
        } else {
            self.place(minimum - 1, false, work)
                .err()
                .ok_or("inconsistent circulation lower bound")?
        };
        let cap = (minimum + extra).min(*self.depth.iter().max().unwrap_or(&0) as usize);
        let chosen = self
            .place(cap, true, work)
            .map_err(|_| "inconsistent feasible track cap")?;
        let minimum_sides = if cap == minimum {
            chosen.sides.clone()
        } else {
            self.place(minimum, false, work)
                .map_err(|_| "inconsistent minimum track assignment")?
                .sides
        };
        Ok(Solved {
            method: "interval-circulation",
            minimum,
            cap,
            floor_prices,
            minimum_sides,
            chosen,
        })
    }
}
struct Solved {
    method: &'static str,
    minimum: usize,
    cap: usize,
    floor_prices: Prices,
    minimum_sides: Vec<Side>,
    chosen: Placement,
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
        if input.kind != "circular-optimal" || input.extra_tracks > MAX_EDGES {
            return Err("expected circular-optimal and extraTracks from 0 to 256".into());
        }
        let request = Request {
            version: 1,
            kind: Kind::Circular,
            nodes: input.nodes,
            edges: input.edges,
            priority: Priority::Crossings,
            budget: 1,
            overflow_side: None,
            overflow_gap: None,
        };
        if request.nodes.is_empty() {
            input.routing.validate_pending()?;
        }
        let g = Graph::admit_author(&request)?;
        let routing = ReturnRouting::prepare(&request, &g, &input.routing)?;
        let mut ranks = vec![0; request.nodes.len()];
        let order: Vec<Vec<_>> = g
            .blocks
            .iter()
            .map(|col| {
                col.iter()
                    .enumerate()
                    .map(|(row, &i)| {
                        ranks[i] = row;
                        &request.nodes[i].id
                    })
                    .collect()
            })
            .collect();
        let authored = routing.plan(&ranks);
        let authored_peak = authored.tracks.top.len().max(authored.tracks.bottom.len());
        let links = authored
            .returns
            .iter()
            .zip(routing.side_costs(&ranks))
            .map(|(m, (pin, top, bottom))| {
                let (start, end) = if m.mode == Mode::Full {
                    (m.start_column, m.end_column + 1)
                } else {
                    (0, 0)
                };
                Link {
                    start,
                    end,
                    pin,
                    top,
                    bottom,
                }
            })
            .collect();
        let problem = Problem::new(links, g.blocks.len());
        let authored_sides: Vec<_> = authored.returns.iter().map(|e| e.side).collect();
        let mut work = Work::default();
        let s = problem.optimize(authored_peak, input.extra_tracks, &mut work)?;
        let selected = routing.plan_sides(&s.chosen.sides);
        let peak = selected.tracks.top.len().max(selected.tracks.bottom.len());
        let access = problem.access(&s.chosen.sides);
        let mut output = json!({
            "kind":"circular-optimal","version":1,"order":order,
            "method":s.method,"optimal":true,"lowerBound":access,"upperBound":access,"gap":0,
            "minimumPeak":s.minimum,"trackCap":s.cap,"peakTracks":peak,"metrics":{"peakTracks":peak,"access":access},
            "authoredMetrics":{"peakTracks":authored_peak,"access":problem.access(&authored_sides)},
            "evidence":{"minimumSides":s.minimum_sides,"peakPrices":s.floor_prices,"accessPrices":s.chosen.prices},
            "routing":selected,"authoredRouting":authored,"work":work
        });
        if input.include_scene {
            let scene = FlowGeometry::new(&request, &g.blocks);
            let rows = g.blocks.iter().map(Vec::len).max().unwrap();
            output["scene"] =
                scene.scene(&request, &ranks, rows, "circular", Some(&output["routing"]));
            output["authoredScene"] = scene.scene(
                &request,
                &ranks,
                rows,
                "circular",
                Some(&output["authoredRouting"]),
            );
        }
        Ok(finish(output, |_| {
            let pin_errors = problem
                .links
                .iter()
                .zip(&s.chosen.sides)
                .filter(|(link, side)| link.pin.is_some_and(|pin| pin != **side))
                .count();
            let errors = pin_errors + usize::from(peak > s.cap);
            (
                errors,
                Some(access.into()),
                access.into(),
                work.shortest_paths,
            )
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn measures(p: &Problem, mask: usize) -> Option<(usize, u64)> {
        let mut occupancy = vec![[0; 2]; p.depth.len()];
        let mut access = 0;
        for (i, e) in p.links.iter().enumerate() {
            let selected = if mask & (1 << i) == 0 {
                Side::Bottom
            } else {
                Side::Top
            };
            if e.pin.is_some_and(|pin| pin != selected) {
                return None;
            }
            for col in &mut occupancy[e.start..e.end] {
                col[usize::from(selected == Side::Top)] += 1;
            }
            access += if selected == Side::Top {
                e.top
            } else {
                e.bottom
            };
        }
        Some((occupancy.into_iter().flatten().max().unwrap_or(0), access))
    }

    fn dual(p: &Problem, prices: &Prices, access: bool) -> (u64, u64) {
        let min = p
            .links
            .iter()
            .map(|e| {
                let top =
                    prices.top[e.start..e.end].iter().sum::<u64>() + if access { e.top } else { 0 };
                let bottom = prices.bottom[e.start..e.end].iter().sum::<u64>()
                    + if access { e.bottom } else { 0 };
                match e.pin {
                    Some(Side::Top) => top,
                    Some(Side::Bottom) => bottom,
                    None => top.min(bottom),
                }
            })
            .sum();
        (min, prices.top.iter().chain(&prices.bottom).sum())
    }

    #[test]
    fn both_objectives_and_dual_certificates_match_exhaustive_sides() {
        let mut rng = 20261202u32;
        let mut next = |m: u32| {
            rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
            (rng >> 8) % m
        };
        for _ in 0..384 {
            let cols = next(7) as usize + 1;
            let m = next(10);
            let links = (0..m)
                .map(|_| {
                    let a = next(cols as u32) as usize;
                    let b = next(cols as u32) as usize;
                    let (start, end) = if next(4) == 0 {
                        (0, 0)
                    } else {
                        (a.min(b), a.max(b) + 1)
                    };
                    Link {
                        start,
                        end,
                        pin: match next(4) {
                            0 => Some(Side::Top),
                            1 => Some(Side::Bottom),
                            _ => None,
                        },
                        top: next(254_000_001).into(),
                        bottom: next(254_000_001).into(),
                    }
                })
                .collect();
            let p = Problem::new(links, cols);
            let cases: Vec<_> = (0..1usize << m)
                .filter_map(|mask| measures(&p, mask))
                .collect();
            let min = cases.iter().map(|&(k, _)| k).min().unwrap();
            let high = cases.iter().map(|&(k, _)| k).max().unwrap();
            for allowance in [0, 1, MAX_EDGES] {
                let s = p.optimize(high, allowance, &mut Work::default()).unwrap();
                assert_eq!(s.minimum, min);
                let best = cases
                    .iter()
                    .filter(|&&(k, _)| k <= s.cap)
                    .map(|&(_, a)| a)
                    .min()
                    .unwrap();
                let mask = |sides: &[Side]| {
                    sides
                        .iter()
                        .enumerate()
                        .map(|(i, b)| usize::from(*b == Side::Top) << i)
                        .sum()
                };
                assert_eq!(measures(&p, mask(&s.minimum_sides)).unwrap().0, min);
                let (k, actual) = measures(&p, mask(&s.chosen.sides)).unwrap();
                assert!(k <= s.cap);
                assert_eq!(actual, best);
                let (floor, mass) = dual(&p, &s.chosen.prices, true);
                assert_eq!(floor, best + s.cap as u64 * mass);
                let (floor, mass) = dual(&p, &s.floor_prices, false);
                assert!(min == 0 || floor > (min - 1) as u64 * mass);
            }
        }
    }

    #[test]
    fn fixed_sides_and_fades_take_no_unneeded_tracks() {
        let q = serde_json::json!({"kind":"circular-optimal","nodes":[{"id":"a","layer":0}],
            "edges":[{"id":"cycle","source":"a","target":"a","value":2}],
            "routing":{"minValue":3,"sides":{"cycle":"bottom"}},"includeScene":true});
        let result = solve_json(&serde_json::to_vec(&q).unwrap()).unwrap();
        assert_eq!(result["minimumPeak"], 0);
        assert_eq!(result["metrics"]["access"], 4);
        assert_eq!(result["scene"]["edges"].as_array().unwrap().len(), 2);
        assert_eq!(result["routing"]["returns"][0]["side"], "bottom");
        assert!(solve_json(
            br#"{"kind":"circular-optimal","nodes":[],"edges":[],"extraTracks":257}"#
        )
        .is_err());
    }
}
