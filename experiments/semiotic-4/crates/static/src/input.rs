use crate::Error;
use semiotic_chart_core::intent::{Intent, IntentError};
use semiotic_chart_core::object::{object, Object};
use semiotic_chart_core::theme::{self, default_theme, ResolvedTheme, StyleRules, ThemeError};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::value::RawValue;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Chart {
    Line,
    Bar,
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Curve {
    Linear,
    Step,
    StepBefore,
    StepAfter,
    MonotoneX,
    MonotoneY,
    Cardinal,
    CatmullRom,
    Basis,
}

#[derive(Deserialize)]
#[serde(untagged)]
pub enum FillArea {
    All(bool),
    Named(Vec<String>),
}

impl FillArea {
    pub fn includes(&self, name: Option<&String>) -> bool {
        match self {
            Self::All(value) => *value,
            Self::Named(keys) => name.is_some_and(|key| keys.contains(key)),
        }
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum DirectLabel {
    Enabled(bool),
    Config(Object<LabelConfig>),
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct LabelConfig {
    #[serde(default, deserialize_with = "present")]
    position: Option<Side>,
    #[serde(default, deserialize_with = "present")]
    font_size: Option<f64>,
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Side {
    Start,
    End,
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum Sort {
    X,
    ValueAsc,
    ValueDesc,
    MagnitudeAsc,
    MagnitudeDesc,
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Orientation {
    Vertical,
    Horizontal,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Size {
    pub width: f64,
    pub height: f64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope<'a, Name = Chart> {
    version: u32,
    #[serde(default, deserialize_with = "present")]
    capacity: Option<usize>,
    chart: Name,
    #[serde(default)]
    trajectory: bool,
    #[serde(default, deserialize_with = "present")]
    series: Option<Vec<String>>,
    #[serde(default, deserialize_with = "present")]
    sort: Option<Sort>,
    #[serde(default, deserialize_with = "present")]
    curve: Option<Curve>,
    #[serde(default, rename = "directLabel", deserialize_with = "present")]
    direct_label: Option<DirectLabel>,
    #[serde(default, rename = "fillArea", deserialize_with = "present")]
    fill_area: Option<FillArea>,
    #[serde(default, rename = "areaOpacity", deserialize_with = "present")]
    area_opacity: Option<f64>,
    #[serde(default, deserialize_with = "present")]
    orientation: Option<Orientation>,
    #[serde(default, rename = "forecastSteps", deserialize_with = "present")]
    forecast_steps: Option<usize>,
    #[serde(default, rename = "eventTime", deserialize_with = "present")]
    event_time: Option<Object<crate::line_stream::EventTime>>,
    #[serde(default, deserialize_with = "present")]
    aggregate: Option<Object<crate::line_stream::Aggregate>>,
    #[serde(default, deserialize_with = "present")]
    direction: Option<bool>,
    #[serde(default, deserialize_with = "present")]
    annotations: Option<Vec<Object<PortableNote>>>,
    #[serde(deserialize_with = "object")]
    plot: Size,
    #[serde(default, deserialize_with = "title")]
    title: Option<TitleInput>,
    #[serde(default, rename = "seriesLabel", deserialize_with = "label")]
    series_label: Option<String>,
    #[serde(default, deserialize_with = "present")]
    units: Option<Object<Units>>,
    #[serde(default, borrow, deserialize_with = "present")]
    theme: Option<&'a RawValue>,
    #[serde(default, borrow, rename = "styleRules", deserialize_with = "present")]
    style_rules: Option<&'a RawValue>,
    #[serde(default, borrow, deserialize_with = "present")]
    intent: Option<&'a RawValue>,
    #[serde(default, deserialize_with = "present")]
    axes: Option<FlagOr<AxesInput>>,
    #[serde(default, deserialize_with = "present")]
    legend: Option<bool>,
    #[serde(borrow)]
    rows: &'a RawValue,
}

/// A member a request writes as a flag or as an object. Read by hand: an
/// untagged enum would buffer the value.
enum FlagOr<T> {
    Flag(bool),
    Config(T),
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for FlagOr<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Visit<T>(std::marker::PhantomData<T>);
        impl<'de, T: Deserialize<'de>> serde::de::Visitor<'de> for Visit<T> {
            type Value = FlagOr<T>;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("a boolean or an object")
            }
            fn visit_bool<E>(self, flag: bool) -> Result<FlagOr<T>, E> {
                Ok(FlagOr::Flag(flag))
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                map: A,
            ) -> Result<FlagOr<T>, A::Error> {
                T::deserialize(serde::de::value::MapAccessDeserializer::new(map))
                    .map(FlagOr::Config)
            }
        }
        d.deserialize_any(Visit(std::marker::PhantomData))
    }
}

/// `axes` as a request writes it: one flag for both, or `{ x, y }`.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct AxesInput {
    #[serde(default, deserialize_with = "present")]
    x: Option<FlagOr<AxisInput>>,
    #[serde(default, deserialize_with = "present")]
    y: Option<FlagOr<AxisInput>>,
}

/// One axis: a flag for whether it is drawn, or its label, its limits,
/// whether it is drawn and whether a reader can brush along it.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct AxisInput {
    #[serde(default, deserialize_with = "label")]
    label: Option<String>,
    #[serde(default, deserialize_with = "extent")]
    extent: Option<[f64; 2]>,
    #[serde(default, deserialize_with = "present")]
    draw: Option<bool>,
    #[serde(default, deserialize_with = "present")]
    brush: Option<FlagOr<BrushInput>>,
}

/// A brush is a reader's control, and a host's to draw: the engine checks
/// what the request says of one and draws nothing for it.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct BrushInput {
    #[serde(default, deserialize_with = "present")]
    step: Option<f64>,
    #[serde(default, deserialize_with = "present")]
    large_step: Option<f64>,
    #[serde(default, deserialize_with = "present")]
    snap: Option<bool>,
    #[serde(default, deserialize_with = "present")]
    min_span: Option<f64>,
    #[serde(default, deserialize_with = "extent")]
    extent: Option<[f64; 2]>,
}

impl BrushInput {
    fn valid(&self) -> bool {
        let _ = self.snap;
        [self.step, self.large_step]
            .into_iter()
            .flatten()
            .all(|step| step > 0.0)
            && self.min_span.is_none_or(|span| span >= 0.0)
            && self.extent.is_none_or(|[lo, hi]| lo <= hi)
    }
}

impl AxisInput {
    fn read(axis: Option<FlagOr<Self>>) -> Result<Self, Error> {
        let axis = match axis {
            None => Self::default(),
            Some(FlagOr::Flag(draw)) => Self {
                draw: Some(draw),
                ..Self::default()
            },
            Some(FlagOr::Config(axis)) => axis,
        };
        match &axis.brush {
            Some(FlagOr::Config(brush)) if !brush.valid() => Err("invalidInput"),
            _ => Ok(axis),
        }
    }
}

/// `title` as a request writes it: its words, or `{ text, draw }` for a
/// chart that has a name and draws none.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct TitleInput {
    #[serde(default, deserialize_with = "label")]
    text: Option<String>,
    #[serde(default, deserialize_with = "present")]
    draw: Option<bool>,
}

fn title<'de, D: Deserializer<'de>>(d: D) -> Result<Option<TitleInput>, D::Error> {
    struct Visit;
    impl<'de> serde::de::Visitor<'de> for Visit {
        type Value = TitleInput;
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
            f.write_str("text or { text, draw }")
        }
        fn visit_str<E>(self, text: &str) -> Result<TitleInput, E> {
            Ok(TitleInput {
                text: Some(text.into()),
                draw: None,
            })
        }
        fn visit_map<A: serde::de::MapAccess<'de>>(self, map: A) -> Result<TitleInput, A::Error> {
            TitleInput::deserialize(serde::de::value::MapAccessDeserializer::new(map))
        }
    }
    d.deserialize_any(Visit).map(Some)
}

/// What is drawn around the plot. Each part is drawn unless the request
/// says not: `axes`, `legend` and the title's `draw`. A chart with less
/// around it gives the room back, so a word-sized chart is all plot.
#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Chrome {
    pub x: bool,
    pub y: bool,
    pub legend: bool,
    pub title: bool,
}

impl Default for Chrome {
    fn default() -> Self {
        Self {
            x: true,
            y: true,
            legend: true,
            title: true,
        }
    }
}

pub(super) fn present<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

fn extent<'de, D: Deserializer<'de>>(d: D) -> Result<Option<[f64; 2]>, D::Error> {
    <[f64; 2]>::deserialize(d).map(Some)
}

pub(super) fn trim<T>(rows: &mut Vec<T>, capacity: usize) {
    rows.drain(..rows.len().saturating_sub(capacity));
}

// A field may be absent. An explicit null is not a label.
fn label<'de, D: Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    String::deserialize(d).map(Some)
}

/// The words a request gives the chart, before the chart's own stand in
/// for the ones it leaves out.
struct LabelInput {
    title: Option<String>,
    x_label: Option<String>,
    y_label: Option<String>,
    series_label: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Labels {
    pub title: String,
    pub x_label: String,
    pub y_label: String,
    pub series_label: String,
}

fn safe_text(text: &str) -> bool {
    !text.trim().is_empty()
        && text
            .chars()
            .all(|c| !c.is_control() && c != '\u{fffe}' && c != '\u{ffff}')
}

impl LabelInput {
    fn finish(self, chart: Chart, horizontal: bool) -> Result<Labels, Error> {
        let (title, x, y) = match chart {
            Chart::Line => ("Line chart", "X", "Y"),
            Chart::Bar if horizontal => ("Bar chart", "Value", "Category"),
            Chart::Bar => ("Bar chart", "Category", "Value"),
        };
        let labels = Labels {
            title: self.title.unwrap_or_else(|| title.into()),
            x_label: self.x_label.unwrap_or_else(|| x.into()),
            y_label: self.y_label.unwrap_or_else(|| y.into()),
            series_label: self.series_label.unwrap_or_else(|| "Records".into()),
        };
        for text in [
            &labels.title,
            &labels.x_label,
            &labels.y_label,
            &labels.series_label,
        ] {
            if !safe_text(text) || text.chars().count() > 120 {
                return Err("invalidLabel");
            }
        }
        Ok(labels)
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct LineRow {
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub series: Option<String>,
    pub id: String,
    pub x: Option<f64>,
    pub y: Option<f64>,
    #[serde(rename = "lowerBounds", skip_serializing_if = "Option::is_none")]
    pub lower_bounds: Option<f64>,
    #[serde(rename = "upperBounds", skip_serializing_if = "Option::is_none")]
    pub upper_bounds: Option<f64>,
    #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
    pub(crate) window: Option<crate::line_stream::WindowInfo>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct BarRow {
    pub id: String,
    pub category: String,
    pub value: Option<f64>,
    #[serde(
        default,
        rename = "barTrace",
        deserialize_with = "bar_trace",
        skip_serializing_if = "Option::is_none"
    )]
    pub bar_trace: Option<Box<BarTrace>>,
}

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum BarReduction {
    Sum,
    Mean,
    Count,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Contribution {
    pub source_id: String,
    pub value: f64,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct BarTrace {
    pub revision: u64,
    pub unit: String,
    pub aggregate: BarReduction,
    #[serde(deserialize_with = "semiotic_chart_core::object::objects")]
    pub inputs: Vec<Contribution>,
}

fn bar_trace<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Box<BarTrace>>, D::Error> {
    object(d).map(|trace| Some(Box::new(trace)))
}

impl BarTrace {
    // Match prepareV3Bars' compensated sum in ingestion order, including refunds.
    fn reconcile(&self, value: Option<f64>) -> Result<(), Error> {
        if self.revision > 9_007_199_254_740_991
            || !valid_category(&self.unit)
            || self.inputs.is_empty()
            || self.inputs.len() > 50_000
        {
            return Err("invalidBarTrace");
        }
        let mut ids = std::collections::BTreeSet::new();
        let (mut sum, mut correction) = (0.0_f64, 0.0);
        for input in &self.inputs {
            if !valid_id(&input.source_id)
                || !ids.insert(&input.source_id)
                || (self.aggregate == BarReduction::Count && input.value != 1.0)
            {
                return Err("invalidBarTrace");
            }
            let v = input.value;
            let total = sum + v;
            correction += if sum.abs() >= v.abs() {
                (sum - total) + v
            } else {
                (v - total) + sum
            };
            sum = total;
        }
        let divisor = if self.aggregate == BarReduction::Mean {
            self.inputs.len()
        } else {
            1
        };
        if value != Some((sum + correction) / divisor as f64) {
            return Err("invalidBarTrace");
        }
        Ok(())
    }
}

// Capacity may evict an old snapshot. Check joins only among the surviving bars.
pub(super) fn check_bar_traces(rows: &[BarRow], units: Option<&Units>) -> Result<(), Error> {
    let Some(first) = rows.iter().find_map(|row| row.bar_trace.as_deref()) else {
        return Ok(());
    };
    if let Some(Object(amount)) = units.and_then(|u| u.value.as_ref()) {
        if amount.currency != first.unit || first.aggregate == BarReduction::Count {
            return Err("invalidBarTrace");
        }
    }
    let mut ids = std::collections::BTreeSet::new();
    for row in rows {
        let trace = row.bar_trace.as_ref().ok_or("invalidBarTrace")?;
        if trace.revision != first.revision
            || trace.unit != first.unit
            || trace.aggregate != first.aggregate
            || ids.len() + trace.inputs.len() > 50_000
            || trace
                .inputs
                .iter()
                .any(|input| !ids.insert(&input.source_id))
        {
            return Err("invalidBarTrace");
        }
    }
    Ok(())
}

#[derive(Clone, Serialize)]
#[serde(untagged)]
pub enum Rows {
    Line(Vec<LineRow>),
    Bar(Vec<BarRow>),
}

impl Rows {
    pub fn len(&self) -> usize {
        match self {
            Self::Line(rows) => rows.len(),
            Self::Bar(rows) => rows.len(),
        }
    }
}

pub fn valid_id(id: &str) -> bool {
    id.len() <= 256 && safe_text(id)
}

pub fn valid_category(category: &str) -> bool {
    category.chars().count() <= 120 && safe_text(category)
}

/// Single-line notes shared by native exports and browser hosts.
#[derive(Deserialize)]
#[serde(untagged)]
enum Priority {
    Number(f64),
    Named(String),
}

fn automatic() -> String {
    "auto".into()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct PortableNote {
    pub id: String,
    pub label: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default = "automatic")]
    pub placement: String,
    no_wrap: bool,
    #[serde(default, deserialize_with = "present")]
    priority: Option<Priority>,
    #[serde(default)]
    pub allowed_data_overlap: u64,
    #[serde(default, deserialize_with = "present")]
    pub radius: Option<f64>,
    #[serde(default, deserialize_with = "present")]
    pub width: Option<f64>,
    #[serde(default, deserialize_with = "present")]
    pub height: Option<f64>,
    #[serde(default)]
    pub dx: f64,
    #[serde(default)]
    pub dy: f64,
    #[serde(default, deserialize_with = "present")]
    pub point_id: Option<String>,
    #[serde(default, deserialize_with = "present")]
    pub x: Option<f64>,
    #[serde(default, deserialize_with = "present")]
    pub y: Option<f64>,
    #[serde(default, deserialize_with = "present")]
    pub category: Option<String>,
    #[serde(default, deserialize_with = "present")]
    pub value: Option<f64>,
}

impl PortableNote {
    pub fn priority(&self) -> f64 {
        match &self.priority {
            Some(Priority::Number(n)) => *n,
            Some(Priority::Named(s)) => match s.as_str() {
                "high" => 50.,
                "low" => -15.,
                "normal" => 0.,
                _ => f64::NAN,
            },
            None => 0.,
        }
    }
    fn valid(&self, chart: Chart) -> bool {
        let anchor = match (&self.point_id, self.x, self.y, &self.category, self.value) {
            (Some(id), None, None, None, None) => valid_id(id),
            (None, Some(_), Some(_), None, None) => matches!(chart, Chart::Line),
            (None, None, None, Some(name), Some(_)) => {
                matches!(chart, Chart::Bar) && valid_category(name)
            }
            _ => false,
        };
        anchor
            && matches!(
                self.kind.as_str(),
                "label" | "text" | "callout" | "callout-circle" | "callout-rect"
            )
            && matches!(self.placement.as_str(), "fixed" | "auto")
            && self.priority().is_finite()
            && self.allowed_data_overlap <= (1 << 53) - 1
            && self.radius.is_none_or(|v| {
                matches!(self.kind.as_str(), "callout" | "callout-circle") && v > 0. && v <= 16_384.
            })
            && [self.width, self.height]
                .into_iter()
                .flatten()
                .all(|v| self.kind == "callout-rect" && v > 0. && v <= 16_384.)
            && self.no_wrap
            && valid_id(&self.id)
            && valid_category(&self.label)
            && self.dx.abs() <= 16_384.0
            && self.dy.abs() <= 16_384.0
    }
}

/// Portable units describe the data column, independent of axis orientation.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Units {
    #[serde(default, deserialize_with = "present")]
    pub x: Option<Object<Time>>,
    #[serde(default, deserialize_with = "present")]
    pub y: Option<Object<Currency>>,
    #[serde(default, deserialize_with = "present")]
    pub value: Option<Object<Currency>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
#[serde(tag = "time", rename_all = "lowercase")]
pub(crate) enum Time {
    Utc {},
    Local {
        start: i64,
        end: i64,
        #[serde(rename = "offsetMinutes")]
        offset: i16,
        transitions: Vec<[i64; 2]>,
    },
}

impl Time {
    pub(crate) fn valid(&self) -> bool {
        match self {
            Self::Utc {} => true,
            Self::Local {
                start,
                end,
                offset,
                transitions,
            } => {
                *start >= -62_135_510_400_000
                    && start <= end
                    && *end < 253_402_214_400_000
                    && (-1440..=1440).contains(offset)
                    && transitions.len() <= 256
                    && transitions
                        .iter()
                        .all(|[t, n]| start < t && t <= end && (-1440..=1440).contains(n))
                    && transitions.windows(2).all(|pair| pair[0][0] < pair[1][0])
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Currency {
    pub currency: String,
    #[serde(default, deserialize_with = "present")]
    pub minimum_fraction_digits: Option<u8>,
}

impl Currency {
    pub(crate) fn valid(&self) -> bool {
        self.currency.len() == 3
            && self.currency.bytes().all(|b| b.is_ascii_uppercase())
            && self.minimum_fraction_digits.unwrap_or(2) <= 6
    }
}

impl Units {
    fn valid(&self, chart: Chart) -> bool {
        let money = match chart {
            Chart::Line if self.value.is_none() && (self.x.is_some() || self.y.is_some()) => {
                if self.x.as_ref().is_some_and(|Object(x)| !x.valid()) {
                    return false;
                }
                &self.y
            }
            Chart::Bar if self.x.is_none() && self.y.is_none() && self.value.is_some() => {
                &self.value
            }
            _ => return false,
        };
        money.as_ref().is_none_or(|Object(m)| m.valid())
    }
}

pub struct Request {
    /// Browser measurement of the visible title, axis labels and legend.
    pub(crate) measured_text: Option<f64>,
    pub(crate) units: Option<Units>,
    pub annotations: Vec<PortableNote>,
    pub(crate) stream: Option<crate::line_stream::LineStream>,
    pub capacity: Option<usize>,
    pub chart: Chart,
    pub trajectory: bool,
    pub series: Vec<String>,
    pub sort: Option<Sort>,
    pub curve: Option<Curve>,
    pub direct_label: Option<(bool, f64)>,
    pub fill_area: FillArea,
    pub area_opacity: f64,
    pub orientation: Option<Orientation>,
    pub forecast_steps: Option<usize>,
    pub direction: bool,
    pub x_extent: Option<[f64; 2]>,
    pub y_extent: Option<[f64; 2]>,
    pub labels: Labels,
    pub plot: Size,
    pub rows: Rows,
    /// Present when the request names a theme or carries style rules.
    pub theme: Option<ResolvedTheme>,
    pub rules: Option<StyleRules>,
    /// What the chart is for, when the request says. A line and a bar chart
    /// have no setting it chooses: the scene reports how each aim stands.
    pub intent: Option<Intent>,
    /// What is drawn around the plot.
    pub chrome: Chrome,
}

/// Read an `intent` member as written. The error has the code, the member at
/// fault and what was expected.
pub(crate) fn read_intent(raw: &RawValue) -> Result<Intent, IntentError> {
    // A raw value is valid JSON, so the fallback is never taken.
    let value = serde_json::from_str(raw.get()).unwrap_or(serde_json::Value::Null);
    Intent::read(&value, "intent")
}

/// Validate the whole batch before retention. An unknown series must not
/// disappear merely because it falls outside the visible window.
pub(crate) fn check_series(series: &[String], rows: &[LineRow]) -> Result<(), Error> {
    for row in rows {
        match &row.series {
            None if series.is_empty() => (),
            Some(name) if series.contains(name) => (),
            _ => return Err("invalidSeries"),
        }
    }
    Ok(())
}

impl Request {
    /// Retention and rollback use arrival order. Project only the surviving rows,
    /// once for geometry, style, table, navigation, evidence and annotations.
    pub fn display_rows(&self) -> std::borrow::Cow<'_, Rows> {
        use std::borrow::Cow;
        use std::cmp::Ordering;
        match &self.rows {
            Rows::Line(rows) => {
                let mut ordered = Cow::Borrowed(&self.rows);
                if !self.series.is_empty() {
                    let rank = |r: &LineRow| {
                        self.series
                            .iter()
                            .position(|name| Some(name) == r.series.as_ref())
                    };
                    if !rows.is_sorted_by_key(rank) {
                        let Rows::Line(grouped) = ordered.to_mut() else {
                            unreachable!()
                        };
                        grouped.sort_by_key(rank);
                    }
                }
                // A gap belongs to its own series and sorts by its own x, so a late
                // reading lands on the side of the gap its x falls on. A row with
                // no x has no place to sort to. It stays put and divides the sort.
                if self.sort == Some(Sort::X) {
                    let Rows::Line(grouped) = ordered.as_ref() else {
                        unreachable!()
                    };
                    let unplaced = |r: &LineRow| r.x.is_none();
                    let same = |a: &LineRow, b: &LineRow| a.series == b.series;
                    if grouped.chunk_by(same).any(|group| {
                        group
                            .split(unplaced)
                            .any(|rows| !rows.is_sorted_by_key(|r| r.x))
                    }) {
                        let Rows::Line(grouped) = ordered.to_mut() else {
                            unreachable!()
                        };
                        for group in grouped.chunk_by_mut(same) {
                            for rows in group.split_mut(unplaced) {
                                rows.sort_by(|a, b| a.x.partial_cmp(&b.x).expect("finite x"));
                            }
                        }
                    }
                }
                ordered
            }
            Rows::Bar(rows) => {
                let Some(sort) = self.sort else {
                    return Cow::Borrowed(&self.rows);
                };
                let key = |v: f64| match sort {
                    Sort::MagnitudeAsc | Sort::MagnitudeDesc => v.abs(),
                    _ => v,
                };
                let compare = |a: &BarRow, b: &BarRow| match (a.value, b.value) {
                    (Some(a), Some(b)) => {
                        let order = key(a).partial_cmp(&key(b)).expect("finite values");
                        match sort {
                            Sort::ValueDesc | Sort::MagnitudeDesc => order.reverse(),
                            _ => order,
                        }
                    }
                    (Some(_), None) => Ordering::Less,
                    (None, Some(_)) => Ordering::Greater,
                    (None, None) => Ordering::Equal,
                };
                if rows.is_sorted_by(|a, b| !compare(a, b).is_gt()) {
                    return Cow::Borrowed(&self.rows);
                }
                let mut ordered = rows.clone();
                ordered.sort_by(compare);
                Cow::Owned(Rows::Bar(ordered))
            }
        }
    }

    /// The theme the chart is drawn in: the request's, or the built-in one.
    pub fn theme(&self) -> &ResolvedTheme {
        self.theme.as_ref().unwrap_or_else(|| default_theme())
    }
}

/// A chart's theme and style rules, as a request or a restyle carries them.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Appearance<'a> {
    #[serde(default, borrow, deserialize_with = "present")]
    pub theme: Option<&'a RawValue>,
    #[serde(default, borrow, rename = "styleRules", deserialize_with = "present")]
    pub style_rules: Option<&'a RawValue>,
}

/// Why an appearance was refused. A render reports only the code; the
/// `theme` operation reports the path and reason as well.
pub(crate) struct Refusal {
    pub code: Error,
    pub reason: ThemeError,
}

impl Appearance<'_> {
    /// Resolve the theme and compile the style rules against it.
    pub(crate) fn resolve(
        &self,
        chart: Chart,
    ) -> Result<(Option<ResolvedTheme>, Option<StyleRules>), Refusal> {
        let theme = |reason| Refusal {
            code: "invalidTheme",
            reason,
        };
        let rules = |reason| Refusal {
            code: "invalidStyleRules",
            reason,
        };
        let mut resolved = self
            .theme
            .map(|raw| theme::parse(raw.get()).and_then(|value| theme::resolve(&value)))
            .transpose()
            .map_err(theme)?;
        let Some(raw) = self.style_rules else {
            let rules = resolved.as_ref().and_then(StyleRules::baseline);
            return Ok((resolved, rules));
        };
        let value = theme::parse(raw.get()).map_err(rules)?;
        let base = resolved.get_or_insert_with(|| default_theme().clone());
        let fields: &[&str] = match chart {
            Chart::Line => &["id", "x", "y", "value", "index"],
            Chart::Bar => &["id", "category", "value", "index"],
        };
        let mut compiled = StyleRules::compile(&value, base, fields).map_err(rules)?;
        base.diagnostics.append(&mut compiled.diagnostics);
        Ok((resolved, Some(compiled)))
    }
}

pub(super) trait AdmittedRow {
    fn admit(&self) -> Result<(), Error>;
}
impl AdmittedRow for LineRow {
    fn admit(&self) -> Result<(), Error> {
        if valid_id(&self.id) {
            Ok(())
        } else {
            Err("invalidId")
        }
    }
}
impl AdmittedRow for BarRow {
    fn admit(&self) -> Result<(), Error> {
        if !valid_id(&self.id) {
            return Err("invalidId");
        }
        if !valid_category(&self.category) {
            return Err("invalidCategory");
        }
        if let Some(trace) = &self.bar_trace {
            trace.reconcile(self.value)?;
        }
        Ok(())
    }
}

pub(super) fn rows<T: serde::de::DeserializeOwned + AdmittedRow>(
    raw: &RawValue,
) -> Result<Vec<T>, Error> {
    let parsed: Vec<Object<T>> = serde_json::from_str(raw.get()).map_err(|_| "invalidInput")?;
    if parsed.len() > 50_000 {
        return Err("tooManyRows");
    }
    parsed
        .into_iter()
        .map(|row| {
            row.0.admit()?;
            Ok(row.0)
        })
        .collect()
}

pub fn parse(bytes: &[u8]) -> Result<Request, Error> {
    let Object(req): Object<Envelope> =
        serde_json::from_slice(bytes).map_err(|_| "invalidInput")?;
    let chart = req.chart;
    finish::<false>(req, chart)
}

// A connected path shares line geometry. Admit only paired,
// finite points in authored order, before capacity can trim a bad row.
pub(crate) fn connected(bytes: &[u8]) -> Result<Request, Error> {
    #[derive(Deserialize)]
    enum Connected {
        #[serde(rename = "connected-scatterplot")]
        Path,
    }
    let Object(mut req): Object<Envelope<Connected>> =
        serde_json::from_slice(bytes).map_err(|_| "invalidInput")?;
    if req.forecast_steps.is_some()
        || req.event_time.is_some()
        || req.aggregate.is_some()
        || req.annotations.is_some()
    {
        return Err("invalidConnectedRequest");
    }
    req.title
        .get_or_insert_with(TitleInput::default)
        .text
        .get_or_insert_with(|| "Connected scatterplot".into());
    finish::<true>(req, Chart::Line)
}

fn finish<const CONNECTED: bool>(
    req: Envelope<'_, impl Sized>,
    chart: Chart,
) -> Result<Request, Error> {
    if req.version != 4 {
        return Err("unsupportedVersion");
    }
    let axes = match req.axes {
        None => AxesInput::default(),
        Some(FlagOr::Flag(draw)) => AxesInput {
            x: Some(FlagOr::Flag(draw)),
            y: Some(FlagOr::Flag(draw)),
        },
        Some(FlagOr::Config(axes)) => axes,
    };
    let (x_axis, y_axis) = (AxisInput::read(axes.x)?, AxisInput::read(axes.y)?);
    let (x_extent, y_extent) = (x_axis.extent, y_axis.extent);
    let title = req.title.unwrap_or_default();
    if ![req.plot.width, req.plot.height]
        .iter()
        .all(|&n| n > 0.0 && n <= 16_384.0)
    {
        return Err("invalidPlot");
    }
    if req.capacity.is_some_and(|n| !(1..=50_000).contains(&n)) {
        return Err("invalidCapacity");
    }
    if req
        .forecast_steps
        .is_some_and(|n| !(1..=256).contains(&n) || !matches!(chart, Chart::Line))
    {
        return Err("invalidForecastSteps");
    }
    let mut ids = std::collections::BTreeSet::new();
    let annotations = req.annotations.unwrap_or_default();
    if annotations.len() > 32
        || annotations
            .iter()
            .any(|Object(a)| !a.valid(chart) || !ids.insert(&a.id))
    {
        return Err("invalidAnnotation");
    }
    let units = req.units.map(|v| v.0);
    if units.as_ref().is_some_and(|units| {
        CONNECTED
            || !units.valid(chart)
            || (units.y.is_some() && req.aggregate.as_ref().is_some_and(|a| a.0.counts_rows()))
    }) {
        return Err("invalidInput");
    }
    // Direction arrows describe a straight chord, never a step's two or three legs.
    let curve = req.curve.filter(|c| *c != Curve::Linear);
    if (CONNECTED && req.curve.is_some()) || (curve.is_some() && req.direction == Some(true)) {
        return Err("invalidInput");
    }
    if (CONNECTED || matches!(chart, Chart::Bar))
        && (req.direct_label.is_some() || req.fill_area.is_some() || req.area_opacity.is_some())
    {
        return Err("invalidInput");
    }
    let horizontal = req.orientation == Some(Orientation::Horizontal);
    let invalid = match chart {
        Chart::Line => {
            req.orientation.is_some() || req.sort.is_some_and(|sort| CONNECTED || sort != Sort::X)
        }
        Chart::Bar => {
            req.direction.is_some()
                || req.curve.is_some()
                || req.sort == Some(Sort::X)
                || if horizontal {
                    y_extent.is_some()
                } else {
                    x_extent.is_some()
                }
        }
    };
    if invalid {
        return Err("invalidInput");
    }
    if [x_extent, y_extent]
        .into_iter()
        .flatten()
        .any(|[lo, hi]| lo > hi)
    {
        return Err("invalidExtent");
    }
    if let Some(series) = &req.series {
        if CONNECTED
            || !matches!(chart, Chart::Line)
            || !(1..=32).contains(&series.len())
            || series.iter().any(|s| !valid_category(s))
            || series
                .iter()
                .collect::<std::collections::BTreeSet<_>>()
                .len()
                != series.len()
            || (req.aggregate.is_some() && req.capacity.is_some_and(|n| n < series.len()))
            || req.forecast_steps.is_some()
            || req.direction == Some(true)
        {
            return Err("invalidSeries");
        }
    }
    let series = req.series.unwrap_or_default();
    let fill_area = req.fill_area.unwrap_or(FillArea::All(false));
    if let FillArea::Named(keys) = &fill_area {
        if keys.len() > series.len()
            || keys.iter().any(|k| !series.contains(k))
            || keys.iter().collect::<std::collections::BTreeSet<_>>().len() != keys.len()
        {
            return Err("invalidSeries");
        }
    }
    let area_opacity = req.area_opacity.unwrap_or(0.3);
    if !(0.0..=1.0).contains(&area_opacity) {
        return Err("invalidInput");
    }
    let direct_label = match req.direct_label {
        None | Some(DirectLabel::Enabled(false)) => None,
        Some(DirectLabel::Enabled(true)) => Some((false, 11.0)),
        Some(DirectLabel::Config(Object(config))) => {
            let size = config.font_size.unwrap_or(11.0);
            if !(1.0..=96.0).contains(&size) {
                return Err("invalidInput");
            }
            Some((config.position == Some(Side::Start), size))
        }
    };
    let legend = req.legend.or_else(|| direct_label.map(|_| false));
    let mut rows = match chart {
        Chart::Line => Rows::Line(rows(req.rows)?),
        Chart::Bar => Rows::Bar(rows(req.rows)?),
    };
    if let Rows::Line(points) = &rows {
        check_series(&series, points)?;
    }
    if CONNECTED {
        if let Rows::Line(points) = &rows {
            if points.iter().any(|p| {
                p.x.is_none()
                    || p.y.is_none()
                    || p.lower_bounds.is_some()
                    || p.upper_bounds.is_some()
            }) {
                return Err("invalidConnectedPoint");
            }
        }
    }
    let mut stream = if req.event_time.is_some() || req.aggregate.is_some() {
        if !matches!(chart, Chart::Line) {
            return Err("lineIngestionRequiresLine");
        }
        Some(crate::line_stream::LineStream::new(
            req.event_time.map(|v| v.0),
            req.aggregate.map(|v| v.0),
            req.capacity,
        )?)
    } else {
        None
    };
    if let (Some(owner), Rows::Line(lines)) = (&mut stream, &mut rows) {
        let mut journal = owner.checkpoint();
        let released = owner.ingest(std::mem::take(lines), false, &[], &mut journal)?;
        *lines = released;
    }
    if let Some(cap) = req.capacity {
        match &mut rows {
            Rows::Line(rows) => trim(rows, cap),
            Rows::Bar(rows) => trim(rows, cap),
        }
    }
    let (theme, rules) = Appearance {
        theme: req.theme,
        style_rules: req.style_rules,
    }
    .resolve(chart)
    .map_err(|refusal| refusal.code)?;
    let intent = req
        .intent
        .map(read_intent)
        .transpose()
        .map_err(|_| "invalidIntent")?;
    if req.trajectory && !matches!(chart, Chart::Line) {
        return Err("invalidTrajectory");
    }
    Ok(Request {
        trajectory: CONNECTED || req.trajectory,
        measured_text: None,
        units,
        annotations: annotations.into_iter().map(|a| a.0).collect(),
        theme,
        rules,
        intent,
        chrome: Chrome {
            x: x_axis.draw.unwrap_or(true),
            y: y_axis.draw.unwrap_or(true),
            legend: legend.unwrap_or(true),
            title: title.draw.unwrap_or(true),
        },
        fill_area,
        area_opacity,
        direct_label,
        stream,
        capacity: req.capacity,
        chart,
        forecast_steps: req.forecast_steps,
        direction: req.direction.unwrap_or(false),
        x_extent,
        y_extent,
        labels: LabelInput {
            title: title.text,
            x_label: x_axis.label,
            y_label: y_axis.label,
            series_label: req.series_label,
        }
        .finish(chart, horizontal)?,
        sort: req.sort,
        curve,
        series,
        orientation: req.orientation,
        plot: req.plot,
        rows,
    })
}
