//! Optional event-time ingestion for the ordinary line owner. The grace queue
//! and window statistics survive pushes. Journal only the entries a batch touches.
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
}

#[derive(Clone, Copy, PartialEq, PartialOrd)]
struct Time(f64);
impl Eq for Time {}
impl Ord for Time {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.partial_cmp(other).expect("finite time")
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

#[derive(Clone, Copy, Serialize)]
pub(crate) struct WindowInfo {
    start: f64,
    end: f64,
    count: u64,
    partial: bool,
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

pub(crate) struct Undo {
    progress: Progress,
    order: u64,
    latest_value: Option<f64>,
    held: BTreeMap<HeldKey, Option<LineRow>>,
    windows: BTreeMap<Time, Option<Stats>>,
}
pub(crate) struct LineStream {
    event: Option<EventTime>,
    aggregate: Option<Aggregate>,
    retain: usize,
    held: BTreeMap<HeldKey, LineRow>,
    held_ids: HashSet<String>,
    order: u64,
    progress: Progress,
    windows: BTreeMap<Time, Stats>,
    latest_value: Option<f64>,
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
                || (cfg.size / hop).ceil() > 1_000.
                || !(1..=LIMIT).contains(&retain)
                || (matches!(cfg.window, Window::Tumbling) && cfg.hop.is_some())
            {
                return Err("invalidAggregation");
            }
        }
        Ok(Self {
            event,
            aggregate,
            retain: retain.min(capacity.unwrap_or(LIMIT)),
            held: BTreeMap::new(),
            held_ids: HashSet::new(),
            order: 0,
            progress: Progress::default(),
            windows: BTreeMap::new(),
            latest_value: None,
        })
    }
    pub(crate) fn empty(&self) -> Self {
        Self::new(self.event, self.aggregate, Some(self.retain)).expect("validated configuration")
    }
    pub(crate) fn progress(&self) -> Progress {
        self.progress
    }
    pub(crate) fn aggregated(&self) -> bool {
        self.aggregate.is_some()
    }
    pub(crate) fn rollback(&mut self, undo: Undo) {
        self.progress = undo.progress;
        self.order = undo.order;
        self.latest_value = undo.latest_value;
        for key in undo.held.keys() {
            if let Some(row) = self.held.remove(key) {
                self.held_ids.remove(&row.id);
            }
        }
        for (key, row) in undo.held {
            if let Some(row) = row {
                self.held_ids.insert(row.id.clone());
                self.held.insert(key, row);
            }
        }
        for (key, value) in undo.windows {
            if let Some(v) = value {
                self.windows.insert(key, v);
            } else {
                self.windows.remove(&key);
            }
        }
    }
    fn drain(&mut self, through: f64, released: &mut Vec<LineRow>, undo: &mut Undo) {
        while self
            .held
            .first_key_value()
            .is_some_and(|(key, _)| key.0 .0 <= through)
        {
            let (key, row) = self.held.pop_first().unwrap();
            undo.held.entry(key).or_insert_with(|| Some(row.clone()));
            self.held_ids.remove(&row.id);
            self.progress.released_through = Some(key.0 .0);
            released.push(row);
        }
    }
    fn push_window(
        &mut self,
        cfg: Aggregate,
        time: f64,
        value: f64,
        undo: &mut Undo,
    ) -> Result<(), Error> {
        self.latest_value = Some(self.latest_value.map_or(time, |t| t.max(time)));
        let hop = cfg.hop.unwrap_or(cfg.size);
        let aligned = (time / hop).floor() * hop;
        let mut previous = None;
        for i in 0..(cfg.size / hop).ceil() as usize {
            let start = aligned - i as f64 * hop;
            if previous == Some(start) {
                continue;
            }
            previous = Some(start);
            let end = start + cfg.size;
            if !start.is_finite() || !end.is_finite() || end <= start {
                return Err("unrepresentableWindow");
            }
            if start > time || time >= end {
                continue;
            }
            let key = Time(if start == 0. { 0. } else { start });
            if self.windows.len() == self.retain
                && self
                    .windows
                    .first_key_value()
                    .is_some_and(|(old, _)| key < *old)
            {
                continue;
            }
            undo.windows
                .entry(key)
                .or_insert_with(|| self.windows.get(&key).copied());
            self.windows.entry(key).or_default().add(value, cfg.stat)?;
            if self.windows.len() > self.retain {
                let (old, stats) = self.windows.pop_first().unwrap();
                undo.windows.entry(old).or_insert(Some(stats));
            }
        }
        Ok(())
    }
    pub(crate) fn ingest(
        &mut self,
        input: Vec<LineRow>,
        flush: bool,
        visible: &[LineRow],
    ) -> Result<(Vec<LineRow>, Undo), Error> {
        let mut undo = Undo {
            progress: self.progress,
            order: self.order,
            latest_value: self.latest_value,
            held: BTreeMap::new(),
            windows: BTreeMap::new(),
        };
        let mut released = Vec::new();
        let result = (|| {
            // Raw IDs remain inspectable after emission. Reject a duplicate before it can poison the deferred tail.
            let mut seen: HashSet<String> =
                if !input.is_empty() && self.event.is_some() && self.aggregate.is_none() {
                    visible.iter().map(|r| r.id.clone()).collect()
                } else {
                    HashSet::new()
                };
            for row in input {
                let Some(event) = self.event else {
                    released.push(row);
                    continue;
                };
                let time = row.x;
                let late = time.is_some_and(|t| {
                    self.progress
                        .latest_event_time
                        .is_some_and(|latest| t < latest - event.lateness)
                        || self
                            .progress
                            .released_through
                            .is_some_and(|frontier| t < frontier)
                });
                if late {
                    self.progress.late_count = self
                        .progress
                        .late_count
                        .checked_add(1)
                        .ok_or("lateCountOverflow")?;
                    if matches!(event.late_policy, LatePolicy::Drop) {
                        continue;
                    }
                }
                if self.aggregate.is_none()
                    && (self.held_ids.contains(&row.id) || !seen.insert(row.id.clone()))
                {
                    return Err("duplicateId");
                }
                let Some(time) = time.filter(|_| !late) else {
                    released.push(row);
                    continue;
                };
                let latest = self
                    .progress
                    .latest_event_time
                    .map_or(time, |t| t.max(time));
                self.progress.latest_event_time = Some(latest);
                let key = (Time(time), self.order);
                self.order = self.order.checked_add(1).ok_or("sequenceOverflow")?;
                undo.held.insert(key, None);
                if self.aggregate.is_none() {
                    self.held_ids.insert(row.id.clone());
                }
                self.held.insert(key, row);
                self.drain(latest - event.lateness, &mut released, &mut undo);
                if self.held.len() > LIMIT {
                    return Err("tooManyHeldEvents");
                }
            }
            if flush {
                self.drain(f64::INFINITY, &mut released, &mut undo);
            }
            self.progress.held = self.held.len();
            if let Some(cfg) = self.aggregate {
                for row in released.drain(..) {
                    if let (Some(t), Some(v)) = (row.x, row.y) {
                        self.push_window(cfg, t, v, &mut undo)?;
                    }
                }
                for (start, stats) in &self.windows {
                    let start = start.0;
                    let end = start + cfg.size;
                    released.push(LineRow {
                        id: format!("window:{start}"),
                        x: Some(start + (end - start) / 2.),
                        y: Some(stats.value(cfg.stat)),
                        lower_bounds: None,
                        upper_bounds: None,
                        window: Some(WindowInfo {
                            start,
                            end,
                            count: stats.count,
                            partial: self.latest_value.is_some_and(|t| t < end),
                        }),
                    });
                }
            }
            Ok(())
        })();
        match result {
            Ok(()) => Ok((released, undo)),
            Err(err) => {
                self.rollback(undo);
                Err(err)
            }
        }
    }
}
