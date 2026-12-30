//! Optional event-time ingestion for the ordinary line owner. The grace queue
//! and window statistics survive pushes. Journal only the entries a batch touches.
mod journal_core;
mod journal_tables;
#[cfg(test)]
mod rollback_tests;
mod stream_state;

use self::journal_tables::{Saved, Tracked};
use self::stream_state::StreamState;
use crate::count::{grid_index, SAFE_GRID_INDEX};
use crate::input::LineRow;
use crate::Error;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

const LIMIT: usize = 50_000;

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum LatePolicy {
    #[default]
    Drop,
    Keep,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct EventTime {
    lateness: f64,
    #[serde(default)]
    late_policy: LatePolicy,
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Window {
    #[default]
    Tumbling,
    Hopping,
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Stat {
    #[default]
    Mean,
    Sum,
    Min,
    Max,
    Count,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Aggregate {
    #[serde(default)]
    window: Window,
    size: f64,
    #[serde(default, deserialize_with = "crate::input::present")]
    hop: Option<f64>,
    #[serde(default)]
    stat: Stat,
    #[serde(default, deserialize_with = "crate::input::present")]
    retain: Option<usize>,
    /// Publish the source IDs behind each window.
    #[serde(default)]
    contributors: bool,
}

impl Aggregate {
    pub(crate) fn counts_rows(self) -> bool {
        matches!(self.stat, Stat::Count)
    }
}

const MAX_OVERLAP: i64 = 1_000;

// Integer keys give every window one identity across observations and pushes.
// A whole number of hops ends on the very same edge used by the next window.
#[derive(Clone, Copy)]
struct WindowGrid {
    hop: f64,
    width: f64,
    whole_hops: Option<i64>,
}

impl WindowGrid {
    fn new(cfg: Aggregate) -> Self {
        let hop = cfg.hop.unwrap_or(cfg.size);
        let steps = (cfg.size / hop).round();
        Self {
            hop,
            width: cfg.size,
            whole_hops: (steps * hop == cfg.size).then_some(steps as i64),
        }
    }

    fn start(self, index: i64) -> f64 {
        index as f64 * self.hop
    }

    fn end(self, index: i64) -> f64 {
        match self.whole_hops {
            Some(steps) => self.start(index + steps),
            None => self.start(index) + self.width,
        }
    }

    fn owners(self, time: f64) -> Result<std::ops::RangeInclusive<i64>, Error> {
        let error = "unrepresentableWindow";
        let last = grid_index(time, self.hop).ok_or(error)?;
        let mut first = last;
        if let Some(steps) = self.whole_hops {
            first = last + 1 - steps;
            if first < -SAFE_GRID_INDEX || last + steps > SAFE_GRID_INDEX {
                return Err(error);
            }
        } else {
            // Endpoints increase with the index. Stop at the first excluded
            // predecessor, including when rounding puts its end exactly at time.
            if self.end(last) <= time {
                return Err(error);
            }
            while self.end(first - 1) > time {
                first -= 1;
                if first < -SAFE_GRID_INDEX || last - first >= MAX_OVERLAP {
                    return Err(error);
                }
            }
        }
        Ok(first..=last)
    }
}

#[derive(Clone, Copy, PartialEq)]
struct Time(f64);
impl Eq for Time {}
impl PartialOrd for Time {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Time {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.0.partial_cmp(&other.0).expect("finite time")
    }
}
type HeldKey = (Time, u64);

#[derive(Clone, Copy, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Progress {
    latest_event_time: Option<f64>,
    released_through: Option<f64>,
    late_count: u64,
    pub held: usize,
}

#[derive(Clone, Serialize)]
pub(crate) struct WindowInfo {
    start: f64,
    end: f64,
    count: u64,
    partial: bool,
    #[serde(rename = "sampleRange")]
    sample_range: SampleRange,
    /// In the order they were counted.
    #[serde(rename = "sourceIds", skip_serializing_if = "Option::is_none")]
    source_ids: Option<Vec<String>>,
}

#[derive(Clone, Copy, Serialize)]
struct SampleRange {
    minimum: f64,
    maximum: f64,
}

#[derive(Clone, Copy, Default)]
struct Stats {
    count: u64,
    total: f64,
    correction: f64,
    mean: f64,
    min: f64,
    max: f64,
}
impl Stats {
    fn add(&mut self, value: f64, stat: Stat) -> Result<(), Error> {
        self.count = self.count.checked_add(1).ok_or("windowCountOverflow")?;
        self.min = if self.count == 1 {
            value
        } else {
            self.min.min(value)
        };
        self.max = if self.count == 1 {
            value
        } else {
            self.max.max(value)
        };
        let count = self.count as f64;
        match stat {
            Stat::Mean => {
                let delta = value - self.mean;
                self.mean = if delta.is_finite() {
                    self.mean + delta / count
                } else {
                    self.mean + (value / count - self.mean / count)
                };
            }
            Stat::Sum => {
                let sum = self.total + value;
                self.correction += if self.total.abs() >= value.abs() {
                    (self.total - sum) + value
                } else {
                    (value - sum) + self.total
                };
                self.total = sum;
                if !(sum + self.correction).is_finite() {
                    return Err("windowSumOverflow");
                }
            }
            _ => {}
        }
        Ok(())
    }
    fn value(self, stat: Stat) -> f64 {
        match stat {
            Stat::Mean => self.mean,
            Stat::Sum => self.total + self.correction,
            Stat::Count => self.count as f64,
            Stat::Min => self.min,
            Stat::Max => self.max,
        }
    }
}

#[derive(Clone, Copy, Default)]
struct Scalars {
    progress: Progress,
    order: u64,
    latest_value: Option<f64>,
    cells: usize,
    evicted_through: Option<i64>,
}

// Time is the eviction key. No series in the oldest bucket gets
// preferential treatment when the hard row budget is reached.
type Bucket = BTreeMap<Option<String>, Stats>;

pub(crate) struct Undo(
    StreamState<Scalars, Saved<HeldKey, LineRow>, Saved<String, ()>, Saved<i64, Bucket>>,
);

pub(crate) struct LineStream {
    event: Option<EventTime>,
    aggregate: Option<Aggregate>,
    retain: usize,
    capacity: usize,
    state: StreamState<
        Scalars,
        Tracked<BTreeMap<HeldKey, LineRow>>,
        Tracked<HashSet<String>>,
        Tracked<BTreeMap<i64, Bucket>>,
    >,
}
impl LineStream {
    pub(crate) fn new(
        event: Option<EventTime>,
        aggregate: Option<Aggregate>,
        capacity: Option<usize>,
    ) -> Result<Self, Error> {
        if event.is_some_and(|cfg| !cfg.lateness.is_finite() || cfg.lateness < 0.) {
            return Err("invalidLateness");
        }
        let retain = aggregate
            .and_then(|cfg| cfg.retain)
            .unwrap_or(capacity.unwrap_or(LIMIT));
        if let Some(cfg) = aggregate {
            let hop = cfg.hop.unwrap_or(cfg.size);
            if !cfg.size.is_finite()
                || cfg.size <= 0.
                || hop <= 0.
                || hop > cfg.size
                || (cfg.size / hop).ceil() > MAX_OVERLAP as f64
                || !(1..=LIMIT).contains(&retain)
                || (matches!(cfg.window, Window::Tumbling) && cfg.hop.is_some())
            {
                return Err("invalidAggregation");
            }
        }
        Ok(Self {
            event,
            aggregate,
            capacity: capacity.unwrap_or(LIMIT),
            retain: retain.min(capacity.unwrap_or(LIMIT)),
            state: StreamState {
                held: Tracked::default(),
                held_ids: Tracked::default(),
                windows: Tracked::default(),
                scalars: Scalars::default(),
            },
        })
    }
    pub(crate) fn empty(&self) -> Self {
        Self::new(self.event, self.aggregate, Some(self.capacity)).expect("validated configuration")
    }
    pub(crate) fn progress(&self) -> Progress {
        self.state.scalars.progress
    }
    pub(crate) fn aggregated(&self) -> bool {
        self.aggregate.is_some()
    }
    fn contributors(&self) -> bool {
        self.aggregate.is_some_and(|cfg| cfg.contributors)
    }
    /// Readers can look up single observations, so each ID has to be distinct.
    fn identified(&self) -> bool {
        self.aggregate.is_none() || self.contributors()
    }
    pub(crate) fn checkpoint(&self) -> Undo {
        Undo(self.state.checkpoint())
    }
    pub(crate) fn rollback(&mut self, undo: Undo) {
        self.state.restore(undo.0);
    }
    fn drain(
        &mut self,
        through: f64,
        released: &mut Vec<LineRow>,
        undo: &mut Undo,
        mut seen: Option<&mut HashSet<String>>,
    ) {
        while let Some(&key) = self.state.held.read().keys().next() {
            if key.0 .0 > through {
                break;
            }
            let row = self.state.held.write(&mut undo.0.held, &key, None).unwrap();
            if self.identified() {
                self.state
                    .held_ids
                    .write(&mut undo.0.held_ids, &row.id, None);
                // Rows held before this push can be released between two input rows.
                // Keep their IDs visible to duplicate admission for the rest of the push.
                if key.1 < undo.0.scalars.order {
                    if let Some(ids) = seen.as_deref_mut() {
                        ids.insert(row.id.clone());
                    }
                }
            }
            self.state.scalars.progress.released_through = Some(key.0 .0);
            released.push(row);
        }
    }
    fn push_window(
        &mut self,
        grid: WindowGrid,
        stat: Stat,
        time: f64,
        row: &LineRow,
        undo: &mut Undo,
        mut counted: impl FnMut(i64),
    ) -> Result<(), Error> {
        self.state.scalars.latest_value = Some(
            self.state
                .scalars
                .latest_value
                .map_or(time, |t| t.max(time)),
        );
        for key in grid.owners(time)?.rev() {
            // A late arrival must never recreate a partially forgotten total.
            if self
                .state
                .scalars
                .evicted_through
                .is_some_and(|last| key <= last)
            {
                continue;
            }
            let start = grid.start(key);
            let end = grid.end(key);
            if !(start.is_finite()
                && end.is_finite()
                && start < grid.start(key + 1)
                && start <= time
                && time < end)
            {
                return Err("unrepresentableWindow");
            }
            if self.state.windows.read().len() == self.retain
                && self
                    .state
                    .windows
                    .read()
                    .first_key_value()
                    .is_some_and(|(old, _)| key < *old)
            {
                continue;
            }
            let mut bucket = self
                .state
                .windows
                .read()
                .get(&key)
                .cloned()
                .unwrap_or_default();
            let previous = bucket.len();
            let stats = bucket.entry(row.series.clone()).or_default();
            if let Some(value) = row.y {
                stats.add(value, stat)?;
                counted(key);
            }
            self.state.scalars.cells += bucket.len() - previous;
            self.state
                .windows
                .write(&mut undo.0.windows, &key, Some(bucket));
            while self.state.windows.read().len() > self.retain
                || self.state.scalars.cells > self.capacity
            {
                let oldest = *self.state.windows.read().keys().next().unwrap();
                let removed = self
                    .state
                    .windows
                    .write(&mut undo.0.windows, &oldest, None)
                    .unwrap();
                self.state.scalars.cells -= removed.len();
                self.state.scalars.evicted_through = Some(oldest);
            }
        }
        Ok(())
    }
    pub(crate) fn ingest(
        &mut self,
        input: Vec<LineRow>,
        flush: bool,
        visible: &[LineRow],
        undo: &mut Undo,
    ) -> Result<Vec<LineRow>, Error> {
        let mut released = Vec::new();
        // Raw IDs remain inspectable after emission. Reject a duplicate before it can poison the deferred tail.
        let contributors = self.contributors();
        let mut seen: HashSet<String> = if input.is_empty() {
            HashSet::new()
        } else if contributors {
            let windows = visible.iter().filter_map(|row| row.window.as_ref());
            windows
                .flat_map(|window| window.source_ids.iter().flatten().cloned())
                .collect()
        } else if self.event.is_some() && self.aggregate.is_none() {
            visible.iter().map(|r| r.id.clone()).collect()
        } else {
            HashSet::new()
        };
        for row in input {
            let Some(event) = self.event else {
                if contributors && !seen.insert(row.id.clone()) {
                    return Err("duplicateId");
                }
                released.push(row);
                continue;
            };
            let time = row.x;
            let late = time.is_some_and(|t| {
                self.state
                    .scalars
                    .progress
                    .latest_event_time
                    .is_some_and(|latest| t < latest - event.lateness)
                    || self
                        .state
                        .scalars
                        .progress
                        .released_through
                        .is_some_and(|frontier| t < frontier)
            });
            if late {
                // A repeat is refused even when it would be dropped as late:
                // its first copy is still counted in a drawn window.
                if contributors
                    && (self.state.held_ids.read().contains(&row.id) || seen.contains(&row.id))
                {
                    return Err("duplicateId");
                }
                self.state.scalars.progress.late_count = self
                    .state
                    .scalars
                    .progress
                    .late_count
                    .checked_add(1)
                    .ok_or("lateCountOverflow")?;
                if matches!(event.late_policy, LatePolicy::Drop) {
                    continue;
                }
            }
            if self.identified()
                && (self.state.held_ids.read().contains(&row.id) || !seen.insert(row.id.clone()))
            {
                return Err("duplicateId");
            }
            let Some(time) = time.filter(|_| !late) else {
                released.push(row);
                continue;
            };
            let latest = self
                .state
                .scalars
                .progress
                .latest_event_time
                .map_or(time, |t| t.max(time));
            self.state.scalars.progress.latest_event_time = Some(latest);
            let key = (Time(time), self.state.scalars.order);
            self.state.scalars.order = self
                .state
                .scalars
                .order
                .checked_add(1)
                .ok_or("sequenceOverflow")?;
            if self.identified() {
                self.state
                    .held_ids
                    .write(&mut undo.0.held_ids, &row.id, Some(()));
            }
            self.state.held.write(&mut undo.0.held, &key, Some(row));
            self.drain(
                latest - event.lateness,
                &mut released,
                undo,
                Some(&mut seen),
            );
            if self.state.held.read().len() > LIMIT {
                return Err("tooManyHeldEvents");
            }
        }
        if flush {
            self.drain(f64::INFINITY, &mut released, undo, None);
        }
        self.state.scalars.progress.held = self.state.held.read().len();
        if let Some(cfg) = self.aggregate {
            let grid = WindowGrid::new(cfg);
            let mut arrivals: BTreeMap<(i64, Option<String>), Vec<String>> = BTreeMap::new();
            for row in released.drain(..) {
                if let Some(t) = row.x.filter(|_| row.y.is_some() || row.series.is_some()) {
                    self.push_window(grid, cfg.stat, t, &row, undo, |index| {
                        if contributors {
                            arrivals
                                .entry((index, row.series.clone()))
                                .or_default()
                                .push(row.id.clone());
                        }
                    })?;
                }
            }
            // The frame before this push still names what each window held, so
            // the windows need no list of their own to keep or to roll back.
            let earlier: BTreeMap<&str, &Vec<String>> = if contributors {
                let windows = visible
                    .iter()
                    .filter_map(|row| Some((row, row.window.as_ref()?)));
                windows
                    .filter_map(|(row, window)| {
                        Some((row.id.as_str(), window.source_ids.as_ref()?))
                    })
                    .collect()
            } else {
                BTreeMap::new()
            };
            let mut published = 0;
            for (&index, bucket) in self.state.windows.read() {
                for (series, stats) in bucket {
                    let start = grid.start(index);
                    let end = grid.end(index);
                    let id = match series {
                        Some(name) => format!("window:{start}:{name}"),
                        None => format!("window:{start}"),
                    };
                    let source_ids = contributors.then(|| {
                        let mut ids = earlier
                            .get(id.as_str())
                            .map_or_else(Vec::new, |ids| ids.to_vec());
                        ids.append(
                            &mut arrivals
                                .remove(&(index, series.clone()))
                                .unwrap_or_default(),
                        );
                        ids
                    });
                    published += source_ids.as_ref().map_or(0, Vec::len);
                    if published > LIMIT {
                        return Err("tooManyContributors");
                    }
                    released.push(LineRow {
                        series: series.clone(),
                        id,
                        x: Some(start + (end - start) / 2.),
                        y: (stats.count > 0).then(|| stats.value(cfg.stat)),
                        lower_bounds: None,
                        upper_bounds: None,
                        window: (stats.count > 0).then_some(WindowInfo {
                            start,
                            end,
                            count: stats.count,
                            partial: self.state.scalars.latest_value.is_some_and(|t| t < end),
                            sample_range: SampleRange {
                                minimum: stats.min,
                                maximum: stats.max,
                            },
                            source_ids,
                        }),
                    });
                }
            }
        }
        Ok(released)
    }
}
