//! Furniture for a chart whose marks a host draws itself: axes, a legend,
//! margins, series colors, style rules and what an intent asked of it.
//!
//! A mount knows its data. It names which scales are axes, which names are
//! legend entries and which records a style rule may test. This module decides
//! every tick, label, margin and color from that, the same way for every
//! chart, so no host measures or colors anything of its own.
//!
//! It builds no label intervals and calls no solver. Numeric ticks come from
//! the tick policy every other chart uses, and band labels are thinned by a
//! stride.
//!
//! Like the rect scene, every function is `#[inline]` and no type derives
//! `Deserialize`, so all of this is compiled into the view module and none
//! of it into the count and waterfall owners.
use super::rect::{Margin, Refusal, Size};
use super::ticks::{choose, Ticks, CANDIDATES};
use crate::Error;
use semiotic_chart_core::frames::{describe_layers, Layer, Origin};
use semiotic_chart_core::intent::{self, Aim, Entry, Intent, Status};
use semiotic_chart_core::theme::{
    self, default_theme, sizes, DataState, Datum, MarkKind, Painted, ResolvedRamp, ResolvedTheme,
    StyleRules, Swatch, ThemeError,
};
use semiotic_chart_core::{tick_label, ticks};
use serde_json::{Map, Value};

/// Axes one chart may carry: one on each side of each panel of a matrix.
pub const MAX_AXES: usize = 64;
/// Labels along one band axis.
pub const MAX_BAND_LABELS: usize = 4096;
/// Series a chart colors, whether or not its legend lists them.
pub const MAX_SERIES: usize = 256;
/// Labels a mount places itself, such as the spokes of a radar.
pub const MAX_NOTES: usize = 256;
/// Records a style rule is tested against, and values a ramp colors.
pub const MAX_RECORDS: usize = 65_536;
/// Rows a legend takes above the plot before it says how many it left out.
const LEGEND_ROWS: usize = 3;
/// Steps of a value ramp's legend.
const RAMP_STEPS: usize = 9;

const VALUE: &str = "encodedValue";
const GROUP: &str = "categoryMembership";
const ORDER: &str = "orderedObservations";
const LINK: &str = "linkedItems";
const DIRECTED: &str = "directedLinks";
const TRANSFER: &str = "transferAmounts";
const PARENT: &str = "parentChild";
const PLACE: &str = "geographicReference";
const WHOLE: &str = "commonWhole";
const SPREAD: &str = "distributionSummary";

type Layers = &'static [(&'static str, &'static [&'static str])];

/// A chart this view furnishes: the layers it draws and the facts each one
/// witnesses, as the handbook records them.
pub struct Chart {
    pub id: &'static str,
    layers: Layers,
    /// A stack, whose segments can be drawn as shares of their total.
    stack: bool,
    /// Colored along a value ramp, which needs color stops.
    pub ramp: bool,
}

const fn plain(id: &'static str, layers: Layers) -> Chart {
    Chart {
        id,
        layers,
        stack: false,
        ramp: false,
    }
}

const fn stack(id: &'static str, layers: Layers) -> Chart {
    Chart {
        id,
        layers,
        stack: true,
        ramp: false,
    }
}

const CHARTS: &[Chart] = &[
    // Record views keep their own responsive geometry. The shared frame
    // resolves the appearance and the readings of their aggregate marks.
    plain("intersections", &[("intersections", &[GROUP, VALUE])]),
    plain(
        "parallel-coordinates",
        &[("parallel-coordinates", &[VALUE])],
    ),
    plain("trajectories", &[("trajectories", &[ORDER, GROUP, VALUE])]),
    plain("weighted-matrix", &[("weighted-matrix", &[VALUE, LINK])]),
    plain("weighted-network", &[("weighted-network", &[VALUE, LINK])]),
    // A host layout chooses positions and shapes. Only its input columns
    // establish facts, regardless of the geometry it returns.
    plain("network", &[("edges", &[LINK, DIRECTED, VALUE])]),
    plain("plot", &[("observations", &[VALUE])]),
    plain("bump", &[("ribbons", &[VALUE, GROUP, ORDER])]),
    plain("area", &[("area", &[VALUE, ORDER])]),
    plain("difference", &[("series", &[VALUE, GROUP, ORDER])]),
    stack("stacked-area", &[("bands", &[VALUE, GROUP, ORDER, WHOLE])]),
    plain("multi-axis-line", &[("series", &[VALUE, GROUP, ORDER])]),
    plain("bubble", &[("bubbles", &[VALUE])]),
    plain("quadrant", &[("points", &[VALUE, GROUP])]),
    plain("candlestick", &[("candles", &[VALUE, ORDER])]),
    plain(
        "scatterplot-matrix",
        &[
            ("scatter-panels", &[VALUE]),
            ("diagonal-bins", &[VALUE, SPREAD]),
        ],
    ),
    plain("connected-scatterplot", &[("trajectory", &[VALUE, ORDER])]),
    plain("grouped-bar", &[("bars", &[VALUE, GROUP])]),
    stack("stacked-bar", &[("segments", &[VALUE, GROUP, WHOLE])]),
    stack(
        "likert",
        &[("responses", &[VALUE, GROUP, ORDER, WHOLE, SPREAD])],
    ),
    plain("swimlane", &[("lane-items", &[VALUE, GROUP, ORDER])]),
    plain("dot", &[("dots", &[VALUE, GROUP])]),
    plain("swarm", &[("samples", &[VALUE, GROUP, SPREAD])]),
    plain("box", &[("summaries", &[VALUE, GROUP, SPREAD])]),
    plain("violin", &[("densities", &[VALUE, GROUP, SPREAD])]),
    plain("pie", &[("slices", &[VALUE, GROUP, WHOLE])]),
    plain("donut", &[("sectors", &[VALUE, GROUP, WHOLE])]),
    plain("gauge", &[("indicator", &[VALUE])]),
    plain("funnel", &[("steps", &[VALUE, ORDER])]),
    plain("radar", &[("profiles", &[VALUE, GROUP])]),
    Chart {
        id: "choropleth",
        layers: &[("regions", &[VALUE, PLACE])],
        stack: false,
        ramp: true,
    },
    // Only location is guaranteed across arbitrary combinations of map layers.
    // The retained owner reports the facts of each populated layer separately.
    Chart {
        id: "geo-frame",
        layers: &[("geography", &[PLACE])],
        stack: false,
        ramp: true,
    },
    plain("proportional-symbol-map", &[("symbols", &[VALUE, PLACE])]),
    plain(
        "flow-map",
        &[("routes", &[VALUE, PLACE, LINK, DIRECTED, TRANSFER])],
    ),
    plain("distance-cartogram", &[("sites", &[VALUE, PLACE])]),
    plain(
        "tile-map",
        &[
            ("earthquakes", &[VALUE, PLACE, GROUP]),
            ("basemap", &[PLACE]),
        ],
    ),
    plain("word-cloud", &[("words", &[VALUE])]),
    plain(
        "motif-braid",
        &[("journeys", &[VALUE, ORDER, LINK, DIRECTED, TRANSFER])],
    ),
    plain(
        "dependency-forest",
        &[
            ("backbone", &[PARENT, LINK, DIRECTED]),
            ("residual-links", &[LINK, DIRECTED]),
        ],
    ),
    plain(
        "resolution-atlas",
        &[("graph", &[LINK]), ("partitions", &[GROUP, ORDER])],
    ),
    plain(
        "boundary-loom",
        &[("incidences", &[LINK]), ("memberships", &[GROUP, ORDER])],
    ),
    plain("tree", &[("branches", &[PARENT, LINK])]),
    plain(
        "chord",
        &[
            ("ribbons", &[VALUE, LINK, DIRECTED, TRANSFER]),
            ("outgoing-arcs", &[VALUE, WHOLE]),
        ],
    ),
    plain("sankey", &[("bands", &[VALUE, LINK, DIRECTED, TRANSFER])]),
    // Every transfer has a start before its end, so the time axis orders them.
    plain(
        "process",
        &[("transfers", &[VALUE, LINK, DIRECTED, TRANSFER, ORDER])],
    ),
    plain("treemap", &[("rectangles", &[VALUE, PARENT, WHOLE])]),
    plain("circle-pack", &[("disks", &[VALUE, PARENT])]),
    plain("orbit", &[("orbits", &[PARENT])]),
];

impl Chart {
    #[inline]
    pub fn named(id: &str) -> Option<&'static Self> {
        CHARTS.iter().find(|chart| chart.id == id)
    }
}

/// What a chart did with an intent, and the setting intent chose for it.
///
/// A reading one of the chart's layers witnesses is fixed and one none does
/// is absent. A stack has one setting that trades a reading: drawn as shares,
/// its segments read as parts of a whole. A stated `parts` aim turns that on
/// unless the request set `normalize` itself, which is `authored`.
#[inline]
pub fn receipt(intent: &Intent, chart: &Chart, authored: Option<bool>) -> (Value, Option<bool>) {
    let layers = chart
        .layers
        .iter()
        .map(|(id, facts)| Layer::new(id, facts))
        .collect();
    let report = describe_layers(Origin::Static, layers);
    let witnessed = |aim: Aim| {
        let matches = report.as_ref().map(|report| report.matches.as_slice());
        matches.is_ok_and(|matches| matches.iter().any(|found| found.frame == aim.id()))
    };
    let mut chosen = None;
    let entries: Vec<Entry> = intent
        .aims()
        .iter()
        .map(|stated| {
            if !(chart.stack && stated.aim.id() == "parts") {
                return Entry::unserved(
                    stated,
                    witnessed(stated.aim),
                    "No layer of this chart carries this reading.",
                );
            }
            let status = match authored {
                Some(_) => Status::Overridden,
                None => Status::Set,
            };
            let mut entry = Entry::new(stated, status);
            entry
                .levers
                .push(("normalize".into(), authored.unwrap_or(true).into()));
            if authored.is_some() {
                return entry.because("The request sets normalize itself, and that value stands.");
            }
            chosen = Some(true);
            entry
        })
        .collect();
    (intent::receipt(intent, &entries), chosen)
}

/// The fields of a record a style rule may test.
const RULE_FIELDS: &[&str] = &["id", "category", "value", "x", "y", "index"];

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

    #[cfg(not(target_arch = "wasm32"))]
    #[inline]
    pub fn has_rules(&self) -> bool {
        self.rules.is_some()
    }

    pub fn theme(&self) -> Option<&ResolvedTheme> {
        self.theme.as_ref()
    }

    /// A chart colored along a ramp needs stops for both ramps. A scheme name
    /// must be one this module can draw.
    #[inline]
    pub fn admits(&self, chart: &Chart) -> Result<(), Refusal> {
        let Some(theme) = self.theme.as_ref().filter(|_| chart.ramp) else {
            return Ok(());
        };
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
                                "a value ramp draws color stops or one of: {}",
                                known.join(", ")
                            ),
                        }),
                    });
                }
            }
        }
        Ok(())
    }

    /// The color of each series. One series takes the theme's series color
    /// and several take its categories in order. Without a theme a series
    /// keeps the fill its mount draws it in.
    /// A retained categorical slot travels with its name, even when it is the last one left.
    #[inline]
    fn series(&self, series: &[Series]) -> Vec<String> {
        series
            .iter()
            .enumerate()
            .map(|(index, entry)| match &self.theme {
                Some(theme) if series.len() == 1 && entry.palette_index.is_none() => {
                    theme.series().attr(theme.paint)
                }
                Some(theme) => theme
                    .category(entry.palette_index.unwrap_or(index))
                    .attr(theme.paint),
                None => entry
                    .fill
                    .clone()
                    .unwrap_or_else(|| "currentColor".to_owned()),
            })
            .collect()
    }

    /// What the style rules ask of each record they match.
    #[inline]
    pub fn styles(&self, records: &[Record]) -> Vec<(usize, Painted)> {
        let Some(rules) = &self.rules else {
            return Vec::new();
        };
        let theme = self.theme.as_ref().unwrap_or_else(|| default_theme());
        records
            .iter()
            .enumerate()
            .filter_map(|(index, record)| {
                let datum = Datum {
                    id: &record.id,
                    value: record.value,
                    x: record.x,
                    y: record.y,
                    category: record.category.as_deref(),
                    index,
                };
                let patch = rules.style(&datum)?;
                let painted = Painted::resolve(record.kind, Some(&patch), theme, record.radius);
                Some((index, painted))
            })
            .collect()
    }

    /// A ramp's color for one value of its domain. A domain with negative
    /// values diverges around zero.
    #[inline]
    fn heat(theme: &ResolvedTheme, value: f64, [low, high]: [f64; 2]) -> String {
        if low < 0.0 && high > 0.0 {
            let signed = if value < 0.0 {
                -(value / low)
            } else {
                value / high
            };
            return sample(&theme.colors.diverging, 0.5 + signed / 2.0);
        }
        let share = if high > low {
            (value - low) / (high - low)
        } else {
            0.5
        };
        sample(&theme.colors.sequential, share)
    }
}

/// Scheme names a theme may give in place of color stops. The rect scene
/// keeps the same table to itself; reading it from here would export it from
/// every module built on this crate, so it is repeated.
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
    if stops.is_empty() {
        return "#000000".to_owned();
    }
    let at = if at.is_nan() { 0.0 } else { at.clamp(0.0, 1.0) };
    let position = at * (stops.len() - 1) as f64;
    let low = (position.floor() as usize).min(stops.len() - 1);
    let high = (low + 1).min(stops.len() - 1);
    let share = position - low as f64;
    let channel = |i: usize| (stops[low][i] + (stops[high][i] - stops[low][i]) * share).round();
    format!(
        "#{:02x}{:02x}{:02x}",
        channel(0) as u8,
        channel(1) as u8,
        channel(2) as u8
    )
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Bottom,
    Left,
    Right,
    Top,
}

impl Side {
    #[inline]
    fn named(name: &str) -> Option<Self> {
        match name {
            "bottom" => Some(Self::Bottom),
            "left" => Some(Self::Left),
            "right" => Some(Self::Right),
            "top" => Some(Self::Top),
            _ => None,
        }
    }

    #[inline]
    pub fn name(self) -> &'static str {
        match self {
            Self::Bottom => "bottom",
            Self::Left => "left",
            Self::Right => "right",
            Self::Top => "top",
        }
    }

    /// An axis down a side, whose labels stack one above another.
    #[inline]
    pub fn vertical(self) -> bool {
        matches!(self, Self::Left | Self::Right)
    }
}

/// One label along an axis, in the plot's own coordinates.
#[derive(Clone, PartialEq)]
pub struct Tick {
    pub at: f64,
    pub label: String,
    /// The value a numeric tick stands at.
    pub value: Option<f64>,
    /// How the label sits on its position along a horizontal axis.
    pub anchor: &'static str,
}

enum Scale {
    /// A numeric scale: `domain` drawn across `range`. `labels` replace the
    /// engine's own text for the candidate values, in their order. `ticks`
    /// are the values or the count a request asks for in place of the ends
    /// and the middle.
    Linear {
        domain: [f64; 2],
        range: [f64; 2],
        labels: Option<Vec<String>>,
        ticks: Option<Ticks>,
    },
    /// Named positions, such as the rows of a matrix.
    Band(Vec<Tick>),
}

struct Axis {
    side: Side,
    scale: Scale,
    title: Option<String>,
    grid: bool,
    /// Where the axis sits across the plot, when it is not at the plot's edge.
    /// A matrix places one beside each panel.
    offset: Option<f64>,
}

/// A label a mount places itself.
#[derive(Clone, PartialEq)]
pub struct Note {
    pub x: f64,
    pub y: f64,
    pub text: String,
    pub anchor: &'static str,
    pub baseline: &'static str,
}

struct Series {
    palette_index: Option<usize>,
    label: String,
    fill: Option<String>,
}

struct Ramp {
    domain: [f64; 2],
    values: Vec<f64>,
    /// The colors a mount draws with when no theme applies.
    stops: Vec<String>,
    labels: Option<[String; 2]>,
}

/// A record a style rule is tested against.
pub struct Record {
    id: String,
    value: Option<f64>,
    x: Option<f64>,
    y: Option<f64>,
    category: Option<String>,
    kind: MarkKind,
    radius: f64,
}

/// What a mount asks to have drawn around its plot.
pub struct Request {
    plot: Size,
    axes: Vec<Axis>,
    notes: Vec<Note>,
    series: Vec<Series>,
    legend: bool,
    swatch: &'static str,
    ramp: Option<Ramp>,
    pub records: Vec<Record>,
    /// The page forces its own colors, so the chrome is drawn in them.
    pub forced: bool,
}

#[inline]
fn members<'a>(
    value: &'a Value,
    known: &[&str],
    error: Error,
) -> Result<&'a Map<String, Value>, Error> {
    let object = value.as_object().ok_or(error)?;
    if object.keys().any(|key| !known.contains(&key.as_str())) {
        return Err(error);
    }
    Ok(object)
}

#[inline]
fn number(value: Option<&Value>) -> Option<f64> {
    value?.as_f64().filter(|number| number.is_finite())
}

#[inline]
fn pair(value: Option<&Value>) -> Option<[f64; 2]> {
    match value?.as_array()?.as_slice() {
        [a, b] => Some([number(Some(a))?, number(Some(b))?]),
        _ => None,
    }
}

/// The `plot` member of a request: a width and a height, both above zero.
#[inline]
fn plot_of(request: &Map<String, Value>) -> Result<Size, Error> {
    let plot = request
        .get("plot")
        .and_then(|plot| members(plot, &["width", "height"], "invalidPlot").ok())
        .ok_or("invalidPlot")?;
    let side = |key| number(plot.get(key)).filter(|side| *side > 0.0);
    Ok(Size {
        width: side("width").ok_or("invalidPlot")?,
        height: side("height").ok_or("invalidPlot")?,
    })
}

/// Read `{ "plot": { "width", "height" } }` and nothing else.
#[inline]
pub fn read_plot(value: &Value) -> Result<Size, Error> {
    plot_of(members(value, &["plot"], "invalidInput")?)
}

/// What a Canvas view draws in a plot of the usual size: the name each size
/// is reported under, the role that fits it to a smaller plot, and its value.
const CANVAS: &[(&str, sizes::Role, f64)] = &[
    ("point", sizes::POINT, 3.0),
    ("mark", sizes::MARK, 12.0),
    ("symbol", sizes::MARK, 16.0),
    ("stroke", sizes::STROKE, 1.75),
    ("edge", sizes::STROKE, 2.0),
    ("cursor", sizes::EMPHASIS, 2.0),
    ("outline", sizes::EMPHASIS, 3.0),
    ("selection", sizes::EMPHASIS, 3.0),
];

/// The hole of a ring whose request states none, as a share of its outer radius.
const HOLE: f64 = 0.5;

/// The sizes a Canvas view draws with in one plot. A plot of the usual size
/// gets the values the views always drew; a smaller one gets what fits.
pub struct Sizes {
    pub plot: Size,
    /// Each size by the name a view reads it under, in the table's order.
    pub used: Vec<(&'static str, f64)>,
    /// The hole of a ring that states none, as a share of its outer radius.
    pub inner_ratio: f64,
    /// The sizes the plot was too small to give their floor.
    pub crowded: Vec<&'static str>,
    /// The short side from which every size is the one always drawn.
    pub settles: f64,
}

impl Sizes {
    #[inline]
    pub fn solve(plot: Size, look: &Look) -> Self {
        let short = sizes::short_side(plot.width, plot.height);
        let selection = look.theme().map(|theme| theme.selection.stroke_width);
        let mut used = Vec::with_capacity(CANVAS.len());
        let mut crowded = Vec::new();
        let mut settles: f64 = 0.0;
        for &(name, role, usual) in CANVAS {
            // A theme says how wide its own selection ring is, and it keeps
            // its proportion to the built-in ring as the plot shrinks.
            let ceiling = match (name, selection) {
                ("selection", Some(width)) => width,
                _ => usual,
            };
            let fitted = role.fit_look(short, ceiling, usual);
            used.push((name, fitted.size));
            if fitted.crowded {
                crowded.push(name);
            }
            settles = settles.max(role.settles_look(ceiling, usual));
        }
        // A pie's outer radius is half the short side; its hole is what the ring leaves.
        let ring = sizes::ring(short / 2.0, HOLE);
        if ring.crowded {
            crowded.push("ring");
        }
        Self {
            plot,
            used,
            inner_ratio: if ring.outer > 0.0 {
                ring.inner / ring.outer
            } else {
                0.0
            },
            crowded,
            settles,
        }
    }
}

/// An optional member: `None` when it is absent or null.
#[inline]
fn given<'a>(object: &'a Map<String, Value>, key: &str) -> Option<&'a Value> {
    object.get(key).filter(|value| !value.is_null())
}

#[inline]
fn text(object: &Map<String, Value>, key: &str, error: Error) -> Result<Option<String>, Error> {
    match given(object, key) {
        None => Ok(None),
        Some(Value::String(text)) => Ok(Some(text.clone())),
        Some(_) => Err(error),
    }
}

#[inline]
fn flag(object: &Map<String, Value>, key: &str, error: Error) -> Result<Option<bool>, Error> {
    match given(object, key) {
        None => Ok(None),
        Some(Value::Bool(flag)) => Ok(Some(*flag)),
        Some(_) => Err(error),
    }
}

#[inline]
fn optional(object: &Map<String, Value>, key: &str, error: Error) -> Result<Option<f64>, Error> {
    match given(object, key) {
        None => Ok(None),
        some => number(some).map(Some).ok_or(error),
    }
}

#[inline]
fn list<'a>(
    object: &'a Map<String, Value>,
    key: &str,
    most: usize,
    error: Error,
) -> Result<&'a [Value], Error> {
    match given(object, key) {
        None => Ok(&[]),
        Some(Value::Array(items)) if items.len() <= most => Ok(items),
        Some(Value::Array(_)) => Err("frameLimit"),
        Some(_) => Err(error),
    }
}

#[inline]
fn strings(items: &[Value], error: Error) -> Result<Vec<String>, Error> {
    items
        .iter()
        .map(|item| item.as_str().map(str::to_owned).ok_or(error))
        .collect()
}

impl Axis {
    #[inline]
    fn parse(value: &Value) -> Result<Self, Error> {
        let error = "invalidAxis";
        let known = [
            "side", "scale", "domain", "range", "labels", "ticks", "title", "grid", "offset",
        ];
        let axis = members(value, &known, error)?;
        let side = axis
            .get("side")
            .and_then(Value::as_str)
            .and_then(Side::named)
            .ok_or(error)?;
        let scale = match axis.get("scale").and_then(Value::as_str) {
            Some("linear") => {
                let ticks = given(axis, "ticks").map(Ticks::parse).transpose()?;
                // A host words every value the axis weighs: three, or as many as its ticks try.
                let most = if ticks.is_some() { CANDIDATES } else { 3 };
                Scale::Linear {
                    domain: pair(axis.get("domain")).ok_or(error)?,
                    range: pair(axis.get("range")).ok_or(error)?,
                    labels: match given(axis, "labels") {
                        None => None,
                        Some(Value::Array(items)) if items.len() <= most => {
                            Some(strings(items, error)?)
                        }
                        Some(_) => return Err(error),
                    },
                    ticks,
                }
            }
            Some("band")
                if ["domain", "range", "labels"]
                    .iter()
                    .all(|key| !axis.contains_key(*key)) =>
            {
                let ticks = list(axis, "ticks", MAX_BAND_LABELS, error)?;
                Scale::Band(
                    ticks
                        .iter()
                        .map(|tick| {
                            let tick = members(tick, &["at", "label"], error)?;
                            Ok(Tick {
                                at: number(tick.get("at")).ok_or(error)?,
                                label: text(tick, "label", error)?.ok_or(error)?,
                                value: None,
                                anchor: "middle",
                            })
                        })
                        .collect::<Result<_, Error>>()?,
                )
            }
            _ => return Err(error),
        };
        Ok(Self {
            side,
            scale,
            title: text(axis, "title", error)?.filter(|title| !title.is_empty()),
            grid: flag(axis, "grid", error)?.unwrap_or(false),
            offset: optional(axis, "offset", error)?,
        })
    }
}

impl Request {
    /// Read `{ plot, axes?, notes?, series?, legend?, swatch?, ramp?,
    /// records?, forced? }`. An unknown member is refused.
    #[inline]
    pub fn parse(value: &Value) -> Result<Self, Error> {
        let known = [
            "plot", "axes", "notes", "series", "legend", "swatch", "ramp", "records", "forced",
        ];
        let request = members(value, &known, "invalidInput")?;
        let plot = plot_of(request)?;
        let axes = list(request, "axes", MAX_AXES, "invalidAxis")?
            .iter()
            .map(Axis::parse)
            .collect::<Result<_, _>>()?;
        let notes = list(request, "notes", MAX_NOTES, "invalidNotes")?
            .iter()
            .map(|note| {
                let error = "invalidNotes";
                let note = members(note, &["x", "y", "text", "anchor", "baseline"], error)?;
                let anchor = match text(note, "anchor", error)?.as_deref() {
                    None | Some("middle") => "middle",
                    Some("start") => "start",
                    Some("end") => "end",
                    Some(_) => return Err(error),
                };
                let baseline = match text(note, "baseline", error)?.as_deref() {
                    None | Some("middle") => "middle",
                    Some("auto") => "auto",
                    Some("hanging") => "hanging",
                    Some(_) => return Err(error),
                };
                Ok(Note {
                    x: number(note.get("x")).ok_or(error)?,
                    y: number(note.get("y")).ok_or(error)?,
                    text: text(note, "text", error)?.ok_or(error)?,
                    anchor,
                    baseline,
                })
            })
            .collect::<Result<_, Error>>()?;
        let series = list(request, "series", MAX_SERIES, "invalidSeries")?
            .iter()
            .map(|entry| {
                let error = "invalidSeries";
                let entry = members(entry, &["label", "fill", "paletteIndex"], error)?;
                let palette_index = given(entry, "paletteIndex")
                    .map(|index| {
                        index
                            .as_u64()
                            .filter(|&i| i < MAX_SERIES as u64)
                            .map(|i| i as usize)
                            .ok_or(error)
                    })
                    .transpose()?;
                Ok(Series {
                    palette_index,
                    label: text(entry, "label", error)?.ok_or(error)?,
                    fill: text(entry, "fill", error)?,
                })
            })
            .collect::<Result<_, Error>>()?;
        let swatch = match text(request, "swatch", "invalidInput")?.as_deref() {
            None | Some("square") => "square",
            Some("circle") => "circle",
            Some("line") => "line",
            Some(_) => return Err("invalidInput"),
        };
        let ramp = match given(request, "ramp") {
            None => None,
            Some(ramp) => {
                let error = "invalidRamp";
                let ramp = members(ramp, &["domain", "values", "stops", "labels"], error)?;
                let [low, high] = pair(ramp.get("domain")).ok_or(error)?;
                if low > high {
                    return Err(error);
                }
                let values = list(ramp, "values", MAX_RECORDS, error)?
                    .iter()
                    .map(|value| number(Some(value)).ok_or(error))
                    .collect::<Result<_, _>>()?;
                let stops = strings(list(ramp, "stops", RAMP_STEPS, error)?, error)?;
                let labels = match strings(list(ramp, "labels", 2, error)?, error)?.as_slice() {
                    [] => None,
                    [low, high] => Some([low.clone(), high.clone()]),
                    _ => return Err(error),
                };
                Some(Ramp {
                    domain: [low, high],
                    values,
                    stops,
                    labels,
                })
            }
        };
        let records = list(request, "records", MAX_RECORDS, "invalidRecords")?
            .iter()
            .map(|record| {
                let error = "invalidRecords";
                let known = ["id", "value", "x", "y", "category", "mark", "radius"];
                let record = members(record, &known, error)?;
                let kind = match text(record, "mark", error)?.as_deref() {
                    None | Some("fill") => MarkKind::Fill,
                    Some("line") => MarkKind::Line,
                    Some("point") => MarkKind::Point,
                    Some(_) => return Err(error),
                };
                Ok(Record {
                    id: text(record, "id", error)?.ok_or(error)?,
                    value: optional(record, "value", error)?,
                    x: optional(record, "x", error)?,
                    y: optional(record, "y", error)?,
                    category: text(record, "category", error)?,
                    kind,
                    radius: optional(record, "radius", error)?.unwrap_or(0.0),
                })
            })
            .collect::<Result<_, Error>>()?;
        Ok(Self {
            plot,
            axes,
            notes,
            series,
            legend: flag(request, "legend", "invalidInput")?.unwrap_or(false),
            swatch,
            ramp,
            records,
            forced: flag(request, "forced", "invalidInput")?.unwrap_or(false),
        })
    }
}

/// The sizes chrome is laid out with: a theme's, or the built-in look's.
#[derive(Clone, Copy)]
pub struct Metrics {
    pub tick: f64,
    pub label: f64,
    pub legend: f64,
    pub swatch: f64,
    /// A tick mark's length. The built-in look draws none.
    pub length: f64,
    /// From a tick mark to its label.
    pub gap: f64,
    /// Whether tick labels are set in a face whose glyphs are all one width.
    pub fixed_ticks: bool,
    /// The same of the legend's labels.
    pub fixed_legend: bool,
}

impl Metrics {
    #[inline]
    pub fn of(theme: Option<&ResolvedTheme>) -> Self {
        let Some(theme) = theme else {
            return Self {
                tick: 11.0,
                label: 11.0,
                legend: 11.0,
                swatch: 10.0,
                length: 0.0,
                gap: 5.0,
                fixed_ticks: false,
                fixed_legend: false,
            };
        };
        Self {
            tick: theme.typography.tick_size,
            label: theme.typography.label_size,
            legend: theme.typography.legend_size,
            swatch: theme.legend.swatch_size,
            length: if theme.axis.tick.visible {
                theme.axis.tick.length
            } else {
                0.0
            },
            gap: 3.0,
            fixed_ticks: fixed(&theme.typography.tick_font_family.list),
            fixed_legend: fixed(&theme.typography.legend_font_family.list),
        }
    }

    /// The height of one legend row.
    #[inline]
    pub fn row_height(&self) -> f64 {
        self.swatch.max(self.legend) + 6.0
    }

    /// An estimate of a tick label's width in pixels.
    #[inline]
    pub fn tick_width(&self, text: &str) -> f64 {
        text_width(text, self.tick, self.fixed_ticks)
    }

    /// An estimate of a legend label's width in pixels.
    #[inline]
    pub fn legend_width(&self, text: &str) -> f64 {
        text_width(text, self.legend, self.fixed_legend)
    }
}

/// Whether a font list leads with a face whose glyphs are all one width.
#[inline]
fn fixed(list: &str) -> bool {
    let first = list.split(',').next().unwrap_or("").to_ascii_lowercase();
    ["mono", "courier", "consolas", "menlo"]
        .iter()
        .any(|name| first.contains(name))
}

/// The share of an em one character takes in a sans-serif face. It leans
/// wide, so that labels laid out by it keep their distance in a real font.
#[inline]
fn glyph(c: char) -> f64 {
    match c {
        'i' | 'j' | 'l' | 'I' | '.' | ',' | ':' | ';' | '\'' | '|' | '!' => 0.3,
        'f' | 't' | 'r' | ' ' | '(' | ')' | '[' | ']' | '-' | '/' => 0.38,
        'm' | 'w' | 'M' | 'W' | '@' | '%' => 0.92,
        'A'..='Z' => 0.72,
        c if c.is_ascii() => 0.6,
        _ => 1.0,
    }
}

/// The share of an em a character takes in a face of one width or of many.
#[inline]
fn share(c: char, fixed: bool) -> f64 {
    match (fixed, c.is_ascii()) {
        (true, true) => 0.61,
        (true, false) => 1.0,
        (false, _) => glyph(c),
    }
}

/// An estimate of a label's width in pixels at a font size.
#[inline]
pub fn text_width(text: &str, size: f64, fixed: bool) -> f64 {
    text.chars().map(|c| share(c, fixed)).sum::<f64>() * size
}

/// The label, or as much of it as fits in `room` with an ellipsis.
#[inline]
pub(crate) fn fit(text: &str, size: f64, fixed: bool, room: f64) -> String {
    if text_width(text, size, fixed) <= room {
        return text.to_owned();
    }
    let room = room - share('…', fixed) * size;
    let (mut kept, mut width) = (String::new(), 0.0);
    for c in text.chars() {
        width += share(c, fixed) * size;
        if width > room {
            break;
        }
        kept.push(c);
    }
    kept.push('…');
    kept
}

/// An axis as it is drawn: the labels that fit, and the room they take.
pub struct Placed {
    pub side: Side,
    pub ticks: Vec<Tick>,
    /// Every value a numeric axis could label, for a host that formats them.
    pub values: Vec<f64>,
    pub title: Option<String>,
    pub grid: bool,
    /// Where zero crosses a signed numeric axis.
    pub zero: Option<f64>,
    pub offset: Option<f64>,
    /// The room the tick marks and labels take outside the plot.
    pub band: f64,
}

/// The ticks of a numeric axis: the two ends and the settled middle, thinned
/// to the ones whose labels fit, or the ticks its request asks for.
#[inline]
fn linear(
    domain: [f64; 2],
    range: [f64; 2],
    vertical: bool,
    labels: Option<&[String]>,
    asked: Option<&Ticks>,
    metrics: &Metrics,
) -> Result<(Vec<f64>, Vec<Tick>), Error> {
    let ([low, high], [from, to]) = if domain[0] <= domain[1] {
        (domain, range)
    } else {
        ([domain[1], domain[0]], [range[1], range[0]])
    };
    if let Some(asked) = asked {
        if let Some(chosen) = choose(asked, [low, high], [from, to], vertical, labels, metrics)? {
            return Ok(chosen);
        }
    }
    let extent = (to - from).abs();
    // Every candidate: with room to spare and labels of no width, all are kept.
    let values: Vec<f64> = ticks(Some([low, high]), 1e9, vertical, &|_| 0)
        .into_iter()
        .map(|tick| tick.value)
        .collect();
    if labels.is_some_and(|labels| labels.len() != values.len()) {
        return Err("invalidAxis");
    }
    let label = |value: f64| {
        let place = values
            .iter()
            .position(|candidate| candidate.to_bits() == value.to_bits());
        match (labels, place) {
            (Some(labels), Some(place)) => labels[place].clone(),
            _ => tick_label(value),
        }
    };
    let shown = ticks(Some([low, high]), extent, vertical, &|value| {
        label(value).chars().count()
    })
    .into_iter()
    .map(|tick| {
        let share = if extent > 0.0 {
            tick.pixel / extent
        } else {
            0.5
        };
        let along = if vertical { 1.0 - share } else { share };
        let anchor = if low == high || vertical {
            "middle"
        } else if tick.value == low {
            "start"
        } else if tick.value == high {
            "end"
        } else {
            "middle"
        };
        Tick {
            at: from + along * (to - from),
            label: label(tick.value),
            value: Some(tick.value),
            anchor,
        }
    })
    .collect();
    Ok((values, shown))
}

/// Every `stride`th label of a band axis: the fewest skipped for which the
/// widest label still clears its neighbor.
#[inline]
fn thin(ticks: Vec<Tick>, extent: impl Fn(&Tick) -> f64, gap: f64) -> Vec<Tick> {
    if ticks.len() < 2 {
        return ticks;
    }
    let step = ticks
        .windows(2)
        .map(|pair| (pair[1].at - pair[0].at).abs())
        .fold(f64::INFINITY, f64::min);
    let widest = ticks.iter().map(&extent).fold(0.0, f64::max);
    let stride = if step > 0.0 {
        ((widest + gap) / step).ceil().max(1.0) as usize
    } else {
        ticks.len()
    };
    ticks.into_iter().step_by(stride).collect()
}

/// One legend entry, placed in the rows above the plot.
pub struct Key {
    pub x: f64,
    pub row: usize,
    pub label: String,
    /// `None` for the line that says how many entries were left out.
    pub fill: Option<String>,
}

/// A value ramp's legend: its stops between the labels of its ends.
pub struct RampKey {
    pub row: usize,
    pub stops: Vec<String>,
    pub low: String,
    pub high: String,
}

/// Everything around a plot, placed.
pub struct Layout {
    pub plot: Size,
    pub margin: Margin,
    pub metrics: Metrics,
    pub axes: Vec<Placed>,
    pub notes: Vec<Note>,
    pub keys: Vec<Key>,
    pub ramp: Option<RampKey>,
    /// The height of the legend rows above the plot.
    pub legend_height: f64,
    pub swatch: &'static str,
    /// Each series' color, whether or not a legend lists it.
    pub series: Vec<String>,
    /// A ramp's color for each value it was asked about, under a theme.
    pub heat: Option<Vec<String>>,
}

impl Layout {
    /// The height of one legend row.
    #[inline]
    pub fn row_height(&self) -> f64 {
        self.metrics.row_height()
    }

    /// Place the furniture `request` asks for. `drawn` is the theme the
    /// chrome is drawn in: none for the built-in look, and none when the
    /// page forces its own colors. Series colors follow `look` either way.
    #[inline]
    pub fn solve(request: &Request, look: &Look) -> Result<Self, Error> {
        let drawn = look.theme().filter(|_| !request.forced);
        let metrics = Metrics::of(drawn);
        let plot = request.plot;
        let reach = metrics.length + metrics.gap;
        // How far labels reach past each edge of the plot.
        let (mut left, mut top, mut right, mut bottom) = (0.0f64, 0.0f64, 0.0f64, 0.0f64);
        let mut axes = Vec::with_capacity(request.axes.len());
        for axis in &request.axes {
            let vertical = axis.side.vertical();
            let (values, shown) = match &axis.scale {
                Scale::Linear {
                    domain,
                    range,
                    labels,
                    ticks,
                } => linear(
                    *domain,
                    *range,
                    vertical,
                    labels.as_deref(),
                    ticks.as_ref(),
                    &metrics,
                )?,
                Scale::Band(ticks) if vertical => {
                    let room = (plot.width * 0.35).max(40.0);
                    let fitted = ticks
                        .iter()
                        .map(|tick| Tick {
                            label: fit(&tick.label, metrics.tick, metrics.fixed_ticks, room),
                            ..tick.clone()
                        })
                        .collect();
                    (Vec::new(), thin(fitted, |_| metrics.tick, 2.0))
                }
                Scale::Band(ticks) => {
                    let fitted = ticks
                        .iter()
                        .map(|tick| Tick {
                            label: fit(&tick.label, metrics.tick, metrics.fixed_ticks, 120.0),
                            ..tick.clone()
                        })
                        .collect();
                    let width = |tick: &Tick| metrics.tick_width(&tick.label);
                    (Vec::new(), thin(fitted, width, 8.0))
                }
            };
            let widest = shown
                .iter()
                .map(|tick| metrics.tick_width(&tick.label))
                .fold(0.0, f64::max);
            let band = if vertical {
                reach + widest + 4.0
            } else {
                (reach + metrics.tick + 4.0).max(22.0)
            };
            let titled = axis.title.as_ref().map_or(0.0, |_| metrics.label + 6.0);
            // An axis inside the plot, beside a panel, takes no margin.
            let outside = axis.offset.is_none();
            let room = if outside { (band + titled).ceil() } else { 0.0 };
            match axis.side {
                Side::Left => left = left.max(room),
                Side::Right => right = right.max(room),
                Side::Bottom => bottom = bottom.max(room),
                Side::Top => top = top.max(room),
            }
            // Labels also reach past the ends of their own axis.
            let half = metrics.tick / 2.0 + 1.0;
            for tick in &shown {
                if vertical {
                    top = top.max(half - tick.at);
                    bottom = bottom.max(tick.at + half - plot.height);
                } else {
                    let width = metrics.tick_width(&tick.label);
                    let (before, after) = match tick.anchor {
                        "start" => (0.0, width),
                        "end" => (width, 0.0),
                        _ => (width / 2.0, width / 2.0),
                    };
                    left = left.max(before - tick.at);
                    right = right.max(tick.at + after - plot.width);
                }
            }
            let zero = match &axis.scale {
                Scale::Linear { domain, range, .. } => {
                    let (low, high) = (domain[0].min(domain[1]), domain[0].max(domain[1]));
                    (low < 0.0 && high > 0.0).then(|| {
                        range[0]
                            + (0.0 - domain[0]) / (domain[1] - domain[0]) * (range[1] - range[0])
                    })
                }
                Scale::Band(_) => None,
            };
            axes.push(Placed {
                side: axis.side,
                ticks: shown,
                values,
                title: axis.title.clone(),
                grid: axis.grid,
                zero,
                offset: axis.offset,
                band,
            });
        }
        for note in &request.notes {
            let width = metrics.tick_width(&note.text);
            let (before, after) = match note.anchor {
                "start" => (0.0, width),
                "end" => (width, 0.0),
                _ => (width / 2.0, width / 2.0),
            };
            let (above, below) = match note.baseline {
                "auto" => (metrics.tick, metrics.tick * 0.3),
                "hanging" => (0.0, metrics.tick * 1.1),
                _ => (metrics.tick * 0.6, metrics.tick * 0.6),
            };
            left = left.max(before - note.x);
            right = right.max(note.x + after - plot.width);
            top = top.max(above - note.y);
            bottom = bottom.max(note.y + below - plot.height);
        }

        let series = look.series(&request.series);
        let mut layout = Self {
            plot,
            margin: Margin {
                left: 0.0,
                top: 0.0,
                right: 0.0,
                bottom: 0.0,
            },
            metrics,
            axes,
            notes: request.notes.clone(),
            keys: Vec::new(),
            ramp: None,
            legend_height: 0.0,
            swatch: match drawn.map(|theme| theme.legend.swatch) {
                Some(Swatch::Square) => "square",
                Some(Swatch::Circle) => "circle",
                Some(Swatch::Line) => "line",
                Some(Swatch::Mark) | None => request.swatch,
            },
            series,
            heat: None,
        };
        let mut rows = 0;
        if request.legend && !request.series.is_empty() {
            rows = layout.place_keys(&request.series);
        }
        if let Some(ramp) = &request.ramp {
            let even = |step: usize| {
                let [low, high] = ramp.domain;
                low + (high - low) * step as f64 / (RAMP_STEPS - 1) as f64
            };
            let stops = match look.theme() {
                Some(theme) => (0..RAMP_STEPS)
                    .map(|step| Look::heat(theme, even(step), ramp.domain))
                    .collect(),
                None => ramp.stops.clone(),
            };
            layout.heat = look.theme().map(|theme| {
                ramp.values
                    .iter()
                    .map(|value| Look::heat(theme, *value, ramp.domain))
                    .collect()
            });
            if request.legend && !stops.is_empty() {
                let [low, high] = match &ramp.labels {
                    Some(labels) => labels.clone(),
                    None => [tick_label(ramp.domain[0]), tick_label(ramp.domain[1])],
                };
                layout.ramp = Some(RampKey {
                    row: rows,
                    stops,
                    low,
                    high,
                });
                rows += 1;
            }
        }
        if rows > 0 {
            layout.legend_height = rows as f64 * layout.row_height() + 2.0;
        }
        layout.margin = Margin {
            left: left.max(0.0).ceil(),
            top: top.max(0.0).ceil() + layout.legend_height,
            right: right.max(0.0).ceil(),
            bottom: bottom.max(0.0).ceil(),
        };
        Ok(layout)
    }

    /// Lay the legend entries out in rows as wide as the plot, and say how
    /// many were left out when they do not fit. Returns the rows used.
    #[inline]
    fn place_keys(&mut self, series: &[Series]) -> usize {
        let entries: Vec<(&str, &str)> = series
            .iter()
            .zip(&self.series)
            .map(|(entry, fill)| (entry.label.as_str(), fill.as_str()))
            .collect();
        let (keys, rows) = place_legend(&entries, &self.metrics, self.plot.width, LEGEND_ROWS);
        self.keys = keys;
        rows
    }
}

/// Lay `(label, fill)` legend entries out in at most `rows` rows of `width`,
/// and say how many were left out when they do not fit. Returns the entries
/// placed and the rows they use.
#[inline]
pub fn place_legend(
    entries: &[(&str, &str)],
    metrics: &Metrics,
    width: f64,
    rows: usize,
) -> (Vec<Key>, usize) {
    let Metrics { legend, swatch, .. } = *metrics;
    let (lead, between) = (swatch + 5.0, 14.0);
    let (mut x, mut row) = (0.0, 0);
    let mut keys: Vec<Key> = Vec::new();
    let mut ends: Vec<f64> = Vec::new();
    let mut hidden = 0;
    for (index, (label, fill)) in entries.iter().enumerate() {
        let label = fit(
            label,
            legend,
            metrics.fixed_legend,
            (width - lead).max(legend),
        );
        let span = lead + metrics.legend_width(&label);
        if x > 0.0 && x + span > width {
            row += 1;
            x = 0.0;
        }
        if row == rows {
            hidden = entries.len() - index;
            break;
        }
        keys.push(Key {
            x,
            row,
            label,
            fill: Some((*fill).to_owned()),
        });
        ends.push(x + span);
        x += span + between;
    }
    if hidden == 0 {
        return (keys, row + 1);
    }
    // Make room on the last row for the line that counts the rest.
    loop {
        let more = format!("+{hidden} more");
        let last = keys.last().filter(|key| key.row == rows - 1);
        let start = match (last, ends.last()) {
            (Some(_), Some(end)) => end + between,
            _ => 0.0,
        };
        if last.is_none() || start + metrics.legend_width(&more) <= width {
            keys.push(Key {
                x: start,
                row: rows - 1,
                label: more,
                fill: None,
            });
            break;
        }
        keys.pop();
        ends.pop();
        hidden += 1;
    }
    (keys, rows)
}

/// A style as a host applies it to one Canvas mark.
#[inline]
pub fn style_json(index: usize, id: &str, painted: &Painted) -> Value {
    let mut style = Map::new();
    style.insert("index".into(), index.into());
    style.insert("id".into(), id.into());
    let texts = [
        ("fill", &painted.fill),
        ("stroke", &painted.stroke),
        ("dash", &painted.dash),
    ];
    for (key, value) in texts {
        if let Some(value) = value {
            style.insert(key.into(), value.as_str().into());
        }
    }
    let numbers = [
        ("fillOpacity", painted.fill_opacity),
        ("strokeWidth", painted.stroke_width),
        ("strokeOpacity", painted.stroke_opacity),
        ("opacity", painted.opacity),
        ("radius", painted.radius),
    ];
    for (key, value) in numbers {
        if let Some(value) = value {
            style.insert(key.into(), value.into());
        }
    }
    if painted.stroke_from_mark {
        style.insert("strokeFromMark".into(), true.into());
    }
    if let Some(texture) = &painted.texture {
        style.insert(
            "tile".into(),
            serde_json::json!(texture.tile(painted.fill_opacity)),
        );
    }
    match painted.state {
        DataState::Settled => {}
        DataState::Pending => {
            style.insert("state".into(), "pending".into());
        }
        DataState::Projected => {
            style.insert("state".into(), "projected".into());
        }
    }
    Value::Object(style)
}

impl Record {
    #[inline]
    pub fn id(&self) -> &str {
        &self.id
    }
}

/// Read a request's `intent` member, as the rect view reads its own.
pub use super::rect::read_intent;
