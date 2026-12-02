//! Geometry for the interactive flow profiles. All temporal predicates use the
//! same straight, constant-width ribbons and activity rectangles as the SVG.
use crate::transfer_totals::TransferTotals;
use crate::{Kind, Request};
use semiotic_chart_core::frames::flow_ports::{self, Endpoint, Route};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};

const LEFT: f64 = 76.0;
const TOP: f64 = 38.0;
const ROW: f64 = 56.0;
const HALF_BAND: i128 = 7;
const MAX_HALF_RIBBON: i128 = 7;

#[derive(Clone, Copy)]
struct Transfer {
    source: usize,
    target: usize,
    start: i128,
    end: i128,
    value: i128,
}

pub(crate) struct FlowGeometry {
    links: Vec<Transfer>,
    bands: Vec<(i128, i128)>,
    domain: (i128, i128),
    largest: i128,
    columns: Vec<usize>,
    totals: Vec<TransferTotals>,
}

impl FlowGeometry {
    pub fn new(r: &Request, blocks: &[Vec<usize>]) -> Self {
        let ids: HashMap<_, _> = r
            .nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (n.id.as_str(), i))
            .collect();
        let mut bands = vec![(i128::MAX, i128::MIN); r.nodes.len()];
        let mut columns = vec![0; r.nodes.len()];
        for (col, block) in blocks.iter().enumerate() {
            for &i in block {
                columns[i] = col;
            }
        }
        let mut totals = vec![TransferTotals::default(); r.nodes.len()];
        let links: Vec<_> = r
            .edges
            .iter()
            .map(|e| {
                let source = ids[e.source.as_str()];
                let target = ids[e.target.as_str()];
                let start = i128::from(e.start_time.unwrap_or(columns[source] as u32));
                let end = i128::from(e.end_time.unwrap_or(columns[target] as u32));
                for i in [source, target] {
                    bands[i].0 = bands[i].0.min(start);
                    bands[i].1 = bands[i].1.max(end);
                }
                TransferTotals::record(&mut totals, source, target, u64::from(e.value));
                Transfer {
                    source,
                    target,
                    start,
                    end,
                    value: i128::from(e.value),
                }
            })
            .collect();
        let lo = links.iter().map(|e| e.start).min().unwrap_or(0);
        let hi = links.iter().map(|e| e.end).max().unwrap_or(1).max(lo + 1);
        for band in &mut bands {
            if band.0 == i128::MAX {
                *band = (lo, hi);
            }
        }
        let largest = links.iter().map(|e| e.value).max().unwrap_or(1);
        Self {
            links,
            bands,
            domain: (lo, hi),
            largest,
            columns,
            totals,
        }
    }
    /// A transfer meeting every unrelated lane throughout its lifetime hits
    /// exactly the strictly intermediate rows. Incident bands are exempt.
    pub(crate) fn full_band_coverage(&self) -> bool {
        // Excluding two endpoints can discard at most two extreme bands.
        // Inspecting the three latest starts and three earliest ends therefore
        // tests the full condition in O(nodes + links).
        let mut latest: Vec<_> = (0..self.bands.len()).collect();
        let mut earliest = latest.clone();
        if latest.len() > 3 {
            latest.select_nth_unstable_by_key(2, |&i| std::cmp::Reverse(self.bands[i].0));
            earliest.select_nth_unstable_by_key(2, |&i| self.bands[i].1);
            latest.truncate(3);
            earliest.truncate(3);
        }
        self.links.iter().all(|e| {
            latest
                .iter()
                .all(|&i| i == e.source || i == e.target || self.bands[i].0 <= e.start)
                && earliest
                    .iter()
                    .all(|&i| i == e.source || i == e.target || e.end <= self.bands[i].1)
        })
    }

    pub fn process_cost(&self) -> usize {
        self.links.len() * (self.links.len() + self.bands.len()) + 1
    }

    /// Center height at t, multiplied by the edge duration. Cross multiplication
    /// keeps strict overlap independent of viewport size and floating point.
    fn height_at(e: Transfer, t: i128, ranks: &[usize]) -> i128 {
        let a = ranks[e.source] as i128;
        let b = ranks[e.target] as i128;
        (e.end - t) * a + (t - e.start) * b
    }

    /// Unassigned lanes (usize::MAX) omit every predicate that depends on them.
    /// All remaining terms are fixed in every completion of the prefix.
    pub fn process_penalties(&self, ranks: &[usize]) -> (u64, u64) {
        self.active_penalties(ranks, true, true)
    }

    pub(crate) fn active_penalties(
        &self,
        ranks: &[usize],
        count_crossings: bool,
        count_bands: bool,
    ) -> (u64, u64) {
        let mut crossings = 0;
        let mut covers = 0;
        for (i, &e) in self.links.iter().enumerate() {
            if ranks[e.source] == usize::MAX || ranks[e.target] == usize::MAX {
                continue;
            }
            let duration = e.end - e.start;
            let earlier = if count_crossings {
                &self.links[..i]
            } else {
                &[]
            };
            for &f in earlier {
                if ranks[f.source] == usize::MAX
                    || ranks[f.target] == usize::MAX
                    || e.source == f.source
                    || e.source == f.target
                    || e.target == f.source
                    || e.target == f.target
                {
                    continue;
                }
                let lo = e.start.max(f.start);
                let hi = e.end.min(f.end);
                if lo >= hi {
                    continue;
                }
                let difference = |t| {
                    Self::height_at(e, t, ranks) * (f.end - f.start)
                        - Self::height_at(f, t, ranks) * duration
                };
                if difference(lo).signum() * difference(hi).signum() == -1 {
                    crossings += 1;
                }
            }
            if !count_bands {
                continue;
            }
            for (j, &(start, end)) in self.bands.iter().enumerate() {
                if ranks[j] == usize::MAX || j == e.source || j == e.target {
                    continue;
                }
                let lo = start.max(e.start);
                let hi = end.min(e.end);
                if lo >= hi {
                    continue;
                }
                let offset = |t| {
                    (Self::height_at(e, t, ranks) - ranks[j] as i128 * duration) * 56 * self.largest
                };
                let a = offset(lo);
                let b = offset(hi);
                let clearance = (HALF_BAND * self.largest + MAX_HALF_RIBBON * e.value) * duration;
                if a.min(b) < clearance && a.max(b) > -clearance {
                    covers += 1;
                }
            }
        }
        (crossings, covers)
    }
    pub fn scene(
        &self,
        r: &Request,
        ranks: &[usize],
        rows: usize,
        kind: &str,
        plan: Option<&Value>,
    ) -> Value {
        let process = r.kind == Kind::Process;
        let circular = r.kind == Kind::Circular;
        let weighted = matches!(kind, "sankey" | "circular");
        let unit = plan.and_then(|p| p["unit"].as_f64()).unwrap_or_else(|| {
            32.0 / self
                .totals
                .iter()
                .map(|node| node.incoming.max(node.outgoing))
                .max()
                .unwrap_or(1)
                .max(1) as f64
        });
        let track_extent = |side: &str| {
            plan.and_then(|p| p["tracks"][side].as_array())
                .and_then(|t| t.last())
                .map_or(0., |t| {
                    t["offset"].as_f64().unwrap() + t["width"].as_f64().unwrap() / 2.
                })
        };
        let node_height = |i: usize| {
            if weighted {
                (self.totals[i].incoming.max(self.totals[i].outgoing) as f64 * unit).max(3.)
            } else {
                14.
            }
        };
        let tallest = (0..r.nodes.len()).map(node_height).fold(0.0, f64::max);
        let spacing = ROW.max(tallest + 20.);
        let upper = TOP + track_extent("top");
        let lower = upper + tallest + (rows.saturating_sub(1) as f64) * spacing;
        let cols = self.columns.iter().max().copied().unwrap_or(0) + 1;
        let largest_return = plan
            .and_then(|p| p["returns"].as_array())
            .into_iter()
            .flatten()
            .filter_map(|e| e["width"].as_f64())
            .fold(0.0, f64::max);
        let side_margin = LEFT.max(26. + largest_return);
        let gap = plan.and_then(|p| p["gap"].as_f64()).unwrap_or(0.);
        let pitch = 122_f64.max(2. * (26. + largest_return) + gap);
        let width = if process {
            660.
        } else {
            (cols as f64 * pitch + side_margin * 2.).max(500.)
        };
        let xcol = |i: usize| {
            if cols == 1 {
                width / 2.
            } else if r.kind == Kind::Dag {
                // One integer pitch preserves collinearities in the serialized
                // SVG. Rounding each fractional column independently can turn
                // a skip-link endpoint contact into a proper crossing.
                let step = ((width - 2. * side_margin) / (cols - 1) as f64).round();
                side_margin + self.columns[i] as f64 * step
            } else {
                side_margin
                    + self.columns[i] as f64 * (width - 2. * side_margin) / (cols - 1) as f64
            }
        };
        let xtime = |t: i128| {
            LEFT + (t - self.domain.0) as f64 / (self.domain.1 - self.domain.0) as f64
                * (width - 2. * LEFT)
        };
        let y = |i: usize| upper + tallest / 2. + ranks[i] as f64 * spacing;
        // Emit exact source-space vertices, then transform every process mark with
        // the *same* positive affine map. Independent rounding of corners can
        // otherwise turn a shared endpoint into a strict crossing.
        let time_scale = (width - 2. * LEFT) / (self.domain.1 - self.domain.0) as f64;
        let process_transform = format!(
            "matrix({time_scale} 0 0 {} {LEFT} {})",
            1. / self.largest as f64,
            upper + tallest / 2.
        );
        let local_y = |i: usize| 56 * ranks[i] as i128 * self.largest;
        let mut nodes = Vec::new();
        for (i, n) in r.nodes.iter().enumerate() {
            let (left, right) = if process {
                (xtime(self.bands[i].0), xtime(self.bands[i].1))
            } else {
                (xcol(i) - 7., xcol(i) + 7.)
            };
            let h = node_height(i);
            let mut node = json!({
                "id":n.id, "label":n.label.as_ref().unwrap_or(&n.id), "group":n.group, "shape":"rect",
                "x":(left+right)/2., "y":y(i), "left":left, "top":y(i)-h/2., "width":right-left, "height":h,
                "value":self.totals[i].incoming.max(self.totals[i].outgoing), "incoming":self.totals[i].incoming, "outgoing":self.totals[i].outgoing
            });
            if process {
                let (start, end) = self.bands[i];
                node["transform"] = json!(process_transform);
                node["localRect"] = json!({"x":start-self.domain.0,"y":local_y(i)-HALF_BAND*self.largest,
                    "width":end-start,"height":2*HALF_BAND*self.largest});
            }
            nodes.push(node);
        }
        let return_rows: BTreeMap<_, _> = plan
            .and_then(|p| p["returns"].as_array())
            .into_iter()
            .flatten()
            .map(|e| (e["id"].as_str().unwrap(), e))
            .collect();
        let mut edges = Vec::new();
        let placement = weighted.then(|| {
            let station = |i: usize| Endpoint {
                column: self.columns[i],
                row: ranks[i],
            };
            let transfers: Vec<_> = r
                .edges
                .iter()
                .zip(&self.links)
                .map(|(edge, e)| {
                    let route = match return_rows.get(edge.id.as_str()) {
                        Some(ret) if ret["side"] == "top" => Route::TopReturn,
                        Some(_) => Route::BottomReturn,
                        None => Route::Forward,
                    };
                    flow_ports::Transfer {
                        source: station(e.source),
                        target: station(e.target),
                        route,
                    }
                })
                .collect();
            let plan = flow_ports::place(&transfers);
            let offsets = |order: &[usize], incoming: bool| {
                let mut result = vec![0u64; self.links.len()];
                let mut used = vec![0u64; r.nodes.len()];
                for &i in order {
                    let link = self.links[i];
                    let node = if incoming { link.target } else { link.source };
                    result[i] = used[node];
                    used[node] += u64::from(r.edges[i].value);
                }
                result
            };
            (
                offsets(&plan.outgoing, false),
                offsets(&plan.incoming, true),
                plan.quality,
            )
        });
        for (index, (edge, e)) in r.edges.iter().zip(&self.links).enumerate() {
            let a = e.source;
            let b = e.target;
            let thickness = if weighted { e.value as f64 * unit } else { 2. };
            let (sy, ty) = placement
                .as_ref()
                .map_or((y(a), y(b)), |(outgoing, incoming, _)| {
                    let port = |i: usize, used: u64, total: u64| {
                        y(i) + (used as f64 + e.value as f64 / 2. - total as f64 / 2.) * unit
                    };
                    (
                        port(a, outgoing[index], self.totals[a].outgoing),
                        port(b, incoming[index], self.totals[b].incoming),
                    )
                });
            let port_offset = if weighted { 7. } else { 0. };
            let sx = xcol(a) + port_offset;
            let tx = xcol(b) - port_offset;
            let base = json!({"id":edge.id,"source":edge.source,"target":edge.target,"value":edge.value,"width":thickness,"shape":"line"});
            if process {
                let x1 = e.start - self.domain.0;
                let x2 = e.end - self.domain.0;
                let d = MAX_HALF_RIBBON * e.value;
                let (sy, ty) = (local_y(a), local_y(b));
                let mut mark = base;
                mark["shape"] = json!("ribbon");
                mark["transform"] = json!(process_transform);
                mark["path"] = json!(format!(
                    "M {x1} {} L {x2} {} L {x2} {} L {x1} {} Z",
                    sy - d,
                    ty - d,
                    ty + d,
                    sy + d
                ));
                crate::motion_routes::attach(&mut mark, None, || {
                    [[xtime(e.start), y(a)], [xtime(e.end), y(b)]]
                });
                mark["startTime"] = json!(edge.start_time);
                mark["endTime"] = json!(edge.end_time);
                edges.push(mark);
            } else if let Some(ret) = return_rows.get(edge.id.as_str()) {
                let mut mark = base;
                mark["side"] = ret["side"].clone();
                let up = ret["side"] == "top";
                let sign = if up { -1. } else { 1. };
                if let Some(offset) = ret["offset"].as_f64() {
                    let rail = if up { upper - offset } else { lower + offset };
                    let bend = 14. + thickness / 2.;
                    mark["path"] = json!(format!(
                        "M {sx} {sy} H {} V {rail} H {} V {ty} H {tx}",
                        sx + bend,
                        tx - bend
                    ));
                    crate::motion_routes::attach(&mut mark, None, || {
                        [
                            [sx, sy],
                            [sx + bend, sy],
                            [sx + bend, rail],
                            [tx - bend, rail],
                            [tx - bend, ty],
                            [tx, ty],
                        ]
                    });
                    edges.push(mark);
                } else {
                    for (part, x, y0, dir) in [("out", sx, sy, 1.), ("in", tx, ty, -1.)] {
                        let endx = x + dir * (19. + thickness / 2.);
                        let endy = y0 + sign * 12.;
                        let mut stub = mark.clone();
                        stub["part"] = json!(part);
                        stub["fade"] = json!({"x1":x,"y1":y0,"x2":endx,"y2":endy});
                        stub["path"] = json!(format!("M {x} {y0} Q {endx} {y0} {endx} {endy}"));
                        crate::motion_routes::attach(&mut stub, Some("quadratic"), || {
                            let mut points = [[x, y0], [endx, y0], [endx, endy]];
                            if part == "in" {
                                points.reverse();
                            }
                            points
                        });
                        edges.push(stub);
                    }
                }
            } else {
                let mut mark = base;
                mark["path"] = json!(format!("M {sx} {sy} L {tx} {ty}"));
                crate::motion_routes::attach(&mut mark, None, || [[sx, sy], [tx, ty]]);
                edges.push(mark);
            }
        }
        let mut scene = json!({"width":width,"height":lower+TOP+if circular{track_extent("bottom")}else{0.},"nodes":nodes,"edges":edges});
        if let Some((_, _, quality)) = placement {
            scene["portPlacement"] = json!({"frame":"flows", "layer":"edges", "scope":"forward-links-with-the-same-column-span", "quality":quality});
        }
        scene
    }
}
