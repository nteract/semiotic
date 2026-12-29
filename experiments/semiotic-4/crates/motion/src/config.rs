use crate::geometry::{DataState, Kind, Mark};
use semiotic_chart_core::object::Object;
use serde::{de, Deserialize, Deserializer};
use std::collections::HashMap;
use std::fmt;
use std::marker::PhantomData;

#[derive(Deserialize)]
#[serde(untagged)]
pub enum Switch<T> {
    On(bool),
    Options(Object<T>),
}

impl<T> Default for Switch<T> {
    fn default() -> Self {
        Switch::On(false)
    }
}

impl<T: Default> Switch<T> {
    fn option(self) -> Option<T> {
        match self {
            Self::On(false) => None,
            Self::On(true) => Some(T::default()),
            Self::Options(Object(value)) => Some(value),
        }
    }
}

/// A named curve, or the four control points of a CSS `cubic-bezier`.
#[derive(Clone, Copy, Default, PartialEq)]
pub enum Easing {
    Linear,
    #[default]
    EaseOut,
    EaseInOut,
    Bezier([f64; 4]),
}

impl<'de> Deserialize<'de> for Easing {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        enum Named {
            Linear,
            EaseOut,
            EaseInOut,
        }
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum Wire {
            Named(Named),
            Bezier([f64; 4]),
        }
        Ok(match Wire::deserialize(deserializer)? {
            Wire::Named(Named::Linear) => Self::Linear,
            Wire::Named(Named::EaseOut) => Self::EaseOut,
            Wire::Named(Named::EaseInOut) => Self::EaseInOut,
            Wire::Bezier(points) => Self::Bezier(points),
        })
    }
}

impl Easing {
    /// CSS keeps both x control points inside the unit interval, so the curve
    /// has one value for each progress. The y bound admits overshoot.
    fn valid(self) -> bool {
        match self {
            Self::Bezier([x1, y1, x2, y2]) => {
                (0.0..=1.0).contains(&x1)
                    && (0.0..=1.0).contains(&x2)
                    && (-8.0..=8.0).contains(&y1)
                    && (-8.0..=8.0).contains(&y2)
            }
            _ => true,
        }
    }

    /// Eased progress for raw progress `t` in the unit interval. Only
    /// addition, multiplication and division, so native and WebAssembly
    /// builds return the same bits.
    pub fn at(self, t: f64) -> f64 {
        match self {
            Self::Linear => t,
            Self::EaseOut => 1.0 - (1.0 - t).powi(3),
            Self::EaseInOut => t * t * (3.0 - 2.0 * t),
            Self::Bezier([x1, y1, x2, y2]) => {
                if t <= 0.0 {
                    return 0.0;
                }
                if t >= 1.0 {
                    return 1.0;
                }
                let cx = 3.0 * x1;
                let bx = 3.0 * (x2 - x1) - cx;
                let ax = 1.0 - cx - bx;
                let cy = 3.0 * y1;
                let by = 3.0 * (y2 - y1) - cy;
                let ay = 1.0 - cy - by;
                // x(s) rises with s, so bisection finds the s whose x is t.
                let (mut low, mut high, mut s) = (0.0, 1.0, t);
                for _ in 0..40 {
                    let x = ((ax * s + bx) * s + cx) * s;
                    if (x - t).abs() < 1e-9 {
                        break;
                    }
                    if x < t {
                        low = s;
                    } else {
                        high = s;
                    }
                    s = (low + high) / 2.0;
                }
                ((ay * s + by) * s + cy) * s
            }
        }
    }

    /// The raw progress at which the curve reaches `value`. A front crossing
    /// the plot on this curve arrives at share `value` of the way at that time.
    pub fn reaches(self, value: f64) -> f64 {
        if value <= 0.0 {
            return 0.0;
        }
        if let Self::Bezier([x1, y1, x2, y2]) = self {
            // Solve in the curve parameter. An overshooting front may reach a
            // position three times; use the first increasing segment that reaches it.
            let c = 3.0 * y1;
            let b = 3.0 * (y2 - y1) - c;
            let a = 1.0 - c - b;
            let y = |s: f64| ((a * s + b) * s + c) * s;
            let discriminant = b * b - 3.0 * a * c;
            let peak = if a == 0.0 && b < 0.0 {
                -c / (2.0 * b)
            } else if a != 0.0 && discriminant > 0.0 {
                // The derivative changes from positive to negative at this root.
                if b < 0.0 {
                    c / (-b + discriminant.sqrt())
                } else {
                    (-b - discriminant.sqrt()) / (3.0 * a)
                }
            } else {
                0.0
            };
            let mut high = if (0.0..1.0).contains(&peak) && y(peak) >= value {
                peak
            } else {
                1.0
            };
            let mut low = 0.0;
            for _ in 0..40 {
                let mid = (low + high) / 2.0;
                if y(mid) < value {
                    low = mid;
                } else {
                    high = mid;
                }
            }
            let rest = 1.0 - high;
            return 3.0 * rest * rest * high * x1
                + 3.0 * rest * high * high * x2
                + high * high * high;
        }
        if value >= 1.0 || self == Self::Linear {
            return value.min(1.0);
        }
        let (mut low, mut high) = (0.0, 1.0);
        for _ in 0..40 {
            let middle = (low + high) / 2.0;
            if self.at(middle) < value {
                low = middle;
            } else {
                high = middle;
            }
        }
        high
    }
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Enter {
    None,
    #[default]
    Fade,
    Grow,
    Reveal,
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Exit {
    None,
    #[default]
    Fade,
    Shrink,
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Order {
    #[default]
    Input,
    X,
    Y,
}

/// One eased front crosses the marks along the transition's `order`. A mark
/// makes its own short move when the front reaches it. A path is uncovered by
/// the front itself.
#[derive(Clone, Copy, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Front {
    /// The time the front takes to cross. The transition's duration when absent.
    #[serde(default, deserialize_with = "crate::supplied")]
    pub duration_ms: Option<u32>,
    pub easing: Easing,
    pub mark_duration_ms: u32,
}
impl Default for Front {
    fn default() -> Self {
        Self {
            duration_ms: None,
            easing: Easing::EaseOut,
            mark_duration_ms: 200,
        }
    }
}

/// Whether removed marks leave before the rest of an update begins.
#[derive(Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Sequence {
    #[default]
    Together,
    ExitFirst,
}

/// Which distance a travel scale reads.
#[derive(Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TravelPer {
    /// The farthest any mark of the update moves: every mark lands together.
    #[default]
    Update,
    /// Each mark's own distance.
    Mark,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct TravelStep {
    /// The longest distance, in plot units, this step covers. Only the last step may omit it.
    #[serde(default, deserialize_with = "crate::supplied")]
    pub up_to: Option<f64>,
    pub duration_ms: u32,
}

/// Duration from distance, on a step scale.
#[derive(Clone, Default, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Travel {
    #[serde(deserialize_with = "semiotic_chart_core::object::objects")]
    pub steps: Vec<TravelStep>,
    #[serde(default)]
    pub per: TravelPer,
}
impl Travel {
    fn valid(&self) -> bool {
        let last = self.steps.len().wrapping_sub(1);
        let mut reach = 0.0;
        (1..=16).contains(&self.steps.len())
            && self.steps.iter().enumerate().all(|(i, step)| {
                step.duration_ms <= 60_000
                    && match step.up_to {
                        Some(up_to) => {
                            let rising = up_to > reach && up_to <= 1e12;
                            reach = up_to;
                            rising
                        }
                        None => i == last,
                    }
            })
    }

    /// The duration of the first step reaching `distance`, or of the last
    /// step beyond them all.
    pub fn duration(&self, distance: f64) -> f64 {
        let step = self
            .steps
            .iter()
            .find(|step| step.up_to.is_none_or(|up_to| distance <= up_to))
            .or(self.steps.last())
            .expect("a validated travel scale has a step");
        f64::from(step.duration_ms)
    }
}

/// One mark's own timing, in place of the scheduled one.
#[derive(Clone, Copy, Default, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct MarkTiming {
    #[serde(deserialize_with = "crate::supplied")]
    pub delay_ms: Option<u32>,
    #[serde(deserialize_with = "crate::supplied")]
    pub duration_ms: Option<u32>,
    #[serde(deserialize_with = "crate::supplied")]
    pub easing: Option<Easing>,
}

#[derive(Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct TransitionOptions {
    duration_ms: u32,
    delay_ms: u32,
    stagger_ms: u32,
    order: Order,
    easing: Easing,
    enter: Enter,
    exit: Exit,
    front: Switch<Front>,
    sequence: Sequence,
    #[serde(deserialize_with = "crate::supplied")]
    travel: Option<Object<Travel>>,
    marks: IdMap<Object<MarkTiming>, 1024>,
}
impl Default for TransitionOptions {
    fn default() -> Self {
        let t = Transition::default();
        Self {
            duration_ms: t.duration_ms,
            delay_ms: t.delay_ms,
            stagger_ms: t.stagger_ms,
            order: t.order,
            easing: t.easing,
            enter: t.enter,
            exit: t.exit,
            front: Switch::default(),
            sequence: t.sequence,
            travel: None,
            marks: IdMap::default(),
        }
    }
}

/// The timing every mark of an update shares. The travel scale and the
/// per-mark timings are kept beside it in [`Config`].
#[derive(Clone, Copy)]
pub struct Transition {
    pub duration_ms: u32,
    pub delay_ms: u32,
    pub stagger_ms: u32,
    pub order: Order,
    pub easing: Easing,
    pub enter: Enter,
    pub exit: Exit,
    pub front: Option<Front>,
    pub sequence: Sequence,
    /// A travel scale, a front, an exit-first sequence or a per-mark timing
    /// is in force, so an update is planned mark by mark.
    pub planned: bool,
}
impl Default for Transition {
    fn default() -> Self {
        Self {
            duration_ms: 300,
            delay_ms: 0,
            stagger_ms: 0,
            order: Order::Input,
            easing: Easing::EaseOut,
            enter: Enter::Fade,
            exit: Exit::Fade,
            front: None,
            sequence: Sequence::Together,
            planned: false,
        }
    }
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Trigger {
    Arrival,
    #[default]
    Change,
    Attention,
}

#[derive(Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Highlight {
    #[serde(default, deserialize_with = "crate::supplied")]
    pub warning_above: Option<f64>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub critical_above: Option<f64>,
    pub when: Trigger,
    pub duration_ms: u32,
    color: String,
    radius: f64,
}
impl Default for Highlight {
    fn default() -> Self {
        Self {
            warning_above: None,
            critical_above: None,
            when: Trigger::Change,
            duration_ms: 500,
            color: "#f59e0b".into(),
            radius: 4.0,
        }
    }
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Basis {
    #[default]
    Time,
    Rank,
}
#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Curve {
    #[default]
    Linear,
    Exponential,
    Step,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Age {
    pub basis: Basis,
    pub duration_ms: u32,
    pub min_opacity: f64,
    pub curve: Curve,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub half_life_rows: Option<f64>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub step_after_rows: Option<u32>,
}
impl Default for Age {
    fn default() -> Self {
        Self {
            basis: Basis::Time,
            duration_ms: 5000,
            min_opacity: 0.2,
            curve: Curve::Linear,
            half_life_rows: None,
            step_after_rows: None,
        }
    }
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Liveness {
    #[default]
    Auto,
    Live,
    Stale,
    Settling,
    Stopped,
    Failed,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Bands {
    pub aging_at: f64,
    pub stale_at: f64,
    pub expired_at: f64,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub aging_opacity: Option<f64>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub stale_opacity: Option<f64>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub expired_opacity: Option<f64>,
}
impl Default for Bands {
    fn default() -> Self {
        Self {
            aging_at: 1.0,
            stale_at: 1.5,
            expired_at: 3.0,
            aging_opacity: None,
            stale_opacity: None,
            expired_opacity: None,
        }
    }
}
impl Bands {
    pub fn opacities(self, base: f64) -> [f64; 3] {
        let stale = self.stale_opacity.unwrap_or(base);
        [
            self.aging_opacity.unwrap_or((1.0 + stale) * 0.5),
            stale,
            self.expired_opacity.unwrap_or(stale * 0.5),
        ]
    }
    fn valid(self, after: u32, base: f64) -> bool {
        let [aging, stale, expired] = self.opacities(base);
        self.aging_at >= 0.0
            && self.aging_at <= self.stale_at
            && self.stale_at <= self.expired_at
            // A browser timer can represent at most this many milliseconds.
            && self.expired_at * f64::from(after) <= f64::from(i32::MAX)
            && (0.0..=1.0).contains(&aging)
            && (0.0..=aging).contains(&stale)
            && (0.0..=stale).contains(&expired)
    }
}
#[derive(Clone, Copy, Deserialize)]
#[serde(untagged)]
pub enum Graded {
    Flag(bool),
    Bands(#[serde(deserialize_with = "semiotic_chart_core::object::object")] Bands),
}
impl Graded {
    pub fn bands(self) -> Option<Bands> {
        match self {
            Self::Flag(false) => None,
            Self::Flag(true) => Some(Bands::default()),
            Self::Bands(bands) => Some(bands),
        }
    }
}
#[derive(Clone, Copy, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Stale {
    pub after_ms: u32,
    pub opacity: f64,
    pub graded: Graded,
    pub state: Liveness,
}
impl Default for Stale {
    fn default() -> Self {
        Self {
            after_ms: 5000,
            opacity: 0.5,
            graded: Graded::Flag(false),
            state: Liveness::Auto,
        }
    }
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TrailBy {
    #[default]
    Group,
    Id,
    Series,
}
#[derive(Clone, Copy, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Trail {
    pub by: TrailBy,
    pub length: usize,
}
impl Default for Trail {
    fn default() -> Self {
        Self {
            by: TrailBy::Group,
            length: 8,
        }
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(untagged)]
pub enum ByValue {
    Flag(bool),
    Channel(FlowChannel),
}
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FlowChannel {
    Speed,
    Rate,
}
fn hex_color(color: &str) -> bool {
    let hex = color.strip_prefix('#').unwrap_or("");
    [3, 4, 6, 8].contains(&hex.len()) && hex.bytes().all(|b| b.is_ascii_hexdigit())
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum ColorBy {
    Source,
    Target,
    #[default]
    Link,
}

// Both author maps use stable chart IDs. Reject repeated keys and stop once
// the per-option bound is reached, before the owner can be installed.
struct IdMap<T, const LIMIT: usize>(HashMap<String, T>);
impl<T, const LIMIT: usize> Default for IdMap<T, LIMIT> {
    fn default() -> Self {
        Self(HashMap::new())
    }
}
impl<'de, T: Deserialize<'de>, const LIMIT: usize> Deserialize<'de> for IdMap<T, LIMIT> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Entries<T, const LIMIT: usize>(PhantomData<T>);
        impl<'de, T: Deserialize<'de>, const LIMIT: usize> de::Visitor<'de> for Entries<T, LIMIT> {
            type Value = IdMap<T, LIMIT>;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                write!(f, "an object with at most {LIMIT} unique IDs")
            }
            fn visit_map<A: de::MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut values = HashMap::new();
                while let Some((key, value)) = map.next_entry::<String, T>()? {
                    if !crate::geometry::identifier(&key)
                        || values.len() == LIMIT
                        || values.insert(key, value).is_some()
                    {
                        return Err(de::Error::custom("invalidMotionIdMap"));
                    }
                }
                Ok(IdMap(values))
            }
        }
        deserializer.deserialize_map(Entries::<T, LIMIT>(PhantomData))
    }
}
#[derive(Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Flow {
    pub opacity: f64,
    #[serde(default, deserialize_with = "crate::supplied")]
    color: Option<String>,
    color_by: ColorBy,
    colors: IdMap<String, 128>,
    pub max_per_path: usize,
    pub speed: f64,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub spacing: Option<f64>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub rate: Option<f64>,
    pub radius: f64,
    pub by_value: ByValue,
}
impl Default for Flow {
    fn default() -> Self {
        Self {
            opacity: 0.7,
            color: None,
            color_by: ColorBy::Link,
            colors: IdMap::default(),
            max_per_path: 32,
            speed: 60.0,
            spacing: None,
            rate: None,
            radius: 2.0,
            by_value: ByValue::Flag(false),
        }
    }
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TextureWhen {
    #[default]
    All,
    Pending,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Texture {
    pub when: TextureWhen,
    pub period_ms: u32,
    pub amount: f64,
}
impl Default for Texture {
    fn default() -> Self {
        Self {
            when: TextureWhen::All,
            period_ms: 1500,
            amount: 0.25,
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Channels {
    data_state: IdMap<DataState, 1024>,
    transition: Switch<TransitionOptions>,
    highlight: Switch<Highlight>,
    age: Switch<Age>,
    stale: Switch<Stale>,
    trail: Switch<Trail>,
    flow: Switch<Flow>,
    texture: Switch<Texture>,
    changes: bool,
}

#[derive(Deserialize)]
#[serde(untagged)]
pub enum Animation {
    Flag(bool),
    Channels(Object<Channels>),
}

#[derive(Default)]
pub struct Config {
    data_state: IdMap<DataState, 1024>,
    pub transition: Option<Transition>,
    pub travel: Option<Travel>,
    timing: IdMap<Object<MarkTiming>, 1024>,
    pub highlight: Option<Highlight>,
    pub age: Option<Age>,
    pub stale: Option<Stale>,
    pub trail: Option<Trail>,
    pub flow: Option<Flow>,
    pub texture: Option<Texture>,
    pub changes: bool,
}

impl Config {
    /// The timing an author gave one mark by its stable ID.
    pub fn timing(&self, id: &str) -> Option<MarkTiming> {
        self.timing.0.get(id).map(|timing| timing.0)
    }
    pub fn apply_data_states(&self, marks: &mut [Mark]) {
        if self.data_state.0.is_empty() {
            return;
        }
        for mark in marks {
            if let Some(state) = self.data_state.0.get(&mark.id) {
                mark.data_state = *state;
            }
        }
    }
    pub fn textured(&self, mark: &Mark) -> bool {
        self.texture.is_some_and(|t| {
            mark.texture_active.unwrap_or_else(|| {
                mark.kind == Kind::Rect
                    && (matches!(t.when, TextureWhen::All) || mark.data_state == DataState::Pending)
            })
        })
    }
}

impl Animation {
    pub fn resolve(self) -> Result<Config, &'static str> {
        let c = match self {
            Self::Flag(enabled) => Channels {
                transition: Switch::On(enabled),
                ..Default::default()
            },
            Self::Channels(Object(c)) => c,
        };
        let options = c.transition.option();
        let (transition, travel, timing) = match options {
            None => (None, None, IdMap::default()),
            Some(o) => {
                let front = o.front.option();
                let planned = front.is_some()
                    || o.travel.is_some()
                    || o.sequence == Sequence::ExitFirst
                    || !o.marks.0.is_empty();
                let transition = Transition {
                    duration_ms: o.duration_ms,
                    delay_ms: o.delay_ms,
                    stagger_ms: o.stagger_ms,
                    order: o.order,
                    easing: o.easing,
                    enter: o.enter,
                    exit: o.exit,
                    front,
                    sequence: o.sequence,
                    planned,
                };
                (Some(transition), o.travel.map(|travel| travel.0), o.marks)
            }
        };
        let config = Config {
            data_state: c.data_state,
            transition,
            travel,
            timing,
            highlight: c.highlight.option(),
            age: c.age.option(),
            stale: c.stale.option(),
            trail: c.trail.option(),
            flow: c.flow.option(),
            texture: c.texture.option(),
            changes: c.changes,
        };
        if config.transition.is_some_and(|t| {
            [t.delay_ms, t.duration_ms, t.stagger_ms]
                .into_iter()
                .any(|v| v > 60_000)
                || t.front.is_some_and(|f| {
                    f.duration_ms.is_some_and(|v| v > 60_000) || f.mark_duration_ms > 60_000
                })
                // A front and a stagger both say when each mark starts.
                || (t.front.is_some() && t.stagger_ms > 0)
        }) || config.timing.0.values().any(|m| {
            [m.0.delay_ms, m.0.duration_ms]
                .into_iter()
                .flatten()
                .any(|v| v > 60_000)
        }) {
            return Err("invalidTransitionTiming");
        }
        if config
            .transition
            .is_some_and(|t| !t.easing.valid() || t.front.is_some_and(|f| !f.easing.valid()))
            || config
                .timing
                .0
                .values()
                .any(|m| m.0.easing.is_some_and(|e| !e.valid()))
        {
            return Err("invalidEasing");
        }
        if config.travel.as_ref().is_some_and(|t| !t.valid()) {
            return Err("invalidTravel");
        }
        if let Some(h) = &config.highlight {
            if (h.warning_above.is_some() || h.critical_above.is_some())
                && !matches!(h.when, Trigger::Attention)
                || h.warning_above
                    .zip(h.critical_above)
                    .is_some_and(|(w, c)| w > c)
            {
                return Err("invalidAttentionThresholds");
            }
            if !(1..=60_000).contains(&h.duration_ms)
                || !(0.0..=64.0).contains(&h.radius)
                || !hex_color(&h.color)
            {
                return Err("invalidHighlight");
            }
        }
        if config.age.is_some_and(|a| {
            !(1..=86_400_000).contains(&a.duration_ms)
                || !(0.0..=1.0).contains(&a.min_opacity)
                || a.half_life_rows.is_some_and(|n| {
                    !n.is_finite()
                        || n <= 0.0
                        || !matches!((a.basis, a.curve), (Basis::Rank, Curve::Exponential))
                })
                || a.step_after_rows.is_some()
                    && !matches!((a.basis, a.curve), (Basis::Rank, Curve::Step))
        }) {
            return Err("invalidAge");
        }
        if config.stale.is_some_and(|s| {
            !(1..=86_400_000).contains(&s.after_ms)
                || !(0.0..=1.0).contains(&s.opacity)
                || s.graded
                    .bands()
                    .is_some_and(|b| !b.valid(s.after_ms, s.opacity))
        }) {
            return Err("invalidStale");
        }
        if config.trail.is_some_and(|t| !(2..=64).contains(&t.length)) {
            return Err("invalidTrail");
        }
        if let Some(f) = &config.flow {
            if !(0.01..=10_000.0).contains(&f.speed)
                || !(0.1..=64.0).contains(&f.radius)
                || !(1..=32).contains(&f.max_per_path)
                || !(0.0..=1.0).contains(&f.opacity)
                || f.color.as_ref().is_some_and(|color| !hex_color(color))
                || f.colors.0.values().any(|color| !hex_color(color))
                || f.spacing.is_some_and(|n| !(0.1..=10_000.0).contains(&n))
                || f.rate.is_some_and(|n| !(0.01..=1000.0).contains(&n))
                || (f.rate.is_some() && f.spacing.is_some())
            {
                return Err("invalidFlow");
            }
        }
        if config.texture.is_some_and(|t| {
            !(500..=60_000).contains(&t.period_ms) || !(0.0..=1.0).contains(&t.amount)
        }) {
            return Err("invalidTexture");
        }
        Ok(config)
    }
}
