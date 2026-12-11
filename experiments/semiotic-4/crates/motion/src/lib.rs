//! Stateful, deterministic presentation plan. Geometry and semantic ingestion stay in the chart owners.
//! Absolute monotonic timestamps are supplied by the host, including in native replays.
mod abi;
mod config;
mod geometry;
mod policy;

use config::*;
use geometry::*;
use policy::{age_opacity, freshness, Rank, Status};
use semiotic_chart_core::object::{object, objects};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};

pub const MAX_INPUT_BYTES: usize = 32 * 1024 * 1024;
pub type Error = &'static str;

#[derive(Deserialize)]
#[serde(
    tag = "op",
    rename_all = "lowercase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Command {
    Open {
        animation: Animation,
        now: f64,
        #[serde(deserialize_with = "objects")]
        marks: Vec<Mark>,
        #[serde(default)]
        reduced: bool,
        #[serde(default, deserialize_with = "supplied")]
        source_at: Option<f64>,
    },
    Reset {
        now: f64,
        #[serde(deserialize_with = "objects")]
        marks: Vec<Mark>,
        #[serde(default, deserialize_with = "supplied")]
        reduced: Option<bool>,
        #[serde(default, deserialize_with = "supplied")]
        source_at: Option<f64>,
    },
    Commit {
        now: f64,
        #[serde(deserialize_with = "objects")]
        marks: Vec<Mark>,
        #[serde(default, deserialize_with = "supplied")]
        reduced: Option<bool>,
        #[serde(default = "yes")]
        source_changed: bool,
        #[serde(default, deserialize_with = "supplied")]
        source_at: Option<f64>,
    },
    Patch {
        now: f64,
        #[serde(deserialize_with = "objects")]
        upsert: Vec<Mark>,
        remove: Vec<String>,
        #[serde(default, deserialize_with = "supplied")]
        reduced: Option<bool>,
        #[serde(default, deserialize_with = "supplied")]
        source_at: Option<f64>,
        #[serde(default = "yes")]
        source_changed: bool,
    },
    Sample {
        now: f64,
        #[serde(default, deserialize_with = "supplied")]
        reduced: Option<bool>,
    },
}
fn supplied<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

fn yes() -> bool {
    true
}
fn validate_time(now: f64, previous: f64, source_at: Option<f64>) -> Result<(), Error> {
    if !(previous..=4_503_599_627_370_496.0).contains(&now)
        || source_at.is_some_and(|t| !(0.0..=now).contains(&t))
    {
        Err("invalidMotionClock")
    } else {
        Ok(())
    }
}
fn validate_marks(marks: &[Mark]) -> Result<(), Error> {
    if marks.len() > MAX_MARKS {
        return Err("tooManyMotionMarks");
    }
    let mut ids = HashSet::with_capacity(marks.len());
    let mut vertices = 0;
    for mark in marks {
        if !mark.validate() {
            return Err("invalidMotionMark");
        }
        if !ids.insert(mark.id.as_str()) {
            return Err("duplicateMotionId");
        }
        vertices += mark.path.len();
        if vertices > 262144 {
            return Err("tooManyMotionVertices");
        }
    }
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Change {
    Added,
    Updated,
    Removed,
}

#[derive(Default, Clone, Copy, Serialize)]
struct Counts {
    added: usize,
    updated: usize,
    removed: usize,
}

/// How a transition ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Reason {
    /// Every mark reached its committed state.
    Done,
    /// Motion was cut before the marks landed: a replay, a reset after a
    /// pause, or a reader who asked for reduced motion.
    Interrupted,
}

/// A transition began, or the chart came to rest. `entrance` says the whole
/// drawing arrived: first data, a replay, or a replacement that kept no mark.
#[derive(Clone, Copy, Serialize)]
#[serde(tag = "event", rename_all = "lowercase")]
enum TransitionEvent {
    Start { entrance: bool },
    End { reason: Reason, entrance: bool },
}

#[derive(Serialize)]
struct Effect {
    id: String,
    kind: Kind,
    #[serde(flatten)]
    pose: Pose,
    highlight: f64,
    attention: Option<Attention>,
    #[serde(rename = "dataState")]
    data_state: Option<DataState>,
    change: Option<Change>,
    previous: Option<Point>,
    exiting: bool,
}

#[derive(Serialize)]
struct TrailOutput {
    id: String,
    points: Vec<Point>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    marks: Vec<Effect>,
    trails: Vec<TrailOutput>,
    particles: Vec<Particle>,
    stale: bool,
    status: Status,
    opacity: f64,
    changes: Counts,
    next_ms: Option<f64>,
    texture: Option<f64>,
    /// Present only on the frame where a transition starts or ends.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    transitions: Vec<TransitionEvent>,
}

struct Track {
    target: Mark,
    born: f64,
    rank_age: Rank,
    tween: Option<Tween>,
    pulse_at: Option<f64>,
    change: Option<Change>,
    previous: Option<Point>,
    exiting: bool,
    route: Option<Route>,
}
impl Track {
    fn pose(&self, now: f64) -> Pose {
        self.tween.map_or_else(
            || {
                let mut pose = self.target.pose();
                if self.exiting {
                    pose.opacity = if self.change.is_some() { 0.4 } else { 0.0 };
                }
                pose
            },
            |t| t.at(now),
        )
    }
    fn attention(&self, config: &Config) -> Option<Attention> {
        let h = config.highlight.as_ref()?;
        if self.exiting || !matches!(h.when, Trigger::Attention) {
            return None;
        }
        if self.target.attention.is_some() {
            return self.target.attention;
        }
        let value = self.target.value?;
        if h.critical_above.is_some_and(|c| value >= c) {
            Some(Attention::Critical)
        } else if h.warning_above.is_some_and(|w| value >= w) {
            Some(Attention::Warning)
        } else {
            None
        }
    }
    fn has_effect(&self, config: &Config) -> bool {
        self.tween.is_some()
            || self.pulse_at.is_some()
            || self.change.is_some()
            || self.attention(config).is_some()
            || (!self.exiting
                && (config.age.is_some() || self.target.data_state != DataState::Settled))
    }
}

#[derive(PartialEq, Eq, PartialOrd, Ord, Hash, Clone)]
enum TrailKey {
    Mark(String),
    Group(String),
    Series,
}
impl TrailKey {
    fn from(mark: &Mark, by: TrailBy) -> Option<Self> {
        if mark.kind == Kind::Path {
            return None;
        }
        Some(match by {
            TrailBy::Id => Self::Mark(mark.id.clone()),
            TrailBy::Series => Self::Series,
            TrailBy::Group => mark
                .group
                .as_ref()
                .map_or_else(|| Self::Mark(mark.id.clone()), |g| Self::Group(g.clone())),
        })
    }
}
struct TrailHistory {
    anchor: String,
    points: VecDeque<Point>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Update {
    Open,
    Reset,
    Data,
    Layout,
}

#[derive(Clone, Copy)]
struct Event {
    mode: Update,
    now: f64,
    source_at: Option<f64>,
    transition: Option<Transition>,
}

/// A mark whose tween an update created, waiting for its place in the schedule.
struct Planned {
    id: String,
    /// The mark's own coordinates, which a stagger sorts by.
    at: Point,
    /// Its middle, which a front reaches.
    center: Point,
    travel: f64,
    path: bool,
    /// The mark has no entrance of its own and is held out of sight until its turn.
    appear: bool,
}

struct Owner {
    config: Config,
    areas: usize,
    vertices: usize,
    exits: BTreeSet<String>,
    cues: BTreeSet<String>,
    now: f64,
    origin: f64,
    last_data: f64,
    reduced: bool,
    marks: HashMap<String, Track>,
    active: BTreeSet<String>,
    routes: BTreeSet<String>,
    trails: BTreeMap<TrailKey, TrailHistory>,
    counts: Counts,
    /// The transition in progress, and whether it is an entrance.
    run: Option<bool>,
    /// When the last mark of the transition in progress lands.
    run_until: f64,
    /// The update being applied brings the whole drawing in.
    arriving: bool,
    /// The end of a transition a replay cut short, for the next frame to report.
    carried: Option<TransitionEvent>,
}

impl Owner {
    fn new(config: Config, now: f64, reduced: bool) -> Self {
        Self {
            config,
            areas: 0,
            vertices: 0,
            exits: BTreeSet::new(),
            cues: BTreeSet::new(),
            now,
            origin: now,
            last_data: now,
            reduced,
            marks: HashMap::new(),
            active: BTreeSet::new(),
            routes: BTreeSet::new(),
            trails: BTreeMap::new(),
            counts: Counts::default(),
            run: None,
            run_until: now,
            arriving: false,
            carried: None,
        }
    }

    fn preference(&mut self, reduced: Option<bool>) {
        if let Some(reduced) = reduced {
            if reduced && !self.reduced {
                // Once snapped, preference changes cannot resurrect an old transition.
                for id in &self.active {
                    if let Some(track) = self.marks.get_mut(id) {
                        track.tween = None;
                        track.pulse_at = None;
                    }
                }
            }
            self.reduced = reduced;
        }
    }

    fn record_trail(&mut self, mark: &Mark, prior: Option<Point>, config: Trail) {
        let Some(key) = TrailKey::from(mark, config.by) else {
            return;
        };
        if !self.trails.contains_key(&key) && self.trails.len() >= 256 {
            return;
        }
        let h = self.trails.entry(key).or_insert_with(|| TrailHistory {
            anchor: mark.id.clone(),
            points: VecDeque::new(),
        });
        h.anchor.clone_from(&mark.id);
        if h.points.is_empty() {
            if let Some(p) = prior {
                h.points.push_back(p);
            }
        }
        let point = [mark.x, mark.y];
        if h.points.back() != Some(&point) {
            if h.points.len() == config.length {
                h.points.pop_front();
            }
            h.points.push_back(point);
        }
    }

    fn retain_valid_trails(&mut self, input: &[Mark], old: &HashMap<String, Track>, layout: bool) {
        let Some(trail) = self.config.trail else {
            return;
        };
        if self.trails.is_empty() {
            return;
        }
        let mut anchors = HashMap::new();
        for mark in input {
            let Some(key) = TrailKey::from(mark, trail.by) else {
                continue;
            };
            if old.get(&mark.id).is_some_and(|p| {
                (layout || !mark.semantic_change(&p.target))
                    && (p.target.x != mark.x || p.target.y != mark.y)
            }) {
                // Entirely new chart-space coordinates invalidate the older samples.
                self.trails.remove(&key);
            }
            anchors.insert(key, &mark.id);
        }
        self.trails.retain(|key, history| {
            if let Some(anchor) = anchors.get(key) {
                history.anchor.clone_from(anchor);
                true
            } else {
                false
            }
        });
    }

    fn update(
        &mut self,
        mut input: Vec<Mark>,
        now: f64,
        reduced: Option<bool>,
        source_at: Option<f64>,
        mode: Update,
    ) -> Frame {
        self.preference(reduced);
        self.config.apply_data_states(&mut input);
        let data = mode == Update::Data;
        let layout = mode == Update::Layout;
        let reset = mode == Update::Reset;
        if !layout {
            self.last_data = if data {
                self.last_data.max(source_at.unwrap_or(now))
            } else {
                source_at.unwrap_or(now)
            };
            self.counts = Counts::default();
        }
        if reset {
            self.trails.clear();
            // Keep previous targets long enough to preserve the age of unchanged
            // observations when the host coalesced updates while paused.
            self.origin = now;
        }
        let mut old = std::mem::take(&mut self.marks);
        self.marks = HashMap::with_capacity(input.len());
        self.routes.clear();
        self.active.clear();
        self.areas = input.iter().filter(|m| self.config.textured(m)).count();
        self.vertices = input.iter().map(|m| m.path.len()).sum();
        self.exits.clear();
        self.cues.clear();
        self.retain_valid_trails(&input, &old, layout);
        let transition = self
            .config
            .transition
            .filter(|t| !self.reduced && !reset && (t.duration_ms > 0 || t.planned));
        let mut scheduled = Vec::new();
        let event = Event {
            mode,
            now,
            source_at,
            transition,
        };
        let arrivals = input.len();
        let total = arrivals.saturating_sub(1);
        self.arriving = arrivals > 0
            && (mode == Update::Open
                || (data
                    && input
                        .iter()
                        .all(|m| old.get(&m.id).is_none_or(|p| p.exiting))));
        for (index, mark) in input.into_iter().enumerate() {
            let prior = old.remove(&mark.id);
            let rank_age = Rank {
                rows: (total - index) as u32,
                oldest: total as u32,
            };
            self.upsert(mark, prior, rank_age, &event, &mut scheduled);
        }
        self.retire(old, now, transition, mode);
        self.schedule(scheduled, &event);
        self.sample(now, None)
    }

    fn upsert(
        &mut self,
        mark: Mark,
        prior: Option<Track>,
        rank_age: Rank,
        event: &Event,
        scheduled: &mut Vec<Planned>,
    ) {
        let Event {
            mode,
            now,
            source_at,
            transition,
        } = *event;
        let data = mode == Update::Data;
        let layout = mode == Update::Layout;
        let entering = prior.as_ref().is_none_or(|p| p.exiting);
        let changed = prior
            .as_ref()
            .is_some_and(|p| mark.semantic_change(&p.target));
        let geometry_changed = prior
            .as_ref()
            .is_some_and(|p| mark.pose() != p.target.pose() || mark.kind != p.target.kind);
        let cue = if data && entering {
            self.counts.added += 1;
            Some(Change::Added)
        } else if data && changed {
            self.counts.updated += 1;
            Some(Change::Updated)
        } else if layout {
            prior
                .as_ref()
                .and_then(|p| p.change)
                .filter(|c| *c != Change::Removed)
        } else {
            None
        };
        let previous = if cue == Some(Change::Updated) && !layout {
            prior
                .as_ref()
                .map(|p| [p.target.x, p.target.y])
                .filter(|p| *p != [mark.x, mark.y])
        } else if layout && !geometry_changed {
            prior.as_ref().and_then(|p| p.previous)
        } else {
            None
        };
        let reset = mode == Update::Reset;
        if let Some(trail) = self.config.trail {
            // A stable ID traces its own motion. A group also traces successive observations with distinct IDs.
            if !layout && (reset || entering || (changed && data)) {
                self.record_trail(&mark, previous, trail);
            }
        }
        let pose = mark.pose();
        let mut tween = prior
            .as_ref()
            .and_then(|p| p.tween)
            .filter(|t| now < t.end && transition.is_some());
        if let Some(t) = transition {
            if entering || geometry_changed {
                let from = if let Some(p) = prior.as_ref().filter(|p| p.target.kind == mark.kind) {
                    p.pose(now)
                } else if self.arriving && t.front.is_some() && mark.kind == Kind::Path {
                    mark.enter(Enter::Reveal)
                } else {
                    mark.enter(t.enter)
                };
                // A mark with no entrance of its own waits out of sight for
                // the front to reach it, or for the marks before it to leave.
                let appear = from == pose
                    && entering
                    && ((self.arriving && t.front.is_some()) || t.sequence == Sequence::ExitFirst);
                if from != pose || appear {
                    let moving = Tween {
                        start: now + f64::from(t.delay_ms),
                        end: now + f64::from(t.delay_ms) + f64::from(t.duration_ms),
                        from: if appear {
                            Pose {
                                opacity: 0.0,
                                ..pose
                            }
                        } else {
                            from
                        },
                        to: pose,
                        easing: t.easing,
                    };
                    if t.stagger_ms > 0 || t.planned {
                        let path = mark.kind == Kind::Path;
                        scheduled.push(Planned {
                            id: mark.id.clone(),
                            at: [mark.x, mark.y],
                            center: mark.center(),
                            travel: if !t.planned || appear {
                                0.0
                            } else if path && from.reveal != pose.reveal {
                                mark.path_extent()
                            } else {
                                moving.travel()
                            },
                            path,
                            appear,
                        });
                    }
                    tween = Some(moving);
                } else {
                    tween = None;
                }
            }
        }
        let touched = data && (entering || changed);
        let born = if entering || touched || (reset && changed) {
            source_at.unwrap_or(now)
        } else {
            prior.as_ref().map_or(now, |p| p.born)
        };
        let pulse_at = if reset || self.reduced || self.config.highlight.is_none() {
            None
        } else if self
            .config
            .highlight
            .as_ref()
            .is_some_and(|h| match h.when {
                Trigger::Change => touched,
                Trigger::Arrival => data && entering,
                Trigger::Attention => false,
            })
        {
            Some(now)
        } else {
            prior.as_ref().and_then(|p| p.pulse_at)
        };
        let route = if self.config.flow.as_ref().is_some_and(|f| f.opacity > 0.0) {
            match prior {
                Some(p) if p.target.path == mark.path && p.target.path_curve == mark.path_curve => {
                    p.route
                }
                _ => Route::new(&mark),
            }
        } else {
            None
        };
        let id = mark.id.clone();
        if route.is_some() {
            self.routes.insert(id.clone());
        }
        let track = Track {
            target: mark,
            born,
            rank_age,
            tween,
            pulse_at,
            change: cue.filter(|_| self.config.changes),
            previous: previous.filter(|_| self.config.changes),
            exiting: false,
            route,
        };
        if track.change.is_some() {
            self.cues.insert(id.clone());
        }
        if track.has_effect(&self.config) {
            self.active.insert(id.clone());
        }
        self.marks.insert(id, track);
    }

    // A sparse change never guesses the ordering of an unseen mark. Channels depending on
    // the order or on connected histories use the ordinary full commit instead.
    fn validate_patch(
        &self,
        upsert: &[Mark],
        remove: &[String],
        source_changed: bool,
    ) -> Result<(), Error> {
        if !source_changed
            || self.config.trail.is_some()
            || self
                .config
                .age
                .is_some_and(|a| matches!(a.basis, Basis::Rank))
            || self
                .config
                .transition
                .is_some_and(|t| t.stagger_ms > 0 || t.front.is_some())
        {
            return Err("motionPatchRequiresOrderedCommit");
        }
        validate_marks(upsert)?;
        if remove.len() > MAX_MARKS {
            return Err("tooManyMotionMarks");
        }
        let mut ids: HashSet<&str> = upsert.iter().map(|m| m.id.as_str()).collect();
        let mut count = self.marks.len() - self.exits.len();
        let mut vertices = self.vertices;
        for id in remove {
            if !ids.insert(id.as_str()) {
                return Err("duplicateMotionId");
            }
            let track = self
                .marks
                .get(id)
                .filter(|p| !p.exiting)
                .ok_or("unknownMotionId")?;
            count -= 1;
            vertices -= track.target.path.len();
        }
        for mark in upsert {
            if let Some(p) = self.marks.get(&mark.id).filter(|p| !p.exiting) {
                vertices -= p.target.path.len();
            } else {
                count += 1;
            }
            vertices += mark.path.len();
        }
        if count > MAX_MARKS {
            return Err("tooManyMotionMarks");
        }
        if vertices > 262144 {
            return Err("tooManyMotionVertices");
        }
        Ok(())
    }

    fn patch(
        &mut self,
        mut upsert: Vec<Mark>,
        remove: Vec<String>,
        now: f64,
        reduced: Option<bool>,
        source_at: Option<f64>,
    ) -> Frame {
        self.preference(reduced);
        self.config.apply_data_states(&mut upsert);
        self.last_data = self.last_data.max(source_at.unwrap_or(now));
        self.counts = Counts::default();
        for id in std::mem::take(&mut self.cues) {
            if let Some(p) = self.marks.get_mut(&id) {
                p.change = None;
                p.previous = None;
                if !p.has_effect(&self.config) {
                    self.active.remove(&id);
                }
            }
        }
        let mut retired = HashMap::new();
        for id in std::mem::take(&mut self.exits) {
            self.active.remove(&id);
            retired.insert(id.clone(), self.marks.remove(&id).expect("retained exit"));
        }
        for id in remove {
            let p = self.unlink(&id).expect("validated remove");
            retired.insert(id, p);
        }
        let transition = self
            .config
            .transition
            .filter(|t| !self.reduced && (t.duration_ms > 0 || t.planned));
        let event = Event {
            mode: Update::Data,
            now,
            source_at,
            transition,
        };
        self.arriving = self.marks.is_empty() && !upsert.is_empty();
        let mut scheduled = Vec::new();
        for mark in upsert {
            let prior = self.unlink(&mark.id).or_else(|| retired.remove(&mark.id));
            self.vertices += mark.path.len();
            self.areas += usize::from(self.config.textured(&mark));
            self.upsert(mark, prior, Rank::default(), &event, &mut scheduled);
        }
        self.retire(retired, now, transition, Update::Data);
        self.schedule(scheduled, &event);
        self.sample(now, None)
    }

    fn unlink(&mut self, id: &str) -> Option<Track> {
        let p = self.marks.remove(id)?;
        self.routes.remove(id);
        self.active.remove(id);
        self.vertices -= p.target.path.len();
        self.areas -= usize::from(self.config.textured(&p.target));
        Some(p)
    }

    /// Give each tween an update created its start, duration and curve.
    fn schedule(&mut self, mut scheduled: Vec<Planned>, event: &Event) {
        let Some(t) = event.transition else {
            return;
        };
        let by_order = |scheduled: &mut Vec<Planned>, of: fn(&Planned) -> Point| match t.order {
            Order::X => scheduled.sort_by(|a, b| of(a)[0].total_cmp(&of(b)[0])),
            Order::Y => scheduled.sort_by(|a, b| of(a)[1].total_cmp(&of(b)[1])),
            Order::Input => {}
        };
        if !t.planned {
            by_order(&mut scheduled, |p| p.at);
            for (rank, planned) in scheduled.into_iter().enumerate() {
                if let Some(tw) = self
                    .marks
                    .get_mut(&planned.id)
                    .and_then(|p| p.tween.as_mut())
                {
                    let delay = (rank as f64 * f64::from(t.stagger_ms)).min(60_000.0);
                    tw.start += delay;
                    tw.end += delay;
                }
            }
            return;
        }
        let now = event.now;
        // An update may retarget a surviving mark while an earlier exit is still running.
        let lead = if t.sequence == Sequence::ExitFirst {
            self.exits
                .iter()
                .filter_map(|id| self.marks.get(id)?.tween)
                .map(|tween| tween.end - now)
                .fold(0.0, f64::max)
        } else {
            0.0
        };
        let travel = self.config.travel.as_ref();
        let farthest = scheduled.iter().map(|p| p.travel).fold(0.0, f64::max);
        let shared = travel
            .filter(|scale| scale.per == TravelPer::Update)
            .map_or(f64::from(t.duration_ms), |scale| scale.duration(farthest));
        let front = t.front.filter(|_| self.arriving);
        if front.is_some() {
            by_order(&mut scheduled, |p| p.center);
        } else if t.stagger_ms > 0 {
            by_order(&mut scheduled, |p| p.at);
        }
        let axis = match t.order {
            Order::X => Some(0),
            Order::Y => Some(1),
            Order::Input => None,
        };
        let (low, high) = axis.map_or((0.0, 0.0), |axis| {
            scheduled
                .iter()
                .filter(|p| !p.path)
                .fold((f64::INFINITY, f64::NEG_INFINITY), |(low, high), p| {
                    (low.min(p.center[axis]), high.max(p.center[axis]))
                })
        });
        let last = scheduled.len().saturating_sub(1);
        for (rank, planned) in scheduled.into_iter().enumerate() {
            let own = self.config.timing(&planned.id);
            let Some(track) = self.marks.get_mut(&planned.id) else {
                continue;
            };
            let Some(tw) = track.tween.as_mut() else {
                continue;
            };
            let mut delay = f64::from(t.delay_ms);
            let mut duration = travel
                .filter(|scale| scale.per == TravelPer::Mark)
                .map_or(shared, |scale| scale.duration(planned.travel));
            let mut easing = t.easing;
            if let Some(front) = front {
                let crossing = front.duration_ms.map_or(shared, f64::from);
                if planned.path {
                    // The front itself uncovers a line.
                    duration = crossing;
                    easing = front.easing;
                } else {
                    let place = match axis {
                        Some(axis) if high > low => (planned.center[axis] - low) / (high - low),
                        Some(_) => 0.0,
                        None if last > 0 => rank as f64 / last as f64,
                        None => 0.0,
                    };
                    let reached = front.easing.reaches(place) * crossing;
                    delay += reached;
                    duration = f64::from(front.mark_duration_ms);
                }
            } else if t.stagger_ms > 0 {
                delay += rank as f64 * f64::from(t.stagger_ms);
            }
            if let Some(own) = own {
                if let Some(own_delay) = own.delay_ms {
                    delay = f64::from(own_delay);
                }
                duration = own.duration_ms.map_or(duration, f64::from);
                easing = own.easing.unwrap_or(easing);
            }
            let start = now + lead + delay.min(60_000.0);
            if !planned.appear {
                tw.start = start;
                tw.end = start + duration;
                tw.easing = easing;
            } else if start > now {
                tw.start = start;
                tw.end = start;
            } else {
                // Nothing to wait for: the mark is simply there, as it is without a schedule.
                track.tween = None;
            }
        }
    }

    fn retire(
        &mut self,
        old: HashMap<String, Track>,
        now: f64,
        transition: Option<Transition>,
        mode: Update,
    ) {
        // Deterministic admission of at most 1024 removed marks, including a previously interrupted exit.
        if mode != Update::Data {
            return;
        }
        self.counts.removed = old.values().filter(|p| !p.exiting).count();
        if transition.is_none() && !self.config.changes {
            return;
        }
        let mut removed: Vec<_> = old
            .into_iter()
            .filter(|(_, p)| {
                !p.exiting || p.change.is_some() || p.tween.is_some_and(|t| now < t.end)
            })
            .collect();
        if removed.len() > 1024 {
            removed.select_nth_unstable_by(1024, |a, b| {
                a.1.exiting.cmp(&b.1.exiting).then_with(|| a.0.cmp(&b.0))
            });
            removed.truncate(1024);
        }
        for (id, mut p) in removed {
            let from = p.pose(now);
            let last_change = p.change;
            let keep_ghost = !p.exiting && self.config.changes;
            p.change = keep_ghost.then_some(Change::Removed);
            p.previous = None;
            if !p.exiting || last_change.is_some() {
                p.tween = transition.and_then(|t| {
                    let mut to = p.target.exit(from, t.exit);
                    // Changes keep a stationary, readable outline of the departed geometry.
                    if keep_ghost {
                        if matches!(t.exit, Exit::None) {
                            return None;
                        }
                        to = p.target.pose();
                        to.opacity = 0.4;
                    } else if p.exiting {
                        to.opacity = 0.0;
                    }
                    (from != to).then_some(Tween {
                        start: now,
                        end: now + f64::from(t.duration_ms),
                        from,
                        to,
                        easing: t.easing,
                    })
                });
            }
            if p.tween.is_none_or(|t| now >= t.end) && !keep_ghost {
                continue;
            }
            self.exits.insert(id.clone());
            p.exiting = true;
            p.pulse_at = None;
            p.route = None;
            p.target.path.clear();
            self.active.insert(id.clone());
            self.marks.insert(id, p);
        }
    }

    fn sample(&mut self, now: f64, reduced: Option<bool>) -> Frame {
        self.preference(reduced);
        self.now = now;
        let mut deadline = Deadline::default();
        let mut marks = Vec::new();
        let mut moving = false;
        let mut landing = now;
        self.active.retain(|id| {
            let track = self.marks.get_mut(id).expect("active mark");
            let mut pose = track.pose(now);
            if let Some(t) = track.tween {
                if now >= t.end {
                    track.tween = None;
                } else {
                    landing = landing.max(t.end);
                    moving = true;
                    deadline.wake((t.start - now).max(0.0));
                }
            }
            if track.exiting && track.tween.is_none() {
                if track.change.is_none() {
                    self.marks.remove(id);
                    self.exits.remove(id);
                    return false;
                }
                pose = track.pose(now);
            }
            let attention = track.attention(&self.config);
            let mut highlight = match attention {
                Some(Attention::Warning) => 0.55,
                Some(Attention::Critical) => 1.0,
                None => 0.0,
            };
            if let (Some(start), Some(h)) = (track.pulse_at, self.config.highlight.as_ref()) {
                let t = (now - start) / f64::from(h.duration_ms);
                if t >= 1.0 {
                    track.pulse_at = None;
                } else {
                    highlight = 1.0 - t;
                    deadline.wake(0.0);
                }
            }
            if let Some(age) = self.config.age.filter(|_| !track.exiting) {
                pose.opacity *= age_opacity(
                    age,
                    now,
                    track.born,
                    track.rank_age,
                    self.reduced,
                    &mut deadline,
                );
            }
            let data_state =
                (track.target.data_state != DataState::Settled).then_some(track.target.data_state);
            if data_state.is_some()
                || pose != track.target.pose()
                || track.change.is_some()
                || highlight > 0.0
                || track.exiting
            {
                marks.push(Effect {
                    id: id.clone(),
                    kind: track.target.kind,
                    pose,
                    highlight,
                    attention,
                    data_state,
                    change: track.change,
                    previous: track.previous,
                    exiting: track.exiting,
                });
            }
            track.has_effect(&self.config)
        });
        let trails = self
            .trails
            .values()
            .filter(|t| t.points.len() > 1)
            .map(|t| TrailOutput {
                id: t.anchor.clone(),
                points: t.points.iter().copied().collect(),
            })
            .collect();
        let mut particles = Vec::new();
        if let Some(flow) = self.config.flow.as_ref().filter(|f| f.opacity > 0.0) {
            for id in &self.routes {
                let track = &self.marks[id];
                track.route.as_ref().expect("active route").sample(
                    &track.target,
                    flow,
                    now - self.origin,
                    self.reduced,
                    &mut particles,
                    &mut deadline,
                );
                if particles.len() == 1024 {
                    break;
                }
            }
        }
        let (status, opacity) = freshness(self.config.stale, now - self.last_data, &mut deadline);
        let texture = self.config.texture.filter(|_| self.areas > 0).map(|t| {
            if self.reduced || t.amount == 0.0 {
                return t.amount;
            }
            deadline.wake(0.0);
            let phase = (now - self.origin) % f64::from(t.period_ms) / f64::from(t.period_ms);
            t.amount * (0.5 + 0.5 * (phase * std::f64::consts::TAU).cos())
        });
        // A new update while marks are still moving extends the transition.
        // It ends once every mark has landed, or when its motion is cut.
        let mut transitions = Vec::from_iter(self.carried.take());
        // A commit may arrive after the previous deadline but before the host samples it.
        if now >= self.run_until {
            if let Some(entrance) = self.run.take() {
                transitions.push(TransitionEvent::End {
                    reason: Reason::Done,
                    entrance,
                });
            }
        }
        match (self.run, moving) {
            (None, true) => {
                self.run = Some(self.arriving);
                transitions.push(TransitionEvent::Start {
                    entrance: self.arriving,
                });
            }
            (Some(entrance), false) => {
                self.run = None;
                transitions.push(TransitionEvent::End {
                    reason: Reason::Interrupted,
                    entrance,
                });
            }
            _ => {}
        }
        if moving {
            self.run_until = landing;
        }
        self.arriving = false;
        Frame {
            texture,
            marks,
            trails,
            particles,
            stale: status.is_stale(),
            status,
            opacity,
            changes: self.counts,
            next_ms: deadline.get(),
            transitions,
        }
    }
}

#[derive(Default)]
pub struct Motion {
    owner: Option<Owner>,
}
impl Motion {
    pub fn command(&mut self, bytes: &[u8]) -> Result<Frame, Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("motionInputTooLarge");
        }
        let mut de = serde_json::Deserializer::from_slice(bytes);
        let cmd = object(&mut de).map_err(|_| "invalidMotionCommand")?;
        de.end().map_err(|_| "invalidMotionCommand")?;
        match cmd {
            Command::Open {
                animation,
                now,
                marks,
                reduced,
                source_at,
            } => {
                let config = animation.resolve()?;
                validate_time(now, 0.0, source_at)?;
                validate_marks(&marks)?;
                let mut next = Owner::new(config, now, reduced);
                // Opening again replays the entrance and cuts whatever was moving.
                next.carried = self.owner.as_ref().and_then(|o| {
                    o.run.map(|entrance| TransitionEvent::End {
                        reason: if now >= o.run_until {
                            Reason::Done
                        } else {
                            Reason::Interrupted
                        },
                        entrance,
                    })
                });
                let frame = next.update(marks, now, Some(reduced), source_at, Update::Open);
                self.owner = Some(next);
                Ok(frame)
            }
            cmd => {
                let owner = self.owner.as_mut().ok_or("motionNotOpen")?;
                match cmd {
                    Command::Sample { now, reduced } => {
                        validate_time(now, owner.now, None)?;
                        Ok(owner.sample(now, reduced))
                    }
                    Command::Commit {
                        now,
                        marks,
                        reduced,
                        source_at,
                        source_changed,
                    } => {
                        validate_time(now, owner.now, source_at)?;
                        validate_marks(&marks)?;
                        Ok(owner.update(
                            marks,
                            now,
                            reduced,
                            source_at,
                            if source_changed {
                                Update::Data
                            } else {
                                Update::Layout
                            },
                        ))
                    }
                    Command::Patch {
                        now,
                        upsert,
                        remove,
                        source_at,
                        reduced,
                        source_changed,
                    } => {
                        validate_time(now, owner.now, source_at)?;
                        owner.validate_patch(&upsert, &remove, source_changed)?;
                        Ok(owner.patch(upsert, remove, now, reduced, source_at))
                    }
                    Command::Reset {
                        now,
                        marks,
                        reduced,
                        source_at,
                    } => {
                        validate_time(now, owner.now, source_at)?;
                        validate_marks(&marks)?;
                        Ok(owner.update(marks, now, reduced, source_at, Update::Reset))
                    }
                    Command::Open { .. } => unreachable!(),
                }
            }
        }
    }
}
