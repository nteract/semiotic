//! The time profile of the chosen lanes. The ordering solver still scores its
//! straight reference drawing. No crossing bound is inferred for these curves.
use crate::{sort_by_key, Request};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Serialize, Deserialize)]
pub(crate) struct Inventory {
    pub range: [f64; 2],
    pub unit: f64,
    pub lanes: Vec<Lane>,
    pub links: Vec<Strip>,
}

#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Lane {
    pub opening: u64,
    pub peak: u64,
    pub closing: u64,
    pub center: f64,
    pub anchor: [f64; 2],
    pub levels: Vec<(u32, u64)>,
    pub spans: Vec<Strip>,
    // A pass-through at one instant has no duration to fill.
    pub handoffs: Vec<[f64; 3]>,
}

/// Centerline endpoints in the unit plot. Both sides use the same cubic
/// displacement, so every vertical section has height amount * unit.
#[derive(Clone, Copy, Default, Serialize, Deserialize)]
pub(crate) struct Strip {
    pub left: f64,
    pub right: f64,
    pub from: f64,
    pub to: f64,
    pub amount: u64,
}

#[derive(Clone, Copy)]
struct Event {
    time: u32,
    outgoing: bool,
    opposite: usize,
    link: usize,
    amount: u64,
}

fn balance(events: &[Event]) -> Lane {
    // The least opening inventory is the deepest prefix deficit. An arrival
    // is available to a departure at the same time. At most 256 * 10^6 units.
    let (mut net, mut low, mut high) = (0i64, 0, 0);
    for event in events {
        let value = event.amount as i64;
        net += if event.outgoing { -value } else { value };
        low = low.min(net);
        high = high.max(net);
    }
    Lane {
        opening: (-low) as u64,
        peak: (high - low) as u64,
        closing: (net - low) as u64,
        ..Lane::default()
    }
}

struct Boundary<'a> {
    arrivals: &'a [Event],
    departures: &'a [Event],
    available: u64,
    before: u64,
    after: u64,
    // All optimal top offsets for the prefix, in whole units of stock.
    low: i64,
    high: i64,
    shift: i64,
    offset: i64,
}

fn total(events: &[Event]) -> u64 {
    events.iter().map(|e| e.amount).sum()
}

fn above(events: &[Event], rank: usize) -> u64 {
    total(&events[..events.partition_point(|e| e.opposite < rank)])
}

// A surviving block need only move when the next set of ports forces it.
// Project the interval of best offsets, then walk back choosing the nearest
// predecessor. This minimizes the sum of absolute vertical travel of held
// blocks. Empty intervals break the chain. See ProcessInventory.extend.
fn boundaries<'a>(events: &'a [Event], lane: &Lane, rank: usize) -> Vec<Boundary<'a>> {
    let mut rest = events;
    let mut stock = lane.opening;
    let mut steps: Vec<Boundary> = Vec::new();
    while let Some(event) = rest.first() {
        let count = rest.partition_point(|e| e.time == event.time);
        let (now, later) = rest.split_at(count);
        rest = later;
        let (arrivals, departures) = now.split_at(now.partition_point(|e| !e.outgoing));
        let available = stock + total(arrivals);
        let after = available - total(departures);
        let room = (lane.peak - available) as i64;
        let (low, high, shift) = match steps.last() {
            Some(prev) if stock > 0 => {
                let shift = above(prev.departures, rank) as i64 - above(arrivals, rank) as i64;
                (
                    (prev.low + shift).clamp(0, room),
                    (prev.high + shift).clamp(0, room),
                    shift,
                )
            }
            _ => (0, room, 0),
        };
        steps.push(Boundary {
            arrivals,
            departures,
            available,
            before: stock,
            after,
            low,
            high,
            shift,
            offset: 0,
        });
        stock = after;
    }
    let mut target = None;
    for step in steps.iter_mut().rev() {
        step.offset = target
            .unwrap_or((step.low + step.high) / 2)
            .clamp(step.low, step.high);
        target = (step.before > 0).then_some(step.offset - step.shift);
    }
    steps
}

pub(crate) fn plan(r: &Request, ranks: &[usize]) -> Inventory {
    let ids: HashMap<_, _> = r
        .nodes
        .iter()
        .enumerate()
        .map(|(i, n)| (&n.id, i))
        .collect();
    let mut per_lane = vec![Vec::new(); r.nodes.len()];
    let mut links = Vec::with_capacity(r.edges.len());
    let mut first = u32::MAX;
    let mut last = 0;
    for (link, edge) in r.edges.iter().enumerate() {
        let (a, b) = (ids[&edge.source], ids[&edge.target]);
        let (start, end) = (edge.start_time.unwrap(), edge.end_time.unwrap());
        first = first.min(start);
        last = last.max(end);
        let amount = u64::from(edge.value);
        per_lane[a].push(Event {
            time: start,
            outgoing: true,
            opposite: ranks[b],
            link,
            amount,
        });
        per_lane[b].push(Event {
            time: end,
            outgoing: false,
            opposite: ranks[a],
            link,
            amount,
        });
        links.push(Strip {
            amount,
            ..Strip::default()
        });
    }
    let mut lanes: Vec<_> = per_lane
        .iter_mut()
        .map(|events| {
            sort_by_key(events, |e| {
                (e.time, e.outgoing, e.opposite, &r.edges[e.link].id)
            });
            balance(events)
        })
        .collect();
    let capacity = lanes.iter().map(|lane| lane.peak).sum::<u64>();
    // Reserve a quarter of the plot for separation and idle labels. Give
    // every unit the same maximal scale in the remaining three quarters.
    let unit = 0.75 / capacity.max(1) as f64;
    let gap = if capacity == 0 { 1. } else { 0.25 } / lanes.len() as f64;
    let mut order = (0..lanes.len()).collect::<Vec<_>>();
    sort_by_key(&mut order, |&i| ranks[i]);
    // Short end caps show stock already present or left over. The time
    // axis stops at the real endpoints, never at a fabricated timestamp.
    let range = [0.05, 0.95];
    let x =
        |t: u32| range[0] + (range[1] - range[0]) * f64::from(t - first) / f64::from(last - first);
    let mut top = gap / 2.;
    for i in order {
        let lane = &mut lanes[i];
        let base = top;
        lane.center = top + lane.peak as f64 * unit / 2.;
        top += lane.peak as f64 * unit + gap;
        let mut left = 0.;
        let mut previous = None;
        for step in boundaries(&per_lane[i], lane, ranks[i]) {
            let Boundary {
                arrivals: ins,
                departures: outs,
                before: stock,
                after: next,
                available,
                offset,
                ..
            } = step;
            let time = ins.first().or_else(|| outs.first()).unwrap().time;
            lane.levels.push((time, next));
            let right = x(time);
            let ceiling = base + offset as f64 * unit;
            // Allocate a contiguous port to each simultaneous transfer in
            // opposite-lane order. Stock that stays occupies the middle.
            let mut pack = |events: &[Event], held: u64, outgoing: bool| {
                let above = events.partition_point(|e| e.opposite < ranks[i]);
                let middle = total(&events[..above]);
                let mut used = 0;
                for (k, e) in events.iter().enumerate() {
                    let offset = used + if k < above { 0 } else { held };
                    let y = ceiling + (offset as f64 + e.amount as f64 / 2.) * unit;
                    let strip = &mut links[e.link];
                    if outgoing {
                        strip.left = right;
                        strip.from = y;
                    } else {
                        strip.right = right;
                        strip.to = y;
                    }
                    used += e.amount;
                }
                ceiling + (middle as f64 + held as f64 / 2.) * unit
            };
            let before = pack(ins, stock, false);
            let after = pack(outs, next, true);
            if stock > 0 {
                lane.spans.push(Strip {
                    left,
                    right,
                    from: previous.unwrap_or(before),
                    to: before,
                    amount: stock,
                });
            } else if next == 0 {
                lane.handoffs
                    .push([right, ceiling, available as f64 * unit]);
            }
            previous = Some(after);
            left = right;
        }
        if let Some(y) = previous.filter(|_| lane.closing > 0) {
            lane.spans.push(Strip {
                left,
                right: 1.,
                from: y,
                to: y,
                amount: lane.closing,
            });
        }
        let area = |p: &Strip| (p.right - p.left) * p.amount as f64;
        lane.anchor = if let Some(span) =
            lane.spans
                .iter()
                .reduce(|a, b| if area(a) >= area(b) { a } else { b })
        {
            [(span.left + span.right) / 2., (span.from + span.to) / 2.]
        } else if let Some([x, y, h]) = lane.handoffs.first() {
            [*x, y + h / 2.]
        } else {
            [0.5, lane.center]
        };
    }
    Inventory {
        range,
        unit,
        lanes,
        links,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;
    use serde_json::json;

    #[test]
    fn transit_is_not_inventory_and_an_instantaneous_handoff_has_no_duration() {
        let source = json!({"kind":"process","version":1,"nodes":[{"id":"a"},{"id":"b"},{"id":"c"},{"id":"idle"}],
        "edges":[
            {"id":"out","source":"b","target":"c","value":7,"startTime":3,"endTime":5},
            {"id":"in","source":"a","target":"b","value":7,"startTime":0,"endTime":3},
            {"id":"new","source":"c","target":"b","value":7,"startTime":7,"endTime":8},
            {"id":"empty","source":"b","target":"a","value":7,"startTime":9,"endTime":10},
            {"id":"again","source":"a","target":"b","value":7,"startTime":11,"endTime":12}
        ]});
        let r: Request = serde_json::from_value(source).unwrap();
        let p = plan(&r, &[0, 1, 2, 3]);
        let b = &p.lanes[1];
        assert_eq!((b.opening, b.peak, b.closing), (0, 7, 7));
        assert_eq!(b.levels, [(3, 0), (8, 7), (9, 0), (12, 7)]);
        assert_eq!(b.handoffs.len(), 1);
        assert_eq!(b.spans.len(), 2);
        assert_eq!(b.spans[0].left, p.links[2].right);
        assert_eq!(b.spans[0].right, p.links[3].left);
        assert_eq!(b.spans[1].left, p.links[4].right);
        assert_eq!(p.lanes[3].peak, 0);
        assert!(p.lanes[3].spans.is_empty());
        for t in 0..12 {
            let x = 0.05 + 0.9 * (t as f64 + 0.5) / 12.;
            let amount: u64 = p
                .lanes
                .iter()
                .flat_map(|lane| &lane.spans)
                .chain(&p.links)
                .filter(|strip| strip.left < x && x < strip.right)
                .map(|strip| strip.amount)
                .sum();
            assert_eq!(
                amount, 7,
                "each time slice counts the seven units exactly once"
            );
        }
    }

    // An independent shortest-path table considers every whole-unit
    // offset, including placements outside the preferred interval.
    fn verify_movement(input: Vec<(u32, bool, bool, u64)>) {
        let mut events: Vec<_> = input
            .into_iter()
            .enumerate()
            .map(|(link, (time, outgoing, lower, amount))| Event {
                time,
                outgoing,
                opposite: if lower { 2 } else { 0 },
                link,
                amount,
            })
            .collect();
        events.sort_by_key(|e| (e.time, e.outgoing, e.opposite, e.link));
        let lane = balance(&events);
        let mut previous = None;
        let mut travel = 0;
        let mut costs = vec![0i64];
        for step in boundaries(&events, &lane, 1) {
            let room = (lane.peak - step.available) as i64;
            assert!((0..=room).contains(&step.offset));
            let upper = |es: &[Event]| {
                es.iter()
                    .filter(|e| e.opposite == 0)
                    .map(|e| e.amount as i64)
                    .sum::<i64>()
            };
            let arriving = upper(step.arrivals);
            let leaving = upper(step.departures);
            // No preceding event pins the height of the initial stock.
            let free = previous.is_none() || step.before == 0;
            let dist = |x: i64, y: i64| if free { 0 } else { (x - y).abs() };
            if let Some(last) = previous {
                travel += dist(last, step.offset + arriving);
            }
            previous = Some(step.offset + leaving);
            let mut next = vec![i64::MAX; (room + leaving + 1) as usize];
            for off in 0..=room {
                next[(off + leaving) as usize] = costs
                    .iter()
                    .enumerate()
                    .filter(|(_, cost)| **cost != i64::MAX)
                    .map(|(i, cost)| cost + dist(i as i64, off + arriving))
                    .min()
                    .unwrap();
            }
            costs = next;
        }
        assert_eq!(travel, *costs.iter().min().unwrap());
    }

    proptest! {
        #[test]
        fn movement_matches_all_offsets(input in prop::collection::vec((0u32..10, any::<bool>(), any::<bool>(), 1u64..6), 0..24)) {
            verify_movement(input)
        }
    }
}
