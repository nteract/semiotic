//! Histogram, heatmap and waterfall scenes for a retained rect presentation.
//!
//! A count owner reports which bins changed and a waterfall owner reports its
//! cumulative scene. This module turns either into keyed rectangles, ticks
//! and a caption, and names only the marks that differ from what a host last
//! received. Geometry, labels and color are decided here, once, for every
//! host and for the native writer.
//!
//! Formatting belongs to the view. The count and waterfall owners supply
//! raw measures, which also determine identity and semantic readings.
use super::Unit;
use crate::input::{Currency, Time};
use crate::Error;
use semiotic_chart_core::axis_labels::{solve, AxisLabelRequest, LabelInterval, LabelPlan};
use semiotic_chart_core::frames::{describe_layers, Layer, Origin};
use semiotic_chart_core::intent::{self, Aim, Entry, Intent, Status};
use semiotic_chart_core::object::Object;
use semiotic_chart_core::semantic::{decimal_label, js_number};
use semiotic_chart_core::theme::{
    self, default_theme, DataState, Datum, MarkKind, Painted, ResolvedRamp, ResolvedTheme,
    StyleRules, ThemeError,
};
use semiotic_chart_core::ticks;
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use serde_json::Value;
use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap};
use std::hash::Hash;

/// The members of a JSON object, each still as its own JSON text.
pub type Fields<'a> = BTreeMap<String, &'a RawValue>;

#[inline]
pub fn fields(text: &str) -> Option<Fields<'_>> {
    serde_json::from_str(text).ok()
}

/// A member read as `T`: `None` when it is absent or null, `Err` when it
/// is something else.
#[inline]
pub fn member<'a, T: Deserialize<'a>>(fields: &Fields<'a>, key: &str) -> Result<Option<T>, ()> {
    match fields.get(key) {
        None => Ok(None),
        Some(raw) if raw.get() == "null" => Ok(None),
        Some(raw) => serde_json::from_str(raw.get()).map(Some).map_err(|_| ()),
    }
}

#[inline]
fn required<'a, T: Deserialize<'a>>(fields: &Fields<'a>, key: &str) -> Option<T> {
    member(fields, key).ok().flatten()
}

/// One sort for every list here, so a module carries one copy of it.
#[inline]
fn order_by(count: usize, compare: &dyn Fn(usize, usize) -> Ordering) -> Vec<usize> {
    let mut order: Vec<usize> = (0..count).collect();
    order.sort_by(|a, b| compare(*a, *b));
    order
}

/// A refused operation. A refused theme or style rule also says where and why.
pub struct Refusal {
    pub error: Error,
    pub reason: Option<ThemeError>,
}

impl std::fmt::Debug for Refusal {
    #[inline]
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&String::from_utf8_lossy(&self.to_json()))
    }
}

impl From<Error> for Refusal {
    #[inline]
    fn from(error: Error) -> Self {
        Self {
            error,
            reason: None,
        }
    }
}

impl Refusal {
    /// `{error}`, or `{error, code, path, detail}` for a theme, a rule or an
    /// intent.
    #[inline]
    pub fn to_json(&self) -> Vec<u8> {
        let mut report = serde_json::Map::new();
        report.insert("error".into(), self.error.into());
        if let Some(reason) = &self.reason {
            report.insert("code".into(), reason.code.into());
            report.insert("path".into(), reason.path.as_str().into());
            report.insert("detail".into(), reason.detail.as_str().into());
        }
        Value::Object(report).to_string().into_bytes()
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Histogram,
    Heatmap,
    Waterfall,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Aggregation {
    Count,
    Sum,
    Mean,
}

impl Aggregation {
    #[inline]
    fn named(name: &str) -> Option<Self> {
        match name {
            "count" => Some(Self::Count),
            "sum" => Some(Self::Sum),
            "mean" => Some(Self::Mean),
            _ => None,
        }
    }
    #[inline]
    fn name(self) -> &'static str {
        match self {
            Self::Count => "count",
            Self::Sum => "sum",
            Self::Mean => "mean",
        }
    }
    #[inline]
    fn metric(self) -> &'static str {
        match self {
            Self::Count => "Count",
            Self::Sum => "Sum",
            Self::Mean => "Mean",
        }
    }
}

#[derive(Clone, Copy, Serialize, PartialEq)]
pub struct Size {
    pub width: f64,
    pub height: f64,
}

/// What a host asks to see. The owner has its own request; this one carries
/// only what decides presentation.
pub struct Request<'a> {
    pub chart: Kind,
    pub plot: Option<Size>,
    pub title: Option<String>,
    pub description: Option<String>,
    pub theme: Option<&'a str>,
    pub style_rules: Option<&'a str>,
    /// A count axis request, or a waterfall's `"step"` or `"time"`.
    x: Option<Value>,
    y: Option<Value>,
    x_field: Option<String>,
    y_field: Option<String>,
    value_field: Option<String>,
    category_field: Option<String>,
    aggregation: Option<Aggregation>,
    category_layout: Option<String>,
    positive_color: Option<String>,
    negative_color: Option<String>,
    connectors: bool,
    units: Option<&'a str>,
    /// The reader intent as written. [`read_intent`] reads it.
    pub intent: Option<&'a str>,
}

const REQUEST_FIELDS: &[&str] = &[
    "chart",
    "plot",
    "title",
    "description",
    "theme",
    "styleRules",
    "x",
    "y",
    "xField",
    "yField",
    "valueField",
    "categoryField",
    "aggregation",
    "categoryLayout",
    "positiveColor",
    "negativeColor",
    "connectors",
    "units",
    "intent",
];

impl<'a> Request<'a> {
    /// Read a request strictly: a member this view does not know is refused.
    #[inline]
    pub fn parse(text: &'a str) -> Result<Self, Error> {
        let members = fields(text).ok_or("invalidInput")?;
        if members
            .keys()
            .any(|key| !REQUEST_FIELDS.contains(&key.as_str()))
        {
            return Err("invalidInput");
        }
        let refuse = |()| "invalidInput";
        let text = |key| member::<String>(&members, key).map_err(refuse);
        let chart = match text("chart")?.as_deref() {
            Some("histogram") => Kind::Histogram,
            Some("heatmap") => Kind::Heatmap,
            Some("waterfall") => Kind::Waterfall,
            _ => return Err("invalidInput"),
        };
        let connectors = match members.get("connectors") {
            None => false,
            Some(raw) if chart == Kind::Waterfall => {
                serde_json::from_str(raw.get()).map_err(|_| "invalidInput")?
            }
            Some(_) => return Err("invalidInput"),
        };
        let plot = match member::<Value>(&members, "plot").map_err(refuse)? {
            None => None,
            Some(plot) => {
                let side = |key| plot.get(key).and_then(Value::as_f64).ok_or("invalidPlot");
                Some(Size {
                    width: side("width")?,
                    height: side("height")?,
                })
            }
        };
        let aggregation = match text("aggregation")? {
            None => None,
            Some(name) => Some(Aggregation::named(&name).ok_or("invalidInput")?),
        };
        // A theme and its rules are read later, by the theme engine itself.
        let raw = |key| {
            members
                .get(key)
                .map(|raw| raw.get())
                .filter(|raw| *raw != "null")
        };
        Ok(Self {
            chart,
            connectors,
            units: members.get("units").map(|value| value.get()),
            plot,
            title: text("title")?,
            description: text("description")?,
            theme: raw("theme"),
            style_rules: raw("styleRules"),
            // A null axis member is kept: it is not the same as an absent one.
            x: members
                .get("x")
                .map(|raw| serde_json::from_str(raw.get()))
                .transpose()
                .map_err(|_| "invalidInput")?,
            y: members
                .get("y")
                .map(|raw| serde_json::from_str(raw.get()))
                .transpose()
                .map_err(|_| "invalidInput")?,
            x_field: text("xField")?,
            y_field: text("yField")?,
            value_field: text("valueField")?,
            category_field: text("categoryField")?,
            aggregation,
            category_layout: text("categoryLayout")?,
            positive_color: text("positiveColor")?,
            negative_color: text("negativeColor")?,
            // Null is not an absent intent: the intent reader refuses it.
            intent: members.get("intent").map(|raw| raw.get()),
        })
    }
}

impl Request<'_> {
    /// Whether the request sets the category layout itself.
    #[inline]
    pub fn authored_layout(&self) -> bool {
        self.category_layout.is_some()
    }
}

/// Read a request's `intent` member. A refusal names the member at fault.
#[inline]
pub fn read_intent(raw: Option<&str>) -> Result<Option<Intent>, Refusal> {
    let Some(raw) = raw else {
        return Ok(None);
    };
    let value: Value = serde_json::from_str(raw).map_err(|_| "invalidInput")?;
    match Intent::read(&value, "intent") {
        Ok(intent) => Ok(Some(intent)),
        // An intent refusal has the three members a theme refusal has.
        Err(refused) => Err(Refusal {
            error: "invalidIntent",
            reason: Some(ThemeError {
                code: refused.code,
                path: refused.path,
                detail: refused.detail,
            }),
        }),
    }
}

/// The layout a stated aim asks of a histogram with categories: shares of a
/// bin read from a stack, and categories compare side by side.
fn layout_for(aim: Aim) -> Option<&'static str> {
    match aim.id() {
        "parts" => Some("stacked"),
        "groups" => Some("grouped"),
        _ => None,
    }
}

/// What a view did with an intent. `layout` is the category layout in use and
/// `authored` the one the request set itself, for a histogram with categories.
#[inline]
pub fn intent_receipt(
    intent: &Intent,
    kind: Kind,
    layout: Option<&'static str>,
    authored: bool,
) -> Value {
    let (layer, shape) = match kind {
        Kind::Histogram => ("bins", "distributionSummary"),
        Kind::Heatmap => ("cells", "distributionSummary"),
        Kind::Waterfall => ("steps", "orderedObservations"),
    };
    let mut facts = vec!["encodedValue", shape];
    if layout.is_some() {
        facts.push("categoryMembership");
    }
    // Stacked segments share a bin's total. Side by side they share nothing.
    if layout == Some("stacked") {
        facts.push("commonWhole");
    }
    let report = describe_layers(Origin::Static, vec![Layer::new(layer, &facts)]);
    let witnessed = |aim: Aim| {
        let matches = report.as_ref().map(|report| report.matches.as_slice());
        matches.is_ok_and(|matches| matches.iter().any(|found| found.frame == aim.id()))
    };
    let aims = intent.aims();
    let chooser = aims
        .iter()
        .position(|stated| layout_for(stated.aim).is_some());
    let entries: Vec<Entry> = aims
        .iter()
        .enumerate()
        .map(|(place, stated)| {
            let setting = |status| {
                let mut entry = Entry::new(stated, status);
                entry.levers.push(("categoryLayout".into(), layout.into()));
                entry
            };
            match (layout, layout_for(stated.aim)) {
                (Some(_), Some(_)) if authored => setting(Status::Overridden)
                    .because("The request sets categoryLayout itself, and that value stands."),
                (Some(_), Some(_)) if Some(place) == chooser => setting(Status::Set),
                (Some(_), Some(_)) => setting(Status::Yielded).because(format!(
                    "The layout follows {}, which comes first.",
                    chooser.map_or("an earlier aim", |first| aims[first].aim.id())
                )),
                _ => {
                    let missing = match (kind, layout_for(stated.aim)) {
                        (Kind::Histogram, Some(_)) => "The chart has no category field.",
                        _ => "No layer of this chart carries this reading.",
                    };
                    Entry::unserved(stated, witnessed(stated.aim), missing)
                }
            }
        })
        .collect();
    intent::receipt(intent, &entries)
}

/// The space around the plot for tick labels.
#[derive(Clone, Copy, PartialEq)]
pub struct Margin {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

const BUILT_IN_MARGIN: Margin = Margin {
    left: 48.0,
    top: 10.0,
    right: 20.0,
    bottom: 26.0,
};
const BUILT_IN_SERIES: &str = "#267582";
const BUILT_IN_UNCATEGORIZED: &str = "#68747d";
/// The fields of a rectangle a style rule may test.
const RULE_FIELDS: &[&str] = &["id", "category", "value", "index"];

/// A resolved appearance. Without a theme a chart keeps its built-in look.
pub struct Look {
    theme: Option<ResolvedTheme>,
    rules: Option<StyleRules>,
}

impl Look {
    #[inline]
    pub fn resolve(theme: Option<&str>, rules: Option<&str>) -> Result<Self, Refusal> {
        let refuse = |error: Error| {
            move |reason| Refusal {
                error,
                reason: Some(reason),
            }
        };
        let mut resolved = theme
            .map(|raw| theme::parse(raw).and_then(|value| theme::resolve(&value)))
            .transpose()
            .map_err(refuse("invalidTheme"))?;
        let rules = match rules {
            None => resolved.as_ref().and_then(StyleRules::baseline),
            Some(raw) => {
                let value = theme::parse(raw).map_err(refuse("invalidStyleRules"))?;
                let base = resolved.as_ref().unwrap_or_else(|| default_theme());
                let mut compiled = StyleRules::compile(&value, base, RULE_FIELDS)
                    .map_err(refuse("invalidStyleRules"))?;
                if let Some(theme) = resolved.as_mut() {
                    theme.diagnostics.append(&mut compiled.diagnostics);
                }
                (!compiled.is_empty()).then_some(compiled)
            }
        };
        Ok(Self {
            theme: resolved,
            rules,
        })
    }

    #[inline]
    pub fn theme(&self) -> Option<&ResolvedTheme> {
        self.theme.as_ref()
    }

    /// Tick label widths were measured at eleven pixels; a theme scales them.
    #[inline]
    pub fn tick_scale(&self) -> f64 {
        self.theme
            .as_ref()
            .map_or(1.0, |theme| theme.typography.tick_size / 11.0)
    }

    #[inline]
    pub fn margin(&self) -> Margin {
        let Some(theme) = &self.theme else {
            return BUILT_IN_MARGIN;
        };
        let tick = if theme.axis.tick.visible {
            theme.axis.tick.length
        } else {
            0.0
        };
        let size = theme.typography.tick_size;
        Margin {
            left: BUILT_IN_MARGIN.left.max((48.0 * self.tick_scale()).ceil()),
            bottom: BUILT_IN_MARGIN.bottom.max((tick + 3.0 + size + 4.0).ceil()),
            ..BUILT_IN_MARGIN
        }
    }

    #[inline]
    fn series(&self) -> String {
        self.theme.as_ref().map_or_else(
            || BUILT_IN_SERIES.to_owned(),
            |theme| theme.series().attr(theme.paint),
        )
    }

    /// A category's color: its rank among the categories present, or the
    /// neutral role for records with no category.
    #[inline]
    fn category(&self, category: Option<&str>, rank: usize) -> String {
        match (&self.theme, category) {
            (Some(theme), Some(_)) => theme.category(rank).attr(theme.paint),
            (Some(theme), None) => theme.colors.neutral.attr(theme.paint),
            (None, Some(name)) => {
                let hue = name
                    .chars()
                    .fold(0u32, |hue, ch| (hue * 31 + u32::from(ch)) % 360);
                format!("hsl({hue} 55% 39%)")
            }
            (None, None) => BUILT_IN_UNCATEGORIZED.to_owned(),
        }
    }

    /// A heatmap cell's color for a value on the scale from `min` to `max`.
    #[inline]
    fn heat(&self, value: f64, min: f64, max: f64) -> String {
        let share = if value < 0.0 {
            value / min
        } else if max != 0.0 {
            value / max
        } else {
            0.0
        };
        let Some(theme) = &self.theme else {
            let start = [227.0, 237.0, 237.0];
            let end = if value < 0.0 {
                [153.0, 62.0, 28.0]
            } else {
                [10.0, 84.0, 102.0]
            };
            let channel = |i: usize| js_round(start[i] + (end[i] - start[i]) * share);
            return format!("rgb({} {} {})", channel(0), channel(1), channel(2));
        };
        // A scale with negative values diverges around zero.
        let (ramp, at) = if min < 0.0 {
            let signed = if value < 0.0 { -share } else { share };
            (&theme.colors.diverging, 0.5 + signed / 2.0)
        } else {
            (&theme.colors.sequential, share)
        };
        sample(ramp, at)
    }

    /// A waterfall bar's color. The owner's own fill stands unless a theme
    /// applies and the author gave no color for that direction.
    #[inline]
    fn change(&self, gain: bool, owner: &str, authored: bool) -> String {
        match &self.theme {
            Some(theme) if !authored && gain => theme.colors.success.attr(theme.paint),
            Some(theme) if !authored => theme.colors.danger.attr(theme.paint),
            _ => owner.to_owned(),
        }
    }

    /// Apply the style rules to one rectangle. A rule's fill replaces the
    /// chart's own; its outline and opacity ride along as presentation.
    #[inline]
    fn styled(&self, mark: &mut Mark, index: usize, category: Option<&str>) {
        let Some(rules) = &self.rules else { return };
        let datum = Datum {
            id: &mark.id,
            value: Some(mark.value),
            category,
            index,
            ..Datum::default()
        };
        let Some(patch) = rules.style(&datum) else {
            return;
        };
        let theme = self.theme.as_ref().unwrap_or_else(|| default_theme());
        let mut painted = Painted::resolve(MarkKind::Fill, Some(&patch), theme, 0.0);
        if painted.stroke_from_mark {
            painted.stroke = Some(mark.fill.clone());
        }
        if let Some(fill) = painted.fill {
            mark.fill = fill;
        }
        let state = match painted.state {
            DataState::Settled => None,
            DataState::Pending => Some("pending"),
            DataState::Projected => Some("projected"),
        };
        let fold = |own: Option<f64>| match (own, painted.opacity) {
            (None, None) => None,
            (own, all) => Some(own.unwrap_or(1.0) * all.unwrap_or(1.0)),
        };
        let paint = MarkPaint {
            tile: painted
                .texture
                .as_ref()
                .map(|v| v.tile(painted.fill_opacity)),
            tile_opacity: painted.texture.as_ref().and(painted.opacity),
            stroke_opacity: painted
                .stroke
                .as_ref()
                .and_then(|_| fold(painted.stroke_opacity)),
            fill_opacity: fold(painted.fill_opacity),
            stroke: painted.stroke,
            stroke_width: painted.stroke_width,
            dash: painted.dash,
            state,
        };
        if paint != MarkPaint::default() {
            mark.paint = Some(paint);
        }
    }
}

/// Scheme names a theme may give in place of color stops.
const SCHEMES: &[(&str, &[u32])] = &[
    (
        "blues",
        &[
            0xf7fbff, 0xdeebf7, 0xc6dbef, 0x9ecae1, 0x6baed6, 0x4292c6, 0x2171b5, 0x08519c,
            0x08306b,
        ],
    ),
    (
        "greens",
        &[
            0xf7fcf5, 0xe5f5e0, 0xc7e9c0, 0xa1d99b, 0x74c476, 0x41ab5d, 0x238b45, 0x006d2c,
            0x00441b,
        ],
    ),
    (
        "greys",
        &[
            0xffffff, 0xf0f0f0, 0xd9d9d9, 0xbdbdbd, 0x969696, 0x737373, 0x525252, 0x252525,
            0x000000,
        ],
    ),
    (
        "oranges",
        &[
            0xfff5eb, 0xfee6ce, 0xfdd0a2, 0xfdae6b, 0xfd8d3c, 0xf16913, 0xd94801, 0xa63603,
            0x7f2704,
        ],
    ),
    (
        "purples",
        &[
            0xfcfbfd, 0xefedf5, 0xdadaeb, 0xbcbddc, 0x9e9ac8, 0x807dba, 0x6a51a3, 0x54278f,
            0x3f007d,
        ],
    ),
    (
        "reds",
        &[
            0xfff5f0, 0xfee0d2, 0xfcbba1, 0xfc9272, 0xfb6a4a, 0xef3b2c, 0xcb181d, 0xa50f15,
            0x67000d,
        ],
    ),
    (
        "viridis",
        &[
            0x440154, 0x472d7b, 0x3b528b, 0x2c728e, 0x21918c, 0x28ae80, 0x5ec962, 0xaddc30,
            0xfde725,
        ],
    ),
    (
        "rdbu",
        &[
            0x67001f, 0xb2182b, 0xd6604d, 0xf4a582, 0xfddbc7, 0xf7f7f7, 0xd1e5f0, 0x92c5de,
            0x4393c3, 0x2166ac, 0x053061,
        ],
    ),
    (
        "rdylbu",
        &[
            0xa50026, 0xd73027, 0xf46d43, 0xfdae61, 0xfee090, 0xffffbf, 0xe0f3f8, 0xabd9e9,
            0x74add1, 0x4575b4, 0x313695,
        ],
    ),
    (
        "brbg",
        &[
            0x543005, 0x8c510a, 0xbf812d, 0xdfc27d, 0xf6e8c3, 0xf5f5f5, 0xc7eae5, 0x80cdc1,
            0x35978f, 0x01665e, 0x003c30,
        ],
    ),
    (
        "piyg",
        &[
            0x8e0152, 0xc51b7d, 0xde77ae, 0xf1b6da, 0xfde0ef, 0xf7f7f7, 0xe6f5d0, 0xb8e186,
            0x7fbc41, 0x4d9221, 0x276419,
        ],
    ),
];

#[inline]
fn scheme(name: &str) -> Option<&'static [u32]> {
    SCHEMES
        .iter()
        .find(|(known, _)| known.eq_ignore_ascii_case(name))
        .map(|(_, stops)| *stops)
}

/// A heatmap needs stops for both ramps; a scheme name must be one listed.
#[inline]
fn check_ramps(theme: &ResolvedTheme) -> Result<(), Refusal> {
    for (path, ramp) in [
        ("colors.sequential", &theme.colors.sequential),
        ("colors.diverging", &theme.colors.diverging),
    ] {
        if let ResolvedRamp::Named(name) = ramp {
            if scheme(name).is_none() {
                let known: Vec<_> = SCHEMES.iter().map(|(name, _)| *name).collect();
                return Err(Refusal {
                    error: "invalidTheme",
                    reason: Some(ThemeError {
                        code: "unknownScheme",
                        path: path.to_owned(),
                        detail: format!(
                            "a heatmap draws color stops or one of: {}",
                            known.join(", ")
                        ),
                    }),
                });
            }
        }
    }
    Ok(())
}

/// The color a fraction of the way along a ramp, between its nearest stops.
#[inline]
fn sample(ramp: &ResolvedRamp, at: f64) -> String {
    let stops: Vec<[f64; 3]> = match ramp {
        ResolvedRamp::Stops(stops) => stops
            .iter()
            .map(|paint| {
                let color = paint.color;
                [f64::from(color.r), f64::from(color.g), f64::from(color.b)]
            })
            .collect(),
        ResolvedRamp::Named(name) => scheme(name)
            .unwrap_or(&[0xffffff, 0x000000])
            .iter()
            .map(|rgb| {
                [
                    f64::from((rgb >> 16) & 255),
                    f64::from((rgb >> 8) & 255),
                    f64::from(rgb & 255),
                ]
            })
            .collect(),
    };
    let at = if at.is_nan() { 0.0 } else { at.clamp(0.0, 1.0) };
    let position = at * (stops.len() - 1) as f64;
    let low = (position.floor() as usize).min(stops.len() - 1);
    let high = (low + 1).min(stops.len() - 1);
    let share = position - low as f64;
    let channel = |i: usize| js_round(stops[low][i] + (stops[high][i] - stops[low][i]) * share);
    format!(
        "#{:02x}{:02x}{:02x}",
        channel(0) as u8,
        channel(1) as u8,
        channel(2) as u8
    )
}

/// Round to the nearest integer, a half toward positive infinity.
#[inline]
fn js_round(value: f64) -> f64 {
    let floor = value.floor();
    if value - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    }
}

/// The smaller value; negative zero is below zero.
#[inline]
fn least(a: f64, b: f64) -> f64 {
    if a < b || (a == b && a.is_sign_negative()) {
        a
    } else {
        b
    }
}

#[inline]
fn json_text(text: &str) -> String {
    serde_json::to_string(text).expect("a string is JSON")
}

#[inline]
fn json_category(category: Option<&str>) -> String {
    category.map_or_else(|| "null".to_owned(), json_text)
}

/// Presentation a style rule adds to one rectangle. A rule's opacity for the
/// whole mark is folded into the fill and the outline: the rectangle's own
/// opacity belongs to a host's transitions.
#[derive(Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkPaint {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tile: Option<semiotic_chart_core::theme::Tile>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tile_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stroke: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stroke_width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stroke_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dash: Option<String>,
    /// `pending` or `projected`. The accessible name says so too.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<&'static str>,
}

/// One rectangle as a host draws it and reads it aloud.
#[derive(Clone, PartialEq, Serialize)]
pub struct Mark {
    /// The identity a host keeps across updates.
    pub id: String,
    /// A count chart's cell index in its grid.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bin: Option<usize>,
    /// A grouped histogram's category; `null` for records without one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<Option<String>>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// Where a bar grows from. A heatmap cell has none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub baseline: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub count: Option<u32>,
    pub value: f64,
    pub fill: String,
    /// One text per table column.
    pub cells: Vec<String>,
    /// Exact bin intervals for semantic rows and linking when the displayed
    /// bounds have units. IDs and change detection always use these bounds.
    #[serde(rename = "rawDimensions", skip_serializing_if = "Option::is_none")]
    pub raw_dimensions: Option<Vec<String>>,
    /// Original coordinate of a timed change, before applying a time unit.
    #[serde(skip)]
    time: Option<f64>,
    /// Marks that move together when a category enters or leaves.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// Changes exactly when the reading of this mark changes.
    pub fingerprint: String,
    /// The accessible name, when it is more than the columns and cells.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub paint: Option<MarkPaint>,
}

impl Mark {
    pub fn dimensions(&self, count: usize) -> &[String] {
        self.raw_dimensions
            .as_deref()
            .unwrap_or(&self.cells[..count])
    }

    /// Say a data state in words; it is never carried by appearance alone.
    #[inline]
    fn name_state(&mut self, columns: &[String]) {
        let Some(state) = self.paint.as_ref().and_then(|paint| paint.state) else {
            return;
        };
        let name = self.label.take().unwrap_or_else(|| {
            let parts: Vec<_> = columns
                .iter()
                .zip(&self.cells)
                .map(|(column, cell)| format!("{column} {cell}"))
                .collect();
            parts.join(", ")
        });
        self.label = Some(format!("{name}, {state}"));
    }
}

#[derive(Clone, PartialEq)]
pub struct Tick {
    pub at: f64,
    /// Categories and named steps use the label itself as their raw value.
    pub number: Option<f64>,
    pub label: String,
}

#[derive(Clone, Default, PartialEq)]
pub struct Ticks {
    pub x: Vec<Tick>,
    pub y: Vec<Tick>,
    /// Where zero crosses a signed value axis.
    pub zero: Option<f64>,
}

impl Ticks {
    /// The host supplies only text, never positions. Fit the new words with
    /// the same interval solver used for the portable labels.
    pub fn format(
        &mut self,
        look: &Look,
        x: Option<Vec<String>>,
        y: Option<Vec<String>>,
    ) -> Result<(), Error> {
        if x.as_ref().is_some_and(|v| v.len() != self.x.len())
            || y.as_ref().is_some_and(|v| v.len() != self.y.len())
        {
            return Err("invalidTickLabels");
        }
        let replace = |ticks: &mut Vec<Tick>, labels: Vec<String>| {
            let mut ticks = std::mem::take(ticks);
            for (tick, label) in ticks.iter_mut().zip(labels) {
                tick.label = label;
            }
            ticks.retain(|t| !t.label.is_empty());
            ticks
        };
        if let Some(labels) = x {
            self.x = thin_across(replace(&mut self.x, labels), look.tick_scale(), false);
        }
        if let Some(labels) = y {
            self.y = thin_down(replace(&mut self.y, labels), look.tick_scale());
        }
        Ok(())
    }

    /// Horizontal ticks are centered, even at the edges. A left-hand tick
    /// needs the whole label plus the theme's tick length.
    pub fn fit_units(&self, margin: &mut Margin, look: &Look, width: f64, x: bool, y: bool) {
        let size = |tick: &Tick| category_width(&tick.label) * look.tick_scale();
        if x {
            for tick in &self.x {
                let half = size(tick) / 2.;
                margin.left = margin.left.max(half - tick.at);
                margin.right = margin.right.max(half + tick.at - width);
            }
        }
        if y {
            let gap = look.theme().map_or(5., |theme| theme.axis.tick.length + 4.);
            for tick in &self.y {
                margin.left = margin.left.max(size(tick) + gap);
            }
        }
    }
}

/// Keep the labels that fit along an axis. `extent` gives each label's span.
#[inline]
fn thin(ticks: Vec<Tick>, gap: f64, extent: impl Fn(&Tick) -> (f64, f64)) -> Vec<Tick> {
    if ticks.len() < 2 {
        return ticks;
    }
    let labels = ticks
        .iter()
        .map(|tick| {
            let (start, end) = extent(tick);
            LabelInterval {
                start: (start * 64.0).floor() as i32,
                end: (end * 64.0).ceil() as i32,
                weight: 1,
                required: false,
            }
        })
        .collect();
    let request = AxisLabelRequest {
        gap: (gap * 64.0) as u32,
        plans: vec![LabelPlan { labels, penalty: 0 }],
    };
    match solve(&request) {
        Ok(result) => ticks
            .into_iter()
            .enumerate()
            .filter_map(|(i, tick)| result.selected.binary_search(&i).is_ok().then_some(tick))
            .collect(),
        Err(_) => ticks,
    }
}

/// The room a category label is allowed, as the static bar scene estimates
/// it. That estimate is private to the scene; calling it from here would
/// export it from every module built on this crate, so it is repeated.
#[inline]
fn category_width(text: &str) -> f64 {
    text.chars()
        .map(|c| match c {
            'M' | 'W' | '@' | '%' => 12,
            'A'..='Z' | 'm' | 'w' | '&' => 10,
            c if c.is_ascii() => 8,
            _ => 16,
        })
        .sum::<u32>() as f64
}

/// Thin labels written along a horizontal axis, centered on their position.
#[inline]
fn thin_across(ticks: Vec<Tick>, scale: f64, numeric: bool) -> Vec<Tick> {
    thin(ticks, 10.0, |tick| {
        let width = if numeric {
            7.0 * tick.label.chars().count() as f64
        } else {
            category_width(&tick.label)
        } * scale;
        (tick.at - width / 2.0, tick.at + width / 2.0)
    })
}

/// Thin labels stacked along a vertical axis: one line of text each.
#[inline]
fn thin_down(ticks: Vec<Tick>, scale: f64) -> Vec<Tick> {
    let half = 11.0 * scale / 2.0;
    thin(ticks, 2.0, |tick| (tick.at - half, tick.at + half))
}

/// Insertion order with keyed lookup. A replaced key keeps its place and a
/// removed key rejoins at the end, so patches name marks in arrival order.
struct Ordered<K, V> {
    slots: Vec<Option<(K, V)>>,
    index: HashMap<K, usize>,
}

impl<K: Clone + Eq + Hash, V> Ordered<K, V> {
    #[inline]
    fn new() -> Self {
        Self {
            slots: Vec::new(),
            index: HashMap::new(),
        }
    }
    #[inline]
    fn contains(&self, key: &K) -> bool {
        self.index.contains_key(key)
    }
    #[inline]
    fn get(&self, key: &K) -> Option<&V> {
        let slot = *self.index.get(key)?;
        self.slots[slot].as_ref().map(|(_, value)| value)
    }
    #[inline]
    fn get_mut(&mut self, key: &K) -> Option<&mut V> {
        let slot = *self.index.get(key)?;
        self.slots[slot].as_mut().map(|(_, value)| value)
    }
    #[inline]
    fn insert(&mut self, key: K, value: V) {
        match self.index.get(&key) {
            Some(&slot) => self.slots[slot] = Some((key, value)),
            None => {
                self.index.insert(key.clone(), self.slots.len());
                self.slots.push(Some((key, value)));
            }
        }
    }
    #[inline]
    fn remove(&mut self, key: &K) -> Option<V> {
        let slot = self.index.remove(key)?;
        let value = self.slots[slot].take().map(|(_, value)| value);
        if self.slots.len() > 32 && self.slots.len() > 2 * self.index.len() {
            self.slots.retain(Option::is_some);
            for (slot, entry) in self.slots.iter().enumerate() {
                if let Some((key, _)) = entry {
                    self.index.insert(key.clone(), slot);
                }
            }
        }
        value
    }
    #[inline]
    fn keys(&self) -> impl Iterator<Item = &K> {
        self.slots
            .iter()
            .filter_map(|slot| slot.as_ref().map(|(key, _)| key))
    }
}

/// Bins may contain amounts or timestamps. The measure of a bin or a
/// waterfall change can be money. A frequency always counts observations.
#[derive(Deserialize)]
#[serde(untagged)]
enum Coordinate {
    Time(Object<Time>),
    Money(Object<Currency>),
}

impl Coordinate {
    fn unit(&self) -> Unit<'_> {
        match self {
            Self::Time(time) => Unit::Time(&time.0),
            Self::Money(money) => Unit::Currency(&money.0),
        }
    }

    fn valid(&self) -> bool {
        match self {
            Self::Time(time) => time.0.valid(),
            Self::Money(money) => money.0.valid(),
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct Units {
    #[serde(default, deserialize_with = "crate::input::present")]
    x: Option<Coordinate>,
    #[serde(default, deserialize_with = "crate::input::present")]
    y: Option<Coordinate>,
    #[serde(default, deserialize_with = "crate::input::present")]
    value: Option<Object<Currency>>,
}

impl Units {
    fn read(request: &Request) -> Result<Self, Error> {
        let Some(raw) = request.units else {
            return Ok(Self::default());
        };
        let Object(units) =
            serde_json::from_str::<Object<Self>>(raw).map_err(|_| "invalidUnits")?;
        if (units.x.is_none() && units.y.is_none() && units.value.is_none())
            || units.x.iter().chain(&units.y).any(|unit| !unit.valid())
            || units.value.as_ref().is_some_and(|unit| !unit.0.valid())
        {
            return Err("invalidUnits");
        }
        Ok(units)
    }

    fn accepts(&self, x: &Axis, y: Option<&Axis>) -> bool {
        (self.x.is_none() || x.categories.is_none())
            && (self.y.is_none() || y.is_some_and(|axis| axis.categories.is_none()))
    }

    fn money(&self) -> Option<Unit<'_>> {
        self.value.as_ref().map(|amount| Unit::Currency(&amount.0))
    }
}

fn tick_text(unit: Option<Unit<'_>>, value: f64) -> String {
    unit.map_or_else(|| decimal_label(value), |u| u.label(value))
}

/// One side of a count grid as its owner resolved it.
#[derive(Clone)]
struct Axis {
    start: f64,
    step: f64,
    bins: usize,
    categories: Option<Vec<String>>,
    first_bin: Option<i64>,
}

impl Axis {
    #[inline]
    fn read(axis: &Value) -> Option<Self> {
        let categories = match axis.get("categories") {
            None | Some(Value::Null) => None,
            Some(labels) => Some(
                labels
                    .as_array()?
                    .iter()
                    .map(|label| label.as_str().map(String::from))
                    .collect::<Option<Vec<_>>>()?,
            ),
        };
        let first_bin = match axis.get("firstBin") {
            None | Some(Value::Null) => None,
            Some(first) => Some(first.as_i64()?),
        };
        let bins = usize::try_from(axis.get("bins")?.as_u64()?).ok()?;
        // Every bin has a label, and a grid has at least one bin.
        if bins == 0
            || categories
                .as_ref()
                .is_some_and(|labels| labels.len() != bins)
        {
            return None;
        }
        Some(Self {
            start: axis.get("start")?.as_f64()?,
            step: axis.get("step")?.as_f64()?,
            bins,
            categories,
            first_bin,
        })
    }
    #[inline]
    fn edge(&self, index: usize) -> f64 {
        match self.first_bin {
            None => self.start + index as f64 * self.step,
            Some(first) => (first as f64 + index as f64) * self.step,
        }
    }
    /// A bin's name in a table and an accessible label. Edges are exact.
    #[inline]
    fn interval(
        &self,
        index: usize,
        overflow: bool,
        include_upper: bool,
        unit: Option<Unit>,
    ) -> String {
        if let Some(categories) = &self.categories {
            return categories[index].clone();
        }
        let label = |edge| unit.map_or_else(|| js_number(edge), |u| u.label(edge));
        let lower = label(self.edge(index));
        let last = self.first_bin.is_none() && index == self.bins - 1;
        if overflow && last {
            return format!("≥ {lower}");
        }
        let close = if include_upper && last { "]" } else { ")" };
        format!("[{lower}, {}{close}", label(self.edge(index + 1)))
    }
    /// Let the label solver place short category names more densely than
    /// numeric boundaries, which must also leave room for the final edge.
    #[inline]
    fn ticks(
        &self,
        size: f64,
        reverse: bool,
        scale: f64,
        unit: Option<Unit>,
        custom: bool,
    ) -> Vec<Tick> {
        let bins = self.bins as f64;
        let spacing = match (&self.categories, reverse) {
            (None, _) => 88.,
            (Some(_), true) => 11. * scale + 2.,
            (Some(_), false) => 8. * scale + 10.,
        };
        let steps = (size / spacing).floor().max(1.0).min(bins) as usize;
        let place = |position: f64| if reverse { size - position } else { position };
        let ticks: Vec<Tick> = match &self.categories {
            Some(categories) => (0..steps)
                .map(|i| {
                    let index = if steps == 1 {
                        0.0
                    } else {
                        js_round(i as f64 * (bins - 1.0) / (steps as f64 - 1.0))
                    };
                    Tick {
                        at: place(size * (index + 0.5) / bins),
                        number: None,
                        label: categories[index as usize].clone(),
                    }
                })
                .collect(),
            None => (0..=steps)
                .map(|i| {
                    let index = js_round(i as f64 * bins / steps as f64);
                    let value = self.edge(index as usize);
                    Tick {
                        at: place(size * index / bins),
                        number: Some(value),
                        label: tick_text(unit, value),
                    }
                })
                .collect(),
        };
        if custom {
            ticks
        } else if reverse {
            thin_down(ticks, scale)
        } else {
            thin_across(ticks, scale, self.categories.is_none() && unit.is_none())
        }
    }
}

struct Group {
    bin: usize,
    category: Option<String>,
    count: u32,
    value: f64,
}

impl Group {
    #[inline]
    fn read(group: &Value) -> Option<Self> {
        let category = match group.get("category") {
            None | Some(Value::Null) => None,
            Some(name) => Some(name.as_str()?.to_owned()),
        };
        Some(Self {
            bin: usize::try_from(group.get("bin")?.as_u64()?).ok()?,
            category,
            count: u32::try_from(group.get("count")?.as_u64()?).ok()?,
            value: group.get("value")?.as_f64()?,
        })
    }
    #[inline]
    fn list(groups: Option<Vec<Value>>) -> Option<Option<Vec<Self>>> {
        match groups {
            None => Some(None),
            Some(groups) => groups
                .iter()
                .map(Self::read)
                .collect::<Option<_>>()
                .map(Some),
        }
    }
}

/// The two axes of a count grid, as a snapshot or a rebin reports them.
#[inline]
fn axes(members: &Fields) -> Option<(Axis, Option<Axis>)> {
    let x = Axis::read(&required::<Value>(members, "x")?)?;
    let y = match member::<Value>(members, "y").ok()? {
        None => None,
        Some(y) => Some(Axis::read(&y)?),
    };
    Some((x, y))
}

#[derive(Clone, Copy, Default)]
pub struct Totals {
    pub revision: u32,
    pub retained: u64,
    pub counted: u64,
    pub omitted: u64,
}

impl Totals {
    #[inline]
    fn read(members: &Fields) -> Option<Self> {
        Some(Self {
            revision: required(members, "revision")?,
            retained: required(members, "retained")?,
            counted: required(members, "counted")?,
            omitted: required(members, "omitted")?,
        })
    }
}

/// A cell, or a category within a cell. The category is `None` for an
/// ungrouped chart and for records without one.
type Key = (usize, Option<String>);

struct Record {
    count: u32,
    value: f64,
    /// Where a stacked segment starts, once its stack is laid out.
    base: Option<f64>,
}

#[derive(Default)]
struct Stack {
    categories: Vec<Option<String>>,
    high: f64,
    low: f64,
}

#[inline]
fn compare_category(a: &Option<String>, b: &Option<String>) -> Ordering {
    match (a, b) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Less,
        (Some(_), None) => Ordering::Greater,
        // The order a host sorts its own strings in: UTF-16 code units.
        (Some(a), Some(b)) => a.encode_utf16().cmp(b.encode_utf16()),
    }
}

#[inline]
fn sort_categories(categories: &mut Vec<Option<String>>) {
    let order = order_by(categories.len(), &|a, b| {
        compare_category(&categories[a], &categories[b])
    });
    *categories = order.into_iter().map(|at| categories[at].take()).collect();
}

/// The power of two a magnitude is scaled against.
#[inline]
fn exponent(magnitude: f64) -> i32 {
    magnitude.log2().ceil() as i32
}

#[inline]
fn power_of_two(exponent: i32) -> f64 {
    match exponent {
        1024.. => f64::INFINITY,
        -1022..=1023 => f64::from_bits(((exponent + 1023) as u64) << 52),
        -1074..=-1023 => f64::from_bits(1u64 << (exponent + 1074)),
        _ => 0.0,
    }
}

/// How many magnitudes need each power of two, in ascending order. A double
/// has about two thousand exponents, so the list stays short.
type Tally = Vec<(i32, usize)>;

#[inline]
fn tally(counts: &mut Tally, key: i32, add: bool) {
    match (counts.binary_search_by_key(&key, |entry| entry.0), add) {
        (Ok(at), true) => counts[at].1 += 1,
        (Err(at), true) => counts.insert(at, (key, 1)),
        (Ok(at), false) => {
            counts[at].1 -= 1;
            if counts[at].1 == 0 {
                counts.remove(at);
            }
        }
        (Err(_), false) => {}
    }
}

/// The largest power of two any tallied magnitude needs.
#[inline]
fn scale_extent(counts: &Tally) -> f64 {
    counts
        .last()
        .map_or(0.0, |&(key, _)| power_of_two(key).min(f64::MAX))
}

/// What one presentation changes for a host.
pub struct Delta {
    /// The upserts name every mark of the scene.
    pub replace: bool,
    keys: Vec<Key>,
    pub remove: Vec<String>,
    /// The drawing and reading order, when a scene sets it.
    pub order: Option<Vec<String>>,
    /// Ticks or the value scale moved.
    pub axes: bool,
}

pub struct CountScene {
    units: Units,
    heat: bool,
    grouped: bool,
    stacked: bool,
    auto_x: bool,
    automatic: bool,
    aggregation: Aggregation,
    pub columns: Vec<String>,
    x: Axis,
    y: Option<Axis>,
    records: Ordered<Key, Record>,
    marks: HashMap<Key, Mark>,
    /// How many records each category has, and which changed since the last
    /// presentation.
    categories: HashMap<Option<String>, usize>,
    changed_categories: bool,
    /// Present categories in order, records without one first.
    category_order: Vec<Option<String>>,
    stacks: HashMap<usize, Stack>,
    dirty_stacks: Ordered<usize, ()>,
    positive: Tally,
    negative: Tally,
    minimum: Option<f64>,
    maximum: Option<f64>,
    pub totals: Totals,
    dirty: Ordered<Key, ()>,
    axes_changed: bool,
    initial: bool,
}

#[inline]
fn absent(axis: Option<&Value>, key: &str) -> bool {
    !matches!(axis.and_then(|axis| axis.get(key)), Some(value) if !value.is_null())
}

impl CountScene {
    #[inline]
    fn open(request: &Request, intent: Option<&Intent>, snapshot: &str) -> Result<Self, Error> {
        let heat = request.chart == Kind::Heatmap;
        let authored = request.category_layout.as_deref();
        if !matches!(authored, None | Some("stacked" | "grouped")) {
            return Err("invalidCategoryLayout");
        }
        let grouped = !heat && request.category_field.is_some();
        // A layout in the request stands. Without one, the first stated aim
        // that a layout serves chooses it.
        let wanted = || {
            let aims = intent.filter(|_| grouped)?.aims();
            aims.iter().find_map(|stated| layout_for(stated.aim))
        };
        let layout = authored.or_else(wanted).unwrap_or("stacked");
        let aggregation = request
            .aggregation
            .unwrap_or(if request.value_field.is_some() {
                Aggregation::Sum
            } else {
                Aggregation::Count
            });
        // A start that is present, even as null, is an authored origin.
        let free = |axis: Option<&Value>| {
            axis.and_then(|axis| axis.get("start")).is_none() && absent(axis, "categories")
        };
        let auto_x = free(request.x.as_ref());
        let mut columns = vec![request.x_field.clone().unwrap_or_else(|| "X".into())];
        if heat {
            columns.push(request.y_field.clone().unwrap_or_else(|| "Y".into()));
        }
        if let Some(field) = request.category_field.as_ref().filter(|_| grouped) {
            columns.push(field.clone());
        }
        columns.push("Count".into());
        if aggregation != Aggregation::Count {
            let of = request
                .value_field
                .as_ref()
                .map_or_else(String::new, |field| format!(" of {field}"));
            columns.push(format!("{}{of}", aggregation.metric()));
        }
        // The grid can have a million cells; read its two lists directly.
        let frame = fields(snapshot).ok_or("invalidSnapshot")?;
        let (x, y) = axes(&frame).ok_or("invalidSnapshot")?;
        let totals = Totals::read(&frame).ok_or("invalidSnapshot")?;
        let counts: Vec<u32> = required(&frame, "counts").ok_or("invalidSnapshot")?;
        let values: Option<Vec<f64>> = member(&frame, "values").map_err(|()| "invalidSnapshot")?;
        let groups = member(&frame, "groups")
            .ok()
            .and_then(Group::list)
            .ok_or("invalidSnapshot")?;
        if heat != y.is_some() || grouped != groups.is_some() {
            return Err("invalidSnapshot");
        }
        let units = Units::read(request)?;
        if !units.accepts(&x, y.as_ref())
            || (units.value.is_some() && (aggregation == Aggregation::Count || values.is_none()))
        {
            return Err("invalidUnits");
        }
        let mut scene = Self {
            units,
            heat,
            grouped,
            stacked: grouped && layout == "stacked",
            auto_x,
            automatic: auto_x || (heat && free(request.y.as_ref())),
            aggregation,
            columns,
            x,
            y,
            records: Ordered::new(),
            marks: HashMap::new(),
            categories: HashMap::new(),
            changed_categories: false,
            category_order: Vec::new(),
            stacks: HashMap::new(),
            dirty_stacks: Ordered::new(),
            positive: Tally::new(),
            negative: Tally::new(),
            minimum: None,
            maximum: None,
            totals,
            dirty: Ordered::new(),
            axes_changed: false,
            initial: true,
        };
        match groups {
            Some(groups) => {
                for group in groups {
                    scene.save((group.bin, group.category), group.count, group.value);
                }
            }
            None => {
                for (bin, &count) in counts.iter().enumerate() {
                    if count != 0 {
                        let value = values
                            .as_ref()
                            .and_then(|values| values.get(bin).copied())
                            .unwrap_or(f64::from(count));
                        scene.save((bin, None), count, value);
                    }
                }
            }
        }
        Ok(scene)
    }

    /// Read the whole receipt before changing anything.
    #[inline]
    fn apply(&mut self, receipt: &str) -> Result<(), Error> {
        let refuse = "invalidReceipt";
        let update = fields(receipt).ok_or(refuse)?;
        let totals = Totals::read(&update).ok_or(refuse)?;
        let changes: Vec<(usize, u32)> = required(&update, "changes").ok_or(refuse)?;
        let value_changes: Option<Vec<(usize, f64)>> =
            member(&update, "valueChanges").map_err(|()| refuse)?;
        let group_changes = member(&update, "groupChanges")
            .ok()
            .and_then(Group::list)
            .ok_or(refuse)?;
        let rebinned = match member::<&RawValue>(&update, "axes").map_err(|()| refuse)? {
            None => None,
            Some(raw) => {
                let (x, y) = fields(raw.get()).as_ref().and_then(axes).ok_or(refuse)?;
                if y.is_some() != self.heat || !self.units.accepts(&x, y.as_ref()) {
                    return Err(refuse);
                }
                Some((x, y))
            }
        };
        if let Some((x, y)) = rebinned {
            self.x = x;
            self.y = y;
            self.axes_changed = true;
        }
        if self.grouped {
            for group in group_changes.unwrap_or_default() {
                self.save((group.bin, group.category), group.count, group.value);
            }
        } else {
            // A later entry for the same bin wins and keeps the first place.
            let mut bins: Ordered<usize, (Option<u32>, Option<f64>)> = Ordered::new();
            for (bin, count) in changes {
                let value = bins.get(&bin).and_then(|entry| entry.1);
                bins.insert(bin, (Some(count), value));
            }
            for (bin, value) in value_changes.unwrap_or_default() {
                let count = bins.get(&bin).and_then(|entry| entry.0);
                bins.insert(bin, (count, Some(value)));
            }
            let changed: Vec<_> = bins
                .keys()
                .map(|bin| (*bin, *bins.get(bin).expect("listed bin")))
                .collect();
            for (bin, (count, value)) in changed {
                let key = (bin, None);
                let prior = self.records.get(&key);
                let count = count.or(prior.map(|record| record.count)).unwrap_or(0);
                let value = if self.aggregation == Aggregation::Count {
                    f64::from(count)
                } else {
                    value.or(prior.map(|record| record.value)).unwrap_or(0.0)
                };
                self.save(key, count, value);
            }
        }
        self.totals = totals;
        Ok(())
    }

    #[inline]
    fn track(&mut self, category: &Option<String>, value: f64, add: bool) {
        if self.grouped {
            if add {
                *self.categories.entry(category.clone()).or_default() += 1;
            } else if let Some(count) = self.categories.get_mut(category) {
                *count -= 1;
                if *count == 0 {
                    self.categories.remove(category);
                }
            }
            self.changed_categories = true;
        }
        // A stack is scaled as a whole, once its segments are placed.
        if !self.stacked && value != 0.0 {
            let side = if value < 0.0 {
                &mut self.negative
            } else {
                &mut self.positive
            };
            tally(side, exponent(value.abs()), add);
        }
    }

    #[inline]
    fn save(&mut self, key: Key, count: u32, value: f64) {
        let prior = self.records.get(&key).map(|record| record.value);
        if let Some(prior) = prior {
            self.track(&key.1, prior, false);
        }
        if count != 0 {
            self.track(&key.1, value, true);
            self.records.insert(
                key.clone(),
                Record {
                    count,
                    value,
                    base: None,
                },
            );
        } else {
            self.records.remove(&key);
        }
        if prior.is_some() || count != 0 {
            self.dirty.insert(key.clone(), ());
        }
        if self.stacked {
            let stack = self.stacks.entry(key.0).or_default();
            let at = stack
                .categories
                .iter()
                .position(|category| *category == key.1);
            match (count != 0, at) {
                (true, None) => stack.categories.push(key.1),
                (false, Some(at)) => {
                    stack.categories.remove(at);
                }
                _ => {}
            }
            self.dirty_stacks.insert(key.0, ());
        }
    }

    /// Lay each changed stack out again from zero, category by category.
    #[inline]
    fn update_stacks(&mut self) {
        let bins: Vec<usize> = self.dirty_stacks.keys().copied().collect();
        self.dirty_stacks = Ordered::new();
        for bin in bins {
            let Some(mut stack) = self.stacks.remove(&bin) else {
                continue;
            };
            if stack.high != 0.0 {
                tally(&mut self.positive, exponent(stack.high), false);
            }
            if stack.low != 0.0 {
                tally(&mut self.negative, exponent(-stack.low), false);
            }
            stack.high = 0.0;
            stack.low = 0.0;
            sort_categories(&mut stack.categories);
            for category in &stack.categories {
                let key = (bin, category.clone());
                let record = self.records.get_mut(&key).expect("a stacked record");
                let base = if record.value < 0.0 {
                    stack.low
                } else {
                    stack.high
                };
                if record.base != Some(base) {
                    self.dirty.insert(key, ());
                }
                record.base = Some(base);
                if record.value < 0.0 {
                    stack.low += record.value;
                } else {
                    stack.high += record.value;
                }
            }
            if stack.high != 0.0 {
                tally(&mut self.positive, exponent(stack.high), true);
            }
            if stack.low != 0.0 {
                tally(&mut self.negative, exponent(-stack.low), true);
            }
            if !stack.categories.is_empty() {
                self.stacks.insert(bin, stack);
            }
        }
    }

    #[inline]
    fn record_id(&self, key: &Key) -> String {
        if self.grouped {
            format!("group:[{},{}]", key.0, json_category(key.1.as_deref()))
        } else {
            format!("bin:{}", key.0)
        }
    }

    #[inline]
    fn geometry(&self, key: &Key, look: &Look, plot: Size) -> Mark {
        let record = self.records.get(key).expect("a retained record");
        let (bin, category) = (key.0, &key.1);
        let (minimum, maximum) = (
            self.minimum.expect("a presented scale"),
            self.maximum.expect("a presented scale"),
        );
        let column = bin % self.x.bins;
        let cell_width = plot.width / self.x.bins as f64;
        let (mut left, mut width) = (column as f64 * cell_width, cell_width);
        let mut labels = vec![self.x.interval(column, self.heat, self.auto_x, None)];
        let (top, height, baseline, fill);
        if let (true, Some(y)) = (self.heat, &self.y) {
            let row = bin / self.x.bins;
            height = plot.height / y.bins as f64;
            top = plot.height - (row as f64 + 1.0) * height;
            labels.push(y.interval(row % y.bins, true, false, None));
            baseline = None;
            fill = look.heat(record.value, minimum, maximum);
        } else {
            if self.grouped {
                let slot = self
                    .category_order
                    .iter()
                    .position(|present| present == category)
                    .unwrap_or(0);
                if !self.stacked {
                    width /= self.category_order.len() as f64;
                    left += width * slot as f64;
                }
                labels.push(category.clone().unwrap_or_else(|| "Uncategorized".into()));
                // Records without a category sort first and take no color.
                let unnamed = usize::from(self.category_order.first() == Some(&None));
                fill = look.category(category.as_deref(), slot.saturating_sub(unnamed));
            } else {
                fill = look.series();
            }
            let scale = maximum.max(-minimum);
            let span = maximum / scale - minimum / scale;
            let pixels = |value: f64| plot.height * (maximum / scale - value / scale) / span;
            let base = record.base.unwrap_or(0.0);
            let start = pixels(base);
            let end = pixels(base + record.value);
            let mut y = least(start, end);
            let mut tall = (start - end).abs();
            if tall == 0.0 || tall.is_nan() {
                // An empty total still has a mark to focus and read.
                tall = 1f64.min(plot.height);
                y = least(y, plot.height - tall);
            }
            (top, height, baseline) = (y, tall, Some(start));
        }
        let id = if self.automatic {
            // A cell stands for a different interval after an automatic rebin.
            format!(
                "range:[{},{},{}]",
                json_text(&labels[0]),
                if self.heat {
                    json_text(&labels[1])
                } else {
                    "null".into()
                },
                if self.grouped {
                    json_category(category.as_deref())
                } else {
                    "null".into()
                }
            )
        } else {
            self.record_id(key)
        };
        let raw_dimensions =
            (self.units.x.is_some() || self.units.y.is_some()).then(|| labels.clone());
        labels.push(record.count.to_string());
        if self.aggregation != Aggregation::Count {
            labels.push(js_number(record.value));
        }
        let fingerprint = serde_json::to_string(&labels).expect("strings are JSON");
        if let Some(unit) = &self.units.x {
            labels[0] = self
                .x
                .interval(column, self.heat, self.auto_x, Some(unit.unit()));
        }
        if let (Some(unit), Some(axis)) = (&self.units.y, &self.y) {
            labels[1] = axis.interval(bin / self.x.bins, true, false, Some(unit.unit()));
        }
        if let Some(unit) = self.units.money() {
            *labels.last_mut().unwrap() = unit.label(record.value);
        }
        let mut mark = Mark {
            time: None,
            raw_dimensions,
            id,
            bin: Some(bin),
            category: self.grouped.then(|| category.clone()),
            x: left,
            y: top,
            width,
            height,
            baseline,
            count: Some(record.count),
            value: record.value,
            fill,
            fingerprint,
            cells: labels,
            group: self.grouped.then(|| json_category(category.as_deref())),
            label: None,
            paint: None,
        };
        look.styled(&mut mark, bin, category.as_deref());
        mark.name_state(&self.columns);
        mark
    }

    #[inline]
    fn present(&mut self, look: &Look, plot: Size, restyled: bool) -> Delta {
        let initial = std::mem::take(&mut self.initial);
        let axes_changed = std::mem::take(&mut self.axes_changed);
        let mut full = initial || axes_changed || restyled;
        if self.stacked {
            self.update_stacks();
        }
        if std::mem::take(&mut self.changed_categories) {
            let mut order: Vec<_> = self.categories.keys().cloned().collect();
            sort_categories(&mut order);
            if order != self.category_order {
                self.category_order = order;
                // Side-by-side slots move, and so does a theme's color order.
                full |= !self.stacked || look.theme().is_some();
            }
        }
        let lower = -scale_extent(&self.negative);
        let positive = scale_extent(&self.positive);
        let upper = if positive != 0.0 {
            positive
        } else if lower != 0.0 {
            0.0
        } else {
            1.0
        };
        let domain_changed = self.minimum != Some(lower) || self.maximum != Some(upper);
        self.minimum = Some(lower);
        self.maximum = Some(upper);
        let dirty = std::mem::replace(&mut self.dirty, Ordered::new());
        let mut removed: Ordered<String, ()> = Ordered::new();
        for key in dirty.keys() {
            if !self.records.contains(key) {
                if let Some(old) = self.marks.remove(key) {
                    removed.insert(old.id, ());
                }
            }
        }
        let replace = full || domain_changed;
        let keys: Vec<Key> = if replace {
            self.records.keys().cloned().collect()
        } else {
            dirty
                .keys()
                .filter(|key| self.records.contains(key))
                .cloned()
                .collect()
        };
        for key in &keys {
            let mark = self.geometry(key, look, plot);
            if let Some(old) = self.marks.insert(key.clone(), mark) {
                if old.id != self.marks[key].id {
                    removed.insert(old.id, ());
                }
            }
        }
        for key in &keys {
            removed.remove(&self.marks[key].id);
        }
        Delta {
            replace,
            keys,
            remove: removed.keys().cloned().collect(),
            order: None,
            axes: initial || axes_changed || restyled || (!self.heat && domain_changed),
        }
    }

    #[inline]
    fn ticks(&self, look: &Look, plot: Size, custom: [bool; 2]) -> Ticks {
        let scale = look.tick_scale();
        let x = self.x.ticks(
            plot.width,
            false,
            scale,
            self.units.x.as_ref().map(Coordinate::unit),
            custom[0],
        );
        if let Some(y) = self.y.as_ref().filter(|_| self.heat) {
            return Ticks {
                x,
                y: y.ticks(
                    plot.height,
                    true,
                    scale,
                    self.units.y.as_ref().map(Coordinate::unit),
                    custom[1],
                ),
                zero: None,
            };
        }
        let (minimum, maximum) = (self.minimum.unwrap_or(0.0), self.maximum.unwrap_or(1.0));
        let zero = (maximum != 0.0 && minimum != 0.0).then(|| {
            let scale = maximum.max(-minimum);
            plot.height * (maximum / scale) / (maximum / scale - minimum / scale)
        });
        let y = if look.theme().is_some() {
            value_ticks([minimum, maximum], plot.height, self.units.money())
        } else {
            // The built-in look names the ends of the scale, and zero between.
            let mut ends = vec![
                Tick {
                    at: plot.height,
                    label: tick_text(self.units.money(), minimum),
                    number: Some(minimum),
                },
                Tick {
                    at: 0.0,
                    label: tick_text(self.units.money(), maximum),
                    number: Some(maximum),
                },
            ];
            ends.extend(zero.map(|at| Tick {
                at,
                label: tick_text(self.units.money(), 0.0),
                number: Some(0.),
            }));
            ends
        };
        Ticks { x, y, zero }
    }

    #[inline]
    fn summary(&self) -> String {
        let totals = &self.totals;
        let mut text = format!(
            "{} of {} retained observations binned",
            totals.counted, totals.retained
        );
        if totals.omitted != 0 {
            text.push_str(&format!(", {} omitted", totals.omitted));
        }
        text.push('.');
        if self.heat {
            text.push_str(&format!(
                " Color shows {} on a scale from {} to {}.",
                self.aggregation.name(),
                tick_text(self.units.money(), self.minimum.unwrap_or(0.0)),
                tick_text(self.units.money(), self.maximum.unwrap_or(1.0))
            ));
        }
        text
    }

    /// Marks in reading order: by cell, then by category.
    #[inline]
    pub fn reading(&self) -> Vec<&Mark> {
        let keys: Vec<&Key> = self.marks.keys().collect();
        let order = order_by(keys.len(), &|a, b| {
            let (a, b) = (keys[a], keys[b]);
            a.0.cmp(&b.0).then_with(|| compare_category(&a.1, &b.1))
        });
        order.into_iter().map(|at| &self.marks[keys[at]]).collect()
    }
}

/// A themed value axis: the ends and the settled middle that fit.
#[inline]
fn value_ticks(domain: [f64; 2], height: f64, unit: Option<Unit>) -> Vec<Tick> {
    ticks(Some(domain), height, true, &|value| {
        tick_text(unit, value).len()
    })
    .into_iter()
    .map(|tick| Tick {
        at: tick.pixel,
        label: tick_text(unit, tick.value),
        number: Some(tick.value),
    })
    .collect()
}

struct ChangeRow {
    id: String,
    time: f64,
    value: Option<f64>,
    category: Option<String>,
}

struct ChangeMark {
    id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    baseline: f64,
    cum_end: f64,
    delta: f64,
    fill: String,
}

/// A waterfall owner's scene.
struct ChangeScene {
    revision: u32,
    y_domain: Option<[f64; 2]>,
    baseline: Option<f64>,
    rows: Vec<ChangeRow>,
    marks: Vec<ChangeMark>,
}

impl ChangeScene {
    #[inline]
    fn read(scene: &str) -> Option<Self> {
        let members = fields(scene)?;
        let text = |value: &Value, key: &str| value.get(key)?.as_str().map(String::from);
        let optional = |value: &Value, key: &str| match value.get(key) {
            None | Some(Value::Null) => Some(None),
            Some(member) => member.as_str().map(|text| Some(text.to_owned())),
        };
        let rows = required::<Vec<Value>>(&members, "rows")?
            .iter()
            .map(|row| {
                let value = match row.get("value") {
                    None | Some(Value::Null) => None,
                    Some(value) => Some(value.as_f64()?),
                };
                Some(ChangeRow {
                    id: text(row, "id")?,
                    time: row.get("time")?.as_f64()?,
                    value,
                    category: optional(row, "category")?,
                })
            })
            .collect::<Option<_>>()?;
        let marks = required::<Vec<Value>>(&members, "marks")?
            .iter()
            .map(|mark| {
                let number = |key: &str| mark.get(key)?.as_f64();
                Some(ChangeMark {
                    id: text(mark, "id")?,
                    x: number("x")?,
                    y: number("y")?,
                    width: number("width")?,
                    height: number("height")?,
                    baseline: number("baseline")?,
                    cum_end: number("cumEnd")?,
                    delta: number("delta")?,
                    fill: text(mark, "fill")?,
                })
            })
            .collect::<Option<_>>()?;
        Some(Self {
            revision: required(&members, "revision")?,
            y_domain: member(&members, "yDomain").ok()?,
            baseline: member(&members, "baseline").ok()?,
            rows,
            marks,
        })
    }
}

/// One retained change as a reader pages through it.
pub struct ChangeReading<'a> {
    pub id: &'a str,
    /// The time, or the step's name.
    pub time: Option<f64>,
    pub step: &'a str,
    pub value: Option<f64>,
    /// The drawn rectangle and the balance before and after it.
    pub mark: Option<(&'a Mark, f64, f64)>,
}

pub struct WaterfallScene {
    units: Units,
    timed: bool,
    connectors: bool,
    /// Whether the author chose the color of gains and of losses.
    positive: bool,
    negative: bool,
    scene: ChangeScene,
    marks: Vec<Mark>,
    /// Identities a host holds, in the order they were last drawn.
    presented: Vec<String>,
    pending: bool,
}

impl WaterfallScene {
    #[inline]
    fn open(request: &Request, snapshot: &str) -> Result<Self, Error> {
        let timed = match request.x.as_ref().map(Value::as_str) {
            None | Some(Some("step")) => false,
            Some(Some("time")) => true,
            _ => return Err("invalidPositions"),
        };
        let units = Units::read(request)?;
        if units.y.is_some()
            || units
                .x
                .as_ref()
                .is_some_and(|unit| !timed || !matches!(unit, Coordinate::Time(_)))
        {
            return Err("invalidUnits");
        }
        Ok(Self {
            units,
            timed,
            connectors: request.connectors,
            positive: request.positive_color.is_some(),
            negative: request.negative_color.is_some(),
            scene: ChangeScene::read(snapshot).ok_or("invalidSnapshot")?,
            marks: Vec::new(),
            presented: Vec::new(),
            pending: true,
        })
    }

    #[inline]
    fn apply(&mut self, scene: &str) -> Result<(), Error> {
        self.scene = ChangeScene::read(scene).ok_or("invalidReceipt")?;
        self.pending = true;
        Ok(())
    }

    #[inline]
    pub fn columns(&self) -> Vec<String> {
        let first = if self.timed { "Time" } else { "Step" };
        [first, "Change", "Before", "After"]
            .map(String::from)
            .to_vec()
    }

    #[inline]
    fn step<'a>(&self, row: &'a ChangeRow) -> std::borrow::Cow<'a, str> {
        if self.timed {
            self.units
                .x
                .as_ref()
                .map_or_else(|| js_number(row.time), |u| u.unit().label(row.time))
                .into()
        } else {
            row.category.as_deref().unwrap_or(&row.id).into()
        }
    }

    #[inline]
    fn present(&mut self, look: &Look, restyled: bool) -> Delta {
        if !std::mem::take(&mut self.pending) && !restyled {
            return Delta {
                replace: false,
                keys: Vec::new(),
                remove: Vec::new(),
                order: None,
                axes: false,
            };
        }
        let rows = index(self.scene.rows.iter().map(|row| row.id.as_str()));
        let columns = self.columns();
        let marks: Vec<Mark> = self
            .scene
            .marks
            .iter()
            .enumerate()
            .filter_map(|(index, mark)| {
                let row = &self.scene.rows[*rows.get(mark.id.as_str())?];
                let step = self.step(row);
                let amount = |n| {
                    self.units
                        .money()
                        .map_or_else(|| js_number(n), |u| u.label(n))
                };
                let (delta, before, after) = (
                    amount(mark.delta),
                    amount(mark.baseline),
                    amount(mark.cum_end),
                );
                let gain = mark.delta >= 0.0;
                let authored = if gain { self.positive } else { self.negative };
                let name = if self.timed {
                    js_number(row.time)
                } else {
                    json_text(&step)
                };
                let mut drawn = Mark {
                    id: mark.id.clone(),
                    bin: None,
                    category: None,
                    x: mark.x,
                    y: mark.y,
                    width: mark.width,
                    height: mark.height,
                    baseline: Some(if gain { mark.y + mark.height } else { mark.y }),
                    count: None,
                    value: mark.delta,
                    fill: look.change(gain, &mark.fill, authored),
                    raw_dimensions: None,
                    time: self.timed.then_some(row.time),
                    fingerprint: format!(
                        "[{name},{},{}]",
                        js_number(mark.delta),
                        js_number(mark.cum_end)
                    ),
                    label: Some(format!(
                        "{} · {step} · change {delta}, {before} to {after}",
                        row.id
                    )),
                    cells: vec![step.into_owned(), delta, before, after],
                    group: None,
                    paint: None,
                };
                look.styled(&mut drawn, index, row.category.as_deref());
                drawn.name_state(&columns);
                Some(drawn)
            })
            .collect();
        let order: Vec<String> = marks.iter().map(|mark| mark.id.clone()).collect();
        let current = index(order.iter().map(String::as_str));
        let remove = self
            .presented
            .iter()
            .filter(|id| !current.contains_key(id.as_str()))
            .cloned()
            .collect();
        self.presented = order.clone();
        self.marks = marks;
        Delta {
            replace: true,
            keys: Vec::new(),
            remove,
            order: Some(order),
            axes: true,
        }
    }

    #[inline]
    fn ticks(&self, look: &Look, plot: Size, custom: [bool; 2]) -> Ticks {
        let mut x = Vec::new();
        if !self.marks.is_empty() {
            let room = (plot.width / (8. * look.tick_scale() + 10.))
                .ceil()
                .max(1.0);
            let stride = (self.marks.len() as f64 / room).ceil().max(1.0) as usize;
            x = self
                .marks
                .iter()
                .step_by(stride)
                .map(|mark| Tick {
                    at: mark.x + mark.width / 2.0,
                    label: mark.cells[0].clone(),
                    number: mark.time,
                })
                .collect();
            if !custom[0] {
                x = thin_across(x, look.tick_scale(), self.timed && self.units.x.is_none());
            }
        }
        let amount = |n| {
            self.units
                .money()
                .map_or_else(|| js_number(n), |u| u.label(n))
        };
        let y = match self.scene.y_domain {
            None => Vec::new(),
            Some(domain) if look.theme().is_some() => {
                value_ticks(domain, plot.height, self.units.money())
            }
            Some([lo, hi]) if lo == hi => vec![Tick {
                at: plot.height / 2.0,
                label: amount(lo),
                number: Some(lo),
            }],
            Some([lo, hi]) => vec![
                Tick {
                    at: plot.height,
                    label: amount(lo),
                    number: Some(lo),
                },
                Tick {
                    at: 0.0,
                    label: amount(hi),
                    number: Some(hi),
                },
            ],
        };
        Ticks { x, y, zero: None }
    }

    #[inline]
    fn summary(&self) -> String {
        let start = self.scene.baseline.map_or_else(
            || "null".to_owned(),
            |n| {
                self.units
                    .money()
                    .map_or_else(|| js_number(n), |u| u.label(n))
            },
        );
        let retained = index(self.scene.rows.iter().map(|row| row.id.as_str()));
        format!(
            "Starting balance {start}. {} changes drawn from {} retained readings.",
            self.marks.len(),
            retained.len()
        )
    }

    #[inline]
    pub fn timed(&self) -> bool {
        self.timed
    }

    /// Every retained change in arrival order, drawn or not.
    #[inline]
    pub fn reading(&self) -> Vec<ChangeReading<'_>> {
        let drawn = index(self.marks.iter().map(|mark| mark.id.as_str()));
        let source = index(self.scene.marks.iter().map(|mark| mark.id.as_str()));
        self.scene
            .rows
            .iter()
            .map(|row| {
                let id = row.id.as_str();
                let mark = drawn.get(id).zip(source.get(id)).map(|(drawn, source)| {
                    let source = &self.scene.marks[*source];
                    (&self.marks[*drawn], source.baseline, source.cum_end)
                });
                ChangeReading {
                    id,
                    time: self.timed.then_some(row.time),
                    step: row.category.as_deref().unwrap_or(id),
                    value: row.value,
                    mark,
                }
            })
            .collect()
    }
}

/// Where each id sits in a list. A repeated id keeps its last place.
#[inline]
fn index<'a>(ids: impl Iterator<Item = &'a str>) -> HashMap<&'a str, usize> {
    ids.enumerate().map(|(at, id)| (id, at)).collect()
}

pub enum Scene {
    Count(Box<CountScene>),
    Waterfall(Box<WaterfallScene>),
}

impl Scene {
    #[inline]
    pub fn open(
        request: &Request,
        look: &Look,
        intent: Option<&Intent>,
        snapshot: &str,
    ) -> Result<Self, Refusal> {
        Ok(match request.chart {
            Kind::Waterfall => Self::Waterfall(Box::new(WaterfallScene::open(request, snapshot)?)),
            kind => {
                if let (Kind::Heatmap, Some(theme)) = (kind, look.theme()) {
                    check_ramps(theme)?;
                }
                Self::Count(Box::new(CountScene::open(request, intent, snapshot)?))
            }
        })
    }

    /// Whether this scene can take a look. A heatmap needs its color stops.
    #[inline]
    pub fn admits(&self, look: &Look) -> Result<(), Refusal> {
        match (self, look.theme()) {
            (Self::Count(scene), Some(theme)) if scene.heat => check_ramps(theme),
            _ => Ok(()),
        }
    }

    #[inline]
    pub fn apply(&mut self, receipt: &str) -> Result<(), Error> {
        match self {
            Self::Count(scene) => scene.apply(receipt),
            Self::Waterfall(scene) => scene.apply(receipt),
        }
    }

    #[inline]
    pub fn present(&mut self, look: &Look, plot: Size, restyled: bool) -> Delta {
        match self {
            Self::Count(scene) => scene.present(look, plot, restyled),
            Self::Waterfall(scene) => scene.present(look, restyled),
        }
    }

    /// The marks a presentation names, in the order a host applies them.
    #[inline]
    pub fn upserts(&self, delta: &Delta) -> Vec<&Mark> {
        match self {
            Self::Count(scene) => delta.keys.iter().map(|key| &scene.marks[key]).collect(),
            Self::Waterfall(scene) if delta.replace => scene.marks.iter().collect(),
            Self::Waterfall(_) => Vec::new(),
        }
    }

    /// Horizontal spans between drawn changes, in the owner's arrival order.
    pub fn waterfall_connectors(&self) -> impl Iterator<Item = (f64, f64, f64)> + '_ {
        let marks = match self {
            Self::Waterfall(scene) if scene.connectors => scene.scene.marks.as_slice(),
            _ => &[],
        };
        marks.windows(2).filter_map(|pair| {
            let (a, b) = (&pair[0], &pair[1]);
            if a.cum_end != b.baseline {
                return None;
            }
            let (from, to) = if a.x + a.width < b.x {
                (a.x + a.width, b.x)
            } else if b.x + b.width < a.x {
                (a.x, b.x + b.width)
            } else {
                return None;
            };
            // Match the live one-pixel stroke. At a turning point its outer
            // edge sits flush with both bars instead of poking past them.
            let end_at_top = a.delta >= 0.0;
            let start_at_top = b.delta < 0.0;
            let end = if end_at_top { a.y } else { a.y + a.height };
            let start = if start_at_top { b.y } else { b.y + b.height };
            let inset = match (end_at_top, start_at_top) {
                (true, true) => 0.5,
                (false, false) => -0.5,
                _ => 0.0,
            };
            Some((from, to, (end + start) / 2.0 + inset))
        })
    }

    /// Every mark of the scene in drawing order.
    #[inline]
    pub fn marks(&self) -> Vec<&Mark> {
        match self {
            Self::Count(scene) => scene.reading(),
            Self::Waterfall(scene) => scene.marks.iter().collect(),
        }
    }

    #[inline]
    pub fn unit_axes(&self) -> (bool, bool) {
        match self {
            Self::Count(s) => (
                s.units.x.is_some(),
                if s.heat {
                    s.units.y.is_some()
                } else {
                    s.units.value.is_some()
                },
            ),
            Self::Waterfall(s) => (s.units.x.is_some(), s.units.value.is_some()),
        }
    }

    #[inline]
    pub fn ticks(&self, look: &Look, plot: Size, custom: [bool; 2]) -> Ticks {
        match self {
            Self::Count(scene) => scene.ticks(look, plot, custom),
            Self::Waterfall(scene) => scene.ticks(look, plot, custom),
        }
    }

    #[inline]
    pub fn summary(&self) -> String {
        match self {
            Self::Count(scene) => scene.summary(),
            Self::Waterfall(scene) => scene.summary(),
        }
    }

    #[inline]
    pub fn columns(&self) -> Vec<String> {
        match self {
            Self::Count(scene) => scene.columns.clone(),
            Self::Waterfall(scene) => scene.columns(),
        }
    }

    #[inline]
    pub fn revision(&self) -> u32 {
        match self {
            Self::Count(scene) => scene.totals.revision,
            Self::Waterfall(scene) => scene.scene.revision,
        }
    }
}

impl CountScene {
    #[inline]
    pub fn heat(&self) -> bool {
        self.heat
    }
    /// A heatmap's color scale as legend entries, lowest value first: both
    /// ends, zero, and the values halfway between. Every heatmap scale holds
    /// zero, so a scale with values on one side of it lists that side in four steps.
    #[inline]
    pub fn value_key(&self, look: &Look) -> Vec<(String, String)> {
        let (Some(min), Some(max)) = (self.minimum, self.maximum) else {
            return Vec::new();
        };
        let stops = if min < 0.0 && max > 0.0 {
            [min, min / 2.0, 0.0, max / 2.0, max]
        } else {
            // One of the two ends is zero.
            let far = if min < 0.0 { min } else { max };
            let mut steps = [0.0, far / 4.0, far / 2.0, far * 0.75, far];
            if far < 0.0 {
                steps.reverse()
            }
            steps
        };
        stops
            .into_iter()
            .map(|value| {
                (
                    tick_text(self.units.money(), value),
                    look.heat(value, min, max),
                )
            })
            .collect()
    }
    #[inline]
    pub fn grouped(&self) -> bool {
        self.grouped
    }
    #[inline]
    pub fn stacked(&self) -> bool {
        self.stacked
    }
    #[inline]
    pub fn aggregation(&self) -> &'static str {
        self.aggregation.name()
    }
}
