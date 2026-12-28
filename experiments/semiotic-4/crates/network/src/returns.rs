//! Route circular links after row ordering. Horizontal return tracks on each
//! selected side are an interval partition of the full links' closed spans.
use crate::{graph::Graph, present, Kind, Request, Side, MAX_EDGES, MAX_INPUT_BYTES};
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use semiotic_chart_core::object::{object, Object};
use serde::de::{Error, MapAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt;

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum SideChoice {
    #[default]
    Both,
    Top,
    Bottom,
}
impl SideChoice {
    fn fixed(self) -> Option<Side> {
        match self {
            Self::Both => None,
            Self::Top => Some(Side::Top),
            Self::Bottom => Some(Side::Bottom),
        }
    }
}

fn side_overrides<'de, D: Deserializer<'de>>(d: D) -> Result<BTreeMap<String, Side>, D::Error> {
    struct Overrides;
    impl<'de> Visitor<'de> for Overrides {
        type Value = BTreeMap<String, Side>;
        fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
            f.write_str("a mapping of unique return IDs to sides")
        }
        fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Self::Value, M::Error> {
            let mut sides = BTreeMap::new();
            while let Some((id, side)) = map.next_entry::<String, Side>()? {
                if sides.insert(id, side).is_some() {
                    return Err(M::Error::custom("duplicate return side override"));
                }
            }
            Ok(sides)
        }
    }
    d.deserialize_map(Overrides)
}

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Routing {
    #[serde(default)]
    side: SideChoice,
    #[serde(default, deserialize_with = "present")]
    max_full_links: Option<usize>,
    #[serde(default)]
    min_value: u32,
    #[serde(default, deserialize_with = "present")]
    gap: Option<u32>,
    #[serde(default, deserialize_with = "present")]
    node_flow_height: Option<u32>,
    #[serde(default, deserialize_with = "side_overrides")]
    sides: BTreeMap<String, Side>,
}

impl Routing {
    fn dimensions(&self, overflow_gap: Option<u32>) -> Result<(usize, u32, u32), String> {
        let limit = self.max_full_links.unwrap_or(MAX_EDGES);
        let gap = self.gap.or(overflow_gap).unwrap_or(12);
        let height = self.node_flow_height.unwrap_or(32);
        if limit > MAX_EDGES
            || self.min_value > 1_000_000
            || !(1..=64).contains(&gap)
            || !(1..=128).contains(&height)
        {
            return Err("expected maxFullLinks 0..256, minValue 0..1000000, gap 1..64 and nodeFlowHeight 1..128".into());
        }
        Ok((limit, gap, height))
    }

    pub(crate) fn validate_pending(&self) -> Result<(), String> {
        self.dimensions(None)?;
        for (id, side) in &self.sides {
            if !crate::graph::valid_text(id)
                || self.side.fixed().is_some_and(|fixed| fixed != *side)
            {
                return Err(format!("invalid return side override: {id}"));
            }
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    #[serde(deserialize_with = "object")]
    graph: Request,
    order: Vec<Vec<String>>,
    #[serde(default, deserialize_with = "object")]
    routing: Routing,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Mode {
    Full,
    Fade,
}
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum FadeReason {
    BelowMinimumValue,
    FullLinkLimit,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Return {
    pub(crate) id: String,
    pub(crate) source: String,
    pub(crate) target: String,
    pub(crate) value: u32,
    pub(crate) width: f64,
    pub(crate) side: Side,
    pub(crate) mode: Mode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) fade_reason: Option<FadeReason>,
    pub(crate) start_column: usize,
    pub(crate) end_column: usize,
    pub(crate) track: Option<usize>,
    pub(crate) offset: Option<f64>,
}
#[derive(Serialize)]
pub(crate) struct Track {
    pub(crate) index: usize,
    pub(crate) offset: f64,
    pub(crate) width: f64,
}
#[derive(Default, Serialize)]
pub(crate) struct Witness {
    pub(crate) column: Option<usize>,
    pub(crate) ids: Vec<String>,
}
#[derive(Serialize)]
pub(crate) struct Sides<T> {
    pub(crate) top: T,
    pub(crate) bottom: T,
}
#[derive(Serialize)]
pub(crate) struct Counts {
    pub(crate) full: usize,
    pub(crate) faded: usize,
}
#[derive(Serialize)]
pub(crate) struct ReturnPlan {
    pub(crate) version: u32,
    pub(crate) unit: f64,
    pub(crate) gap: u32,
    pub(crate) returns: Vec<Return>,
    pub(crate) tracks: Sides<Vec<Track>>,
    pub(crate) witnesses: Sides<Witness>,
    pub(crate) counts: Counts,
}

pub fn returns_json(bytes: &[u8]) -> Result<serde_json::Value, String> {
    if bytes.len() > MAX_INPUT_BYTES {
        return Err("input exceeds 512 KiB".into());
    }
    let Object(input): Object<Input> =
        serde_json::from_slice(bytes).map_err(|err| err.to_string())?;
    let graph = Graph::admit_author(&input.graph)?;
    let ranks = read_order(&input, &graph.blocks)?;
    let routing = ReturnRouting::prepare(&input.graph, &graph, &input.routing)?;
    serde_json::to_value(routing.plan(&ranks)).map_err(|err| err.to_string())
}

fn read_order(input: &Input, blocks: &[Vec<usize>]) -> Result<Vec<usize>, String> {
    if input.order.len() != blocks.len() {
        return Err("expected one ordered list per graph column".into());
    }
    let mut ranks = vec![usize::MAX; input.graph.nodes.len()];
    for (column, (ids, members)) in input.order.iter().zip(blocks).enumerate() {
        let required: HashMap<_, _> = members
            .iter()
            .map(|&i| (input.graph.nodes[i].id.as_str(), i))
            .collect();
        if ids.len() != required.len() {
            return Err(format!("wrong number of nodes in ordered column {column}"));
        }
        for (row, id) in ids.iter().enumerate() {
            let &i = required
                .get(id.as_str())
                .ok_or_else(|| format!("unexpected node {id} in column {column}"))?;
            if ranks[i] != usize::MAX {
                return Err(format!("repeated node {id} in column {column}"));
            }
            ranks[i] = row;
        }
    }
    Ok(ranks)
}

// Congestion uses integer numerators with a common denominator (maximum node
// flow). This makes close and tied comparisons reproducible on all targets.
struct SideLoad {
    columns: Vec<u64>,
    links: usize,
}
impl SideLoad {
    fn new(columns: usize) -> Self {
        Self {
            columns: vec![0; columns],
            links: 0,
        }
    }
    fn reserve(&mut self, link: &PreparedLink) {
        for load in &mut self.columns[link.mark.start_column..=link.mark.end_column] {
            *load += link.width_and_gap;
        }
        self.links += 1;
    }
    fn estimated_distance(
        &self,
        link: &PreparedLink,
        row_steps: usize,
        pitch: u64,
    ) -> (u64, usize) {
        let congestion = self.columns[link.mark.start_column..=link.mark.end_column]
            .iter()
            .max()
            .copied()
            .unwrap_or(0);
        (row_steps as u64 * pitch + 2 * congestion, self.links)
    }
}

struct PreparedLink {
    source: usize,
    target: usize,
    pinned: Option<Side>,
    width_and_gap: u64,
    mark: Return,
}

pub(crate) struct ReturnRouting {
    links: Vec<PreparedLink>,
    ranked: Vec<usize>,
    column_sizes: Vec<usize>,
    max_rows: usize,
    pitch: u64,
    unit: f64,
    gap: u32,
    old_side: Side,
    full: usize,
}
impl ReturnRouting {
    pub(crate) fn prepare(
        request: &Request,
        graph: &Graph,
        routing: &Routing,
    ) -> Result<Self, String> {
        if request.kind != Kind::Circular {
            return Err("return routing requires a circular graph".into());
        }
        let (limit, gap, height) = routing.dimensions(request.overflow_gap)?;
        let frame = graph.frame(request);
        let flow = frame
            .nodes
            .iter()
            .map(|n| n.incoming.max(n.outgoing))
            .max()
            .unwrap_or(1)
            .max(1);
        let unit = f64::from(height) / flow as f64;
        let edges: Vec<_> = frame.edges.iter().filter(|e| e.route == "return").collect();
        let return_ids: HashSet<_> = edges.iter().map(|e| &e.id).collect();
        let fixed_side = routing.side.fixed();
        for (id, &side) in &routing.sides {
            if !return_ids.contains(id) {
                return Err(format!("side override requires a return link: {id}"));
            }
            if fixed_side.is_some_and(|fixed| fixed != side) {
                return Err(format!("side override conflicts with side selection: {id}"));
            }
        }
        let indices: HashMap<_, _> = request
            .nodes
            .iter()
            .enumerate()
            .map(|(i, n)| (&n.id, i))
            .collect();
        let mut links: Vec<_> = edges
            .iter()
            .map(|e| {
                let source = indices[&e.source];
                let target = indices[&e.target];
                PreparedLink {
                    source,
                    target,
                    pinned: routing.sides.get(&e.id).copied().or(fixed_side),
                    width_and_gap: u64::from(e.value) * u64::from(height) + u64::from(gap) * flow,
                    mark: Return {
                        id: e.id.clone(),
                        source: e.source.clone(),
                        target: e.target.clone(),
                        value: e.value,
                        width: f64::from(e.value) * unit,
                        side: Side::Top,
                        mode: Mode::Fade,
                        fade_reason: None,
                        start_column: frame.nodes[target].layer,
                        end_column: frame.nodes[source].layer,
                        track: None,
                        offset: None,
                    },
                }
            })
            .collect();
        // Stable IDs break ties even when an author changes input edge order.
        let mut ranked: Vec<usize> = (0..edges.len()).collect();
        crate::sort_by_key(&mut ranked, |&i| {
            (std::cmp::Reverse(edges[i].value), &edges[i].id)
        });
        let full = ranked
            .iter()
            .take(limit)
            .take_while(|&&i| edges[i].value >= routing.min_value)
            .count();
        for (rank, &i) in ranked.iter().enumerate() {
            let mark = &mut links[i].mark;
            if rank < full {
                mark.mode = Mode::Full;
            } else {
                mark.fade_reason = Some(if mark.value < routing.min_value {
                    FadeReason::BelowMinimumValue
                } else {
                    FadeReason::FullLinkLimit
                });
            }
        }
        // Reserve pinned full paths first, since later links must respect them.
        // Faded links have no horizontal span to reserve.
        crate::sort_by_key(&mut ranked, |&i| {
            (links[i].mark.mode == Mode::Fade, links[i].pinned.is_none())
        });
        let column_sizes: Vec<_> = graph.blocks.iter().map(Vec::len).collect();
        Ok(Self {
            max_rows: *column_sizes.iter().max().unwrap(),
            links,
            ranked,
            column_sizes,
            pitch: u64::from(height + gap) * flow,
            unit,
            gap,
            old_side: request.overflow_side.unwrap_or_default(),
            full,
        })
    }
    // Row placement changes only endpoint access distances. All identity, ranking,
    // widths and threshold computations are shared across the candidate search.
    fn assign(&self, ranks: &[usize], mut visit: impl FnMut(usize, Side, usize)) {
        let mut top = SideLoad::new(self.column_sizes.len());
        let mut bottom = SideLoad::new(self.column_sizes.len());
        for &i in &self.ranked {
            let link = &self.links[i];
            let top_steps = ranks[link.source] + ranks[link.target];
            let bottom_steps = 2 * (self.max_rows - 1) - top_steps;
            let side = link.pinned.unwrap_or_else(|| {
                let top_cost = top.estimated_distance(link, top_steps, self.pitch);
                let bottom_cost = bottom.estimated_distance(link, bottom_steps, self.pitch);
                if top_cost <= bottom_cost {
                    Side::Top
                } else {
                    Side::Bottom
                }
            });
            let (selected, steps) = match side {
                Side::Top => (&mut top, top_steps),
                Side::Bottom => (&mut bottom, bottom_steps),
            };
            if link.mark.mode == Mode::Full {
                selected.reserve(link);
            }
            visit(i, side, steps + 2);
        }
    }
    pub(crate) fn plan(&self, ranks: &[usize]) -> ReturnPlan {
        let mut returns: Vec<_> = self.links.iter().map(|link| link.mark.clone()).collect();
        self.assign(ranks, |i, side, _| returns[i].side = side);
        self.pack_plan(returns)
    }

    pub(crate) fn side_costs<'a>(
        &'a self,
        ranks: &'a [usize],
    ) -> impl Iterator<Item = (Option<Side>, u64, u64)> + 'a {
        self.links.iter().map(move |link| {
            let top_steps = ranks[link.source] + ranks[link.target];
            let bottom_steps = 2 * (self.max_rows - 1) - top_steps;
            let value = u64::from(link.mark.value);
            (
                link.pinned,
                value * (top_steps + 2) as u64,
                value * (bottom_steps + 2) as u64,
            )
        })
    }

    pub(crate) fn plan_sides(&self, sides: &[Side]) -> ReturnPlan {
        let marks = self
            .links
            .iter()
            .zip(sides)
            .map(|(link, &side)| {
                let mut mark = link.mark.clone();
                mark.side = side;
                mark
            })
            .collect();
        self.pack_plan(marks)
    }

    fn pack_plan(&self, returns: Vec<Return>) -> ReturnPlan {
        TrackPacking {
            routing: self,
            returns,
        }
        .layout()
        .expect("infallible return track packing")
        .0
    }
    /// Score access distance and the number of simultaneous full returns on the
    /// busiest side. Difference arrays count closed intervals in one column scan.
    pub(crate) fn reading_costs(&self, ranks: &[usize]) -> (u64, u64) {
        let mut total = 0;
        let n = self.column_sizes.len() + 1;
        let mut loads = [vec![0i32; n], vec![0i32; n]];
        self.assign(ranks, |i, side, steps| {
            let edge = &self.links[i].mark;
            total += u64::from(edge.value) * steps as u64;
            if edge.mode == Mode::Full {
                let deltas = &mut loads[usize::from(side == Side::Bottom)];
                deltas[edge.start_column] += 1;
                deltas[edge.end_column + 1] -= 1;
            }
        });
        let mut peak = 0;
        for deltas in &loads {
            let mut count = 0;
            for delta in deltas {
                count += delta;
                peak = peak.max(count);
            }
        }
        (total, peak as u64)
    }
    pub(crate) fn old_span(&self, ranks: &[usize]) -> u64 {
        self.links
            .iter()
            .map(|link| {
                let top_steps = ranks[link.source] + ranks[link.target];
                let steps = match self.old_side {
                    Side::Top => 2 + top_steps,
                    Side::Bottom => {
                        self.column_sizes[link.mark.start_column]
                            + self.column_sizes[link.mark.end_column]
                            - top_steps
                    }
                };
                u64::from(link.mark.value) * steps as u64
            })
            .sum()
    }
    pub(crate) fn cost_per_order(&self) -> usize {
        2 * self.column_sizes.len()
            + self
                .links
                .iter()
                .map(|link| 5 + 3 * (link.mark.end_column - link.mark.start_column + 1))
                .sum::<usize>()
    }
}

struct TrackPacking<'a> {
    routing: &'a ReturnRouting,
    returns: Vec<Return>,
}

impl LayoutKernel for TrackPacking<'_> {
    type Geometry = ReturnPlan;
    type Error = std::convert::Infallible;

    fn layout(self) -> Result<LayoutResult<ReturnPlan>, Self::Error> {
        let Self {
            routing,
            mut returns,
        } = self;
        let (top_tracks, top_witness) = pack(&mut returns, Side::Top, routing.gap);
        let (bottom_tracks, bottom_witness) = pack(&mut returns, Side::Bottom, routing.gap);
        let plan = ReturnPlan {
            version: 1,
            unit: routing.unit,
            gap: routing.gap,
            counts: Counts {
                full: routing.full,
                faded: returns.len() - routing.full,
            },
            returns,
            tracks: Sides {
                top: top_tracks,
                bottom: bottom_tracks,
            },
            witnesses: Sides {
                top: top_witness,
                bottom: bottom_witness,
            },
        };
        Ok(finish(plan, |p| {
            // Every full return passing through the witness column needs a
            // distinct track on its assigned side (closed column intervals).
            let mut errors = 0;
            let mut lower = 0;
            for (side, tracks, witness) in [
                (Side::Top, &p.tracks.top, &p.witnesses.top),
                (Side::Bottom, &p.tracks.bottom, &p.witnesses.bottom),
            ] {
                let mut occupied: Vec<Vec<(usize, usize)>> = vec![vec![]; tracks.len()];
                let mut through_column = 0;
                for r in p
                    .returns
                    .iter()
                    .filter(|r| r.mode == Mode::Full && r.side == side)
                {
                    if let Some(track) = r.track.and_then(|i| occupied.get_mut(i)) {
                        track.push((r.start_column, r.end_column));
                    } else {
                        errors += 1;
                    }
                    through_column += usize::from(
                        witness
                            .column
                            .is_some_and(|c| r.start_column <= c && c <= r.end_column),
                    );
                }
                for track in &mut occupied {
                    track.sort_unstable();
                    errors += track
                        .windows(2)
                        .filter(|pair| pair[0].1 >= pair[1].0)
                        .count();
                }
                lower = lower.max(through_column);
            }
            let cost = p.tracks.top.len().max(p.tracks.bottom.len());
            (
                errors,
                Some((cost as u64).into()),
                (lower as u64).into(),
                p.counts.full,
            )
        }))
    }
}

fn pack(returns: &mut [Return], side: Side, gap: u32) -> (Vec<Track>, Witness) {
    let mut ids: Vec<usize> = (0..returns.len())
        .filter(|&i| returns[i].side == side && returns[i].mode == Mode::Full)
        .collect();
    crate::sort_by_key(&mut ids, |&i| {
        (
            returns[i].start_column,
            returns[i].end_column,
            &returns[i].id,
        )
    });
    let mut ends = Vec::new();
    let mut tracks: Vec<Track> = Vec::new();
    let mut witness_column = None;
    for &i in &ids {
        let r = &mut returns[i];
        let index = ends
            .iter()
            .position(|&end| end < r.start_column)
            .unwrap_or(ends.len());
        if index == ends.len() {
            ends.push(r.end_column);
            tracks.push(Track {
                index,
                offset: 0.0,
                width: r.width,
            });
            // Every earlier track has an interval containing this column.
            witness_column = Some(r.start_column);
        } else {
            ends[index] = r.end_column;
            tracks[index].width = tracks[index].width.max(r.width);
        }
        r.track = Some(index);
    }
    let mut extent = 0.0;
    for track in &mut tracks {
        track.offset = extent + f64::from(gap) + track.width / 2.0;
        extent = track.offset + track.width / 2.0;
    }
    let mut witness = Witness {
        column: witness_column,
        ids: Vec::new(),
    };
    for i in ids {
        let r = &mut returns[i];
        r.offset = Some(tracks[r.track.unwrap()].offset);
        if witness_column.is_some_and(|c| r.start_column <= c && c <= r.end_column) {
            witness.ids.push(r.id.clone());
        }
    }
    (tracks, witness)
}
