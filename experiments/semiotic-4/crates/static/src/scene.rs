use crate::input::{
    BarRow, Chart, Chrome, Curve, Labels, LineRow, Orientation, Request, Rows, Size, Sort,
};
use crate::Error;
use semiotic_chart_core::axis_labels::{solve, AxisLabelRequest, LabelInterval, LabelPlan};
use semiotic_chart_core::theme::{
    default_theme, sizes, DataState, Datum, MarkKind, Painted, Patch, ResolvedTheme,
};
use semiotic_chart_core::{extend_domain, project, project_length, tick_label, ticks};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, Serialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Serialize)]
pub struct Point {
    #[serde(skip)]
    pub series_index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spline: Option<[f64; 6]>,
    pub id: String,
    pub x: f64,
    pub y: f64,
}

#[derive(Serialize)]
pub struct Bar {
    pub id: String,
    pub category: String,
    pub value: f64,
    #[serde(flatten)]
    pub rect: Rect,
}

impl Bar {
    /// Zero has no length in the data, but needs a visible and reachable target.
    pub fn paint_rect(&self, plot: Size, horizontal: bool) -> Rect {
        let mut rect = self.rect;
        if self.value == 0.0 {
            let (start, length, limit) = if horizontal {
                (&mut rect.x, &mut rect.width, plot.width)
            } else {
                (&mut rect.y, &mut rect.height, plot.height)
            };
            *length = limit.min(1.);
            *start = (*start - *length / 2.).clamp(0., limit - *length);
        }
        rect
    }
}

#[derive(Serialize)]
pub struct Tick {
    pub label: String,
    pub pixel: f64,
}

#[derive(Default, Serialize)]
pub struct Ticks {
    pub x: Vec<Tick>,
    pub y: Vec<Tick>,
}

#[derive(Serialize)]
pub struct Omission {
    pub id: String,
    pub fields: Vec<&'static str>,
}

// All positions are in inner-plot pixels. Rows preserve the complete input
// order while navigation and geometry refer only to drawable source records.
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Geometry {
    pub x_domain: Option<[f64; 2]>,
    pub y_domain: Option<[f64; 2]>,
    pub categories: Vec<String>,
    pub baseline: Option<f64>,
    pub ticks: Ticks,
    pub segments: Vec<Vec<Point>>,
    pub bars: Vec<Bar>,
    pub omissions: Vec<Omission>,
    pub navigation: Vec<String>,
}

/// Where the chart's furniture sits, derived from the theme's type scale.
/// With the built-in theme these are the fixed offsets the chart always had.
pub struct Metrics {
    /// Drawn tick length: zero when the theme hides tick marks.
    pub tick: f64,
    /// Baseline of an x tick label, below the axis.
    pub tick_y: f64,
    pub x_label_y: f64,
    pub legend_y: f64,
    pub y_label_y: f64,
    pub title_y: f64,
    top: f64,
    bottom: f64,
    /// Width budgets were tuned for these sizes; a theme scales them.
    tick_scale: f64,
}

impl Metrics {
    fn new(theme: &ResolvedTheme) -> Self {
        let t = &theme.typography;
        let tick = if theme.axis.tick.visible {
            theme.axis.tick.length
        } else {
            0.0
        };
        let tick_y = tick + 3.0 + t.tick_size;
        let x_label_y = tick_y + 10.0 + t.label_size;
        let legend_y = x_label_y + 11.0 + t.legend_size;
        let title_y = -(14.0 + t.label_size + 16.0);
        Self {
            tick,
            tick_y,
            x_label_y,
            legend_y,
            y_label_y: -14.0,
            title_y,
            top: -title_y + t.title_size + 8.0,
            bottom: legend_y + 18.0,
            tick_scale: t.tick_size / 11.0,
        }
    }
}

/// One stroked run of a line: `[segment, first point, last point]`. A segment
/// is one run unless style rules change the stroke partway along it.
#[derive(Serialize)]
pub struct LineRun(pub usize, pub usize, pub usize);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scene<'a> {
    #[serde(skip)]
    trajectory: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) ingestion: Option<crate::line_stream::Progress>,
    pub version: u32,
    pub chart: Chart,
    #[serde(skip_serializing_if = "<[String]>::is_empty")]
    pub series: &'a [String],
    pub labels: &'a Labels,
    pub plot: Size,
    pub viewport: Size,
    /// Space reserved by axes and edge marks, excluding extra room for long titles.
    #[serde(skip)]
    pub(crate) horizontal_margin: f64,
    pub plot_rect: Rect,
    pub rows: std::borrow::Cow<'a, Rows>,
    /// Opt-in presentation text in the same display order as rows. A null
    /// cell keeps the normal number, category or missing-value wording.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_cells: Option<Vec<[Option<String>; 2]>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sort: Option<Sort>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub curve: Option<Curve>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub direct_labels: Vec<DirectText>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub area_segments: Vec<usize>,
    #[serde(skip)]
    pub area_opacity: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sort_description: Option<&'static str>,
    /// A "latest" annotation tracks retention even when a sort moves the row.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_retained_id: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orientation: Option<Orientation>,
    #[serde(flatten)]
    pub geometry: Geometry,
    #[serde(skip)]
    pub requested_direction: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub annotations: Vec<PlacedLabel<'a>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub direction: Option<PathDirection>,
    /// Present only when style rules are in force, so a host can map each
    /// drawn line path back to its points.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_runs: Option<Vec<LineRun>>,
    /// The resolved theme, reported when the request named one.
    #[serde(rename = "theme", skip_serializing_if = "Option::is_none")]
    pub report: Option<serde_json::Value>,
    /// How each aim of the request's intent stands, reported when it had one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intent: Option<serde_json::Value>,
    #[serde(skip)]
    pub theme: &'a ResolvedTheme,
    #[serde(skip)]
    pub metrics: Metrics,
    /// Only provisional records need a state alongside the retained geometry.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub data_states: BTreeMap<String, &'static str>,
    /// Rule styles for the drawable records, in navigation order.
    #[serde(skip)]
    pub patches: Vec<Option<Patch>>,
    #[serde(skip)]
    pub run_paint: Vec<Painted>,
    /// The point radius and line width the marks are drawn with, reported
    /// when the plot is too small for the theme's own or the request left
    /// out part of what is drawn around the plot.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sizes: Option<MarkSizes>,
    #[serde(skip)]
    pub chrome: Chrome,
}

/// The sizes a line or a bar chart's marks are drawn at, fitted to its plot.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkSizes {
    pub point_radius: f64,
    pub line_width: f64,
    /// The sizes the plot was too small to give their floor.
    pub crowded: Vec<&'static str>,
}

impl MarkSizes {
    fn fit(plot: Size, theme: &ResolvedTheme) -> Self {
        let short = sizes::short_side(plot.width, plot.height);
        // A theme's sizes keep their proportion to the built-in look's.
        let (own, usual) = (&theme.marks.line, &default_theme().marks.line);
        let point = sizes::POINT.fit_look(short, own.point_radius, usual.point_radius);
        let line = sizes::STROKE.fit_look(short, own.width, usual.width);
        let crowded = [("point", point.crowded), ("stroke", line.crowded)]
            .into_iter()
            .filter_map(|(name, crowded)| crowded.then_some(name))
            .collect();
        Self {
            point_radius: point.size,
            line_width: line.size,
            crowded,
        }
    }
}

impl Scene<'_> {
    pub fn horizontal(&self) -> bool {
        self.orientation == Some(Orientation::Horizontal)
    }

    /// The radius of a point that no rule sizes.
    pub fn point_radius(&self) -> f64 {
        self.sizes
            .as_ref()
            .map_or(self.theme.marks.line.point_radius, |s| s.point_radius)
    }

    /// The width of a line that no rule sizes.
    pub fn line_width(&self) -> f64 {
        self.sizes
            .as_ref()
            .map_or(self.theme.marks.line.width, |s| s.line_width)
    }
}

/// Clearance belongs to the projected data, not the viewport. A uniform
/// resize scales every distance, stroke and radius by the same factor.
/// Measure all three sites in one pass so a resize only has to check the
/// three clearances and the host's own labels and overlays.
#[derive(Serialize)]
pub struct Site {
    pub x: f64,
    pub y: f64,
    pub clearance: f64,
}

#[derive(Serialize)]
pub struct PathDirection {
    pub filled: bool,
    pub from: String,
    pub to: String,
    pub description: String,
    pub stroke: f64,
    pub sites: [Site; 3],
    pub tangent: [f64; 2],
}

impl PathDirection {
    pub fn selected(&self) -> Option<&Site> {
        // Both the filled arrow and the line chevron fit inside a 9px disk.
        if (self.filled && self.stroke < 2.0)
            || (!self.filled && !(self.stroke > 0.0 && self.stroke <= 6.0))
        {
            return None;
        }
        self.sites.iter().find(|site| site.clearance >= 9.0)
    }
}

impl Site {
    fn exclude_edge(&mut self, a: &Point, b: &Point, half: f64) {
        let (dx, dy) = (b.x - a.x, b.y - a.y);
        let (x, y) = (self.x - a.x, self.y - a.y);
        let squared = dx * dx + dy * dy;
        let t = if squared > 0.0 {
            ((x * dx + y * dy) / squared).clamp(0.0, 1.0)
        } else {
            0.0
        };
        self.clearance = self.clearance.min((x - t * dx).hypot(y - t * dy) - half);
    }
}

pub fn outline(style: &Painted) -> f64 {
    style
        .stroke
        .as_deref()
        .filter(|s| *s != "none")
        .map_or(0.0, |_| style.stroke_width.unwrap_or(1.0) / 2.0)
}

// Sample Viridis by display order, including the two endpoints.
fn trajectory_color(index: usize, count: usize) -> &'static str {
    const RAMP: [&str; 9] = [
        "#440154", "#472d7b", "#3b528b", "#2c728e", "#21918c", "#28ae80", "#5ec962", "#addc30",
        "#fde725",
    ];
    let n = count.saturating_sub(1).max(1);
    RAMP[(index * 8 + n / 2) / n]
}

impl Scene<'_> {
    pub fn point_paint(&self, record: usize, point: &Point) -> Painted {
        let mut paint = Painted::resolve_with_base(
            MarkKind::Point,
            self.patches.get(record).and_then(Option::as_ref),
            self.theme,
            self.point_radius(),
            point.series_index.map(|i| self.theme.category(i)),
        );
        if self.trajectory {
            paint.fill = Some(trajectory_color(record, self.geometry.navigation.len()).into());
        }
        paint
    }

    fn path_direction(&self, connected: bool) -> Option<PathDirection> {
        let Rows::Line(rows) = self.rows.as_ref() else {
            return None;
        };
        let segments = &self.geometry.segments;
        let [.., from, to] = segments.last()?.as_slice() else {
            return None;
        };
        // A trailing omission breaks the path even if a prior step was clear.
        if rows.last()?.id != to.id {
            return None;
        }
        let (dx, dy) = (to.x - from.x, to.y - from.y);
        let length = dx.hypot(dy);
        if length == 0.0 {
            return None;
        }
        let mut sites = [0.5, 2.0 / 3.0, 1.0 / 3.0].map(|t| {
            let (x, y) = (from.x + t * dx, from.y + t * dy);
            Site {
                x,
                y,
                clearance: x.min(y).min(self.plot.width - x).min(self.plot.height - y),
            }
        });
        let radius = self.point_radius();
        for (i, p) in segments.iter().flatten().enumerate() {
            let outer = if self.patches.is_empty() {
                radius
            } else {
                let paint = self.point_paint(i, p);
                paint.radius.unwrap_or(radius) + outline(&paint)
            };
            for site in &mut sites {
                site.clearance = site
                    .clearance
                    .min((site.x - p.x).hypot(site.y - p.y) - outer);
            }
        }
        let width = self.line_width();
        let stroke = |paint: &Painted| {
            if paint.stroke.as_deref() == Some("none")
                || paint.opacity == Some(0.0)
                || paint.stroke_opacity == Some(0.0)
            {
                0.0
            } else {
                paint.stroke_width.unwrap_or(width)
            }
        };
        // Respect each edge's actual width. A heavy stroke in a distant
        // run should not consume a narrow gap here. Exclude only the last edge.
        let mut exclude = |path: &[Point], w: f64| {
            for edge in path.windows(2) {
                if edge[1].id != to.id && w > 0.0 {
                    for site in &mut sites {
                        site.exclude_edge(&edge[0], &edge[1], w / 2.0)
                    }
                }
            }
        };
        if let Some(runs) = &self.line_runs {
            for (LineRun(segment, first, last), paint) in runs.iter().zip(&self.run_paint) {
                exclude(&segments[*segment][*first..=*last], stroke(paint));
            }
        } else {
            for path in segments {
                exclude(path, width)
            }
        }
        let describe = |p: &Point| {
            self.data_states
                .get(&p.id)
                .map_or_else(|| p.id.clone(), |state| format!("{} ({state})", p.id))
        };
        Some(PathDirection {
            filled: connected,
            from: from.id.clone(),
            to: to.id.clone(),
            description: format!("Latest step from {} to {}", describe(from), describe(to)),
            stroke: self.run_paint.last().map_or(width, stroke),
            sites,
            tangent: [dx / length, dy / length],
        })
    }
}

// Epoch milliseconds on the proleptic Gregorian calendar. March starts the
// arithmetic year so the leap day always ends its four-year block. Euclidean
// division keeps dates before 1970 and times before midnight on the right day.
fn utc_label(value: f64) -> String {
    if value.fract() != 0.0 || !(-62_135_596_800_000.0..253_402_300_800_000.0).contains(&value) {
        return format!("{} ms", tick_label(value));
    }
    let ms = value as i64;
    let days = ms.div_euclid(86_400_000) + 719_468;
    let era = days / 146_097;
    let d = days % 146_097;
    let y = (d - d / 1460 + d / 36_524 - d / 146_096) / 365;
    let ordinal = d - (365 * y + y / 4 - y / 100);
    let m = (5 * ordinal + 2) / 153;
    let day = ordinal - (153 * m + 2) / 5 + 1;
    let month = if m < 10 { m + 3 } else { m - 9 };
    let year = era * 400 + y + i64::from(month <= 2);
    let date = format!("{year:04}-{month:02}-{day:02}");
    let time = ms.rem_euclid(86_400_000);
    if time == 0 {
        return date;
    }
    let hour = time / 3_600_000;
    let minute = time / 60_000 % 60;
    let second = time / 1_000 % 60;
    let millis = time % 1_000;
    if millis != 0 {
        format!("{date}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z")
    } else if second != 0 {
        format!("{date}T{hour:02}:{minute:02}:{second:02}Z")
    } else {
        format!("{date}T{hour:02}:{minute:02}Z")
    }
}

#[derive(Clone, Copy)]
enum Unit<'a> {
    Time(&'a crate::input::Time),
    Currency(&'a crate::input::Currency),
}

impl Unit<'_> {
    fn label(self, value: f64) -> String {
        match self {
            Self::Time(crate::input::Time::Utc {}) => utc_label(value),
            Self::Time(crate::input::Time::Local {
                start,
                end,
                offset,
                transitions,
            }) => {
                if value.fract() != 0.0 || value < *start as f64 || value > *end as f64 {
                    return format!("{} ms", tick_label(value));
                }
                let index = transitions.partition_point(|[at, _]| *at <= value as i64);
                let minutes = if index == 0 {
                    i64::from(*offset)
                } else {
                    transitions[index - 1][1]
                };
                let mut stamp = utc_label(value + (minutes * 60_000) as f64);
                if stamp.ends_with('Z') {
                    stamp.pop();
                } else {
                    stamp.push_str("T00:00");
                }
                let sign = if minutes < 0 { '-' } else { '+' };
                format!(
                    "{stamp}{sign}{:02}:{:02}",
                    minutes.abs() / 60,
                    minutes.abs() % 60
                )
            }
            Self::Currency(unit) => {
                // Pad ordinary amounts without rounding away fractional
                // charges. Bound the size of extreme labels with exponents.
                let code = &unit.currency;
                if value != 0.0 && !(1e-6..1e16).contains(&value.abs()) {
                    return format!("{code} {}", tick_label(value));
                }
                let mut amount = (value + 0.0).to_string();
                let places = usize::from(unit.minimum_fraction_digits.unwrap_or(2));
                let existing = amount.split_once('.').map_or(0, |(_, tail)| tail.len());
                if places > existing {
                    if existing == 0 {
                        amount.push('.');
                    }
                    amount.push_str(&"0".repeat(places - existing));
                }
                format!("{code} {amount}")
            }
        }
    }
}

fn numeric_ticks(
    domain: Option<[f64; 2]>,
    pixels: f64,
    vertical: bool,
    scale: f64,
    unit: Option<Unit>,
) -> Vec<Tick> {
    let label = |value| unit.map_or_else(|| tick_label(value), |unit| unit.label(value));
    ticks(domain, pixels, vertical, &|v| {
        let text = label(v);
        let chars = if unit.is_some() {
            category_width(&text) / 7.5
        } else {
            text.len() as f64
        };
        (chars * scale).ceil() as usize
    })
    .into_iter()
    .map(|t| Tick {
        label: label(t.value),
        pixel: t.pixel,
    })
    .collect()
}

fn admit_id<'a>(id: &'a str, ids: &mut BTreeSet<&'a str>) -> Result<(), Error> {
    if !ids.insert(id) {
        return Err("duplicateId");
    }
    Ok(())
}

/// Each cubic is owned by its two observations. Keep tangents across paint
/// changes, but never estimate a tangent using a reading past a gap.
fn smooth(points: &mut [Point], curve: Curve) {
    if points.len() < 3
        || matches!(
            curve,
            Curve::Step | Curve::StepBefore | Curve::StepAfter | Curve::Linear
        )
    {
        return;
    }
    let swap = curve == Curve::MonotoneY;
    let xy = |x, y| if swap { (y, x) } else { (x, y) };
    let at = |i: usize| xy(points[i].x, points[i].y);
    let last = points.len() - 1;
    // Steffen's limited tangent keeps a monotonic interval within its endpoints.
    let tangent = |i: usize| {
        let (a, b) = at(i - 1);
        let (x, y) = at(i);
        let (c, d) = at(i + 1);
        let (h, k) = (x - a, c - x);
        if h == 0.0 || k == 0.0 || h + k == 0.0 {
            return 0.0;
        }
        let (s, t) = ((y - b) / h, (d - y) / k);
        let mean = (s * k + t * h) / (h + k);
        (s.signum() + t.signum()) * s.abs().min(t.abs()).min(mean.abs() / 2.0)
    };
    let mut handles = Vec::with_capacity(points.len());
    for i in 0..=last {
        let (a, b) = at(i.saturating_sub(1));
        let (x, y) = at(i);
        let (c, d) = at((i + 1).min(last));
        let mut knot = (x, y);
        let (before, after) = match curve {
            Curve::Basis => {
                knot = ((a + 4.0 * x + c) / 6.0, (b + 4.0 * y + d) / 6.0);
                (
                    ((a + 2.0 * x) / 3.0, (b + 2.0 * y) / 3.0),
                    ((2.0 * x + c) / 3.0, (2.0 * y + d) / 3.0),
                )
            }
            Curve::Cardinal | Curve::CatmullRom => {
                let (mut h, mut k) = (1.0, 1.0);
                if curve == Curve::CatmullRom {
                    // Centripetal parameterization, measured in plot pixels.
                    h = (x - a).hypot(y - b).sqrt();
                    k = (c - x).hypot(d - y).sqrt();
                }
                if i == 0 || i == last || h == 0.0 || k == 0.0 {
                    (knot, knot)
                } else {
                    let dx = ((x - a) / h + (c - x) / k - (c - a) / (h + k)) / 3.0;
                    let dy = ((y - b) / h + (d - y) / k - (d - b) / (h + k)) / 3.0;
                    ((x - h * dx, y - h * dy), (x + k * dx, y + k * dy))
                }
            }
            _ => {
                let slope = if i == 0 && x != c {
                    (3.0 * (d - y) / (c - x) - tangent(1)) / 2.0
                } else if i == last && x != a {
                    (3.0 * (y - b) / (x - a) - tangent(last - 1)) / 2.0
                } else if i == 0 || i == last {
                    0.0
                } else {
                    tangent(i)
                };
                let control = |other: f64| {
                    let step = (other - x) / 3.0;
                    let y1 = y + step * slope;
                    (x + step, if y1.is_finite() { y1 } else { y })
                };
                (control(a), control(c))
            }
        };
        let (ix, iy) = xy(before.0, before.1);
        let (ox, oy) = xy(after.0, after.1);
        let (kx, ky) = xy(knot.0, knot.1);
        handles.push([ix, iy, kx, ky, ox, oy]);
    }
    for (point, handles) in points.iter_mut().zip(handles) {
        point.spline = Some(handles);
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectText {
    pub point_id: String,
    pub series: Option<usize>,
    pub label: String,
    pub x: f64,
    pub y: f64,
    pub text_x: f64,
    pub text_y: f64,
    pub font_size: f64,
}

fn endpoints(
    req: &Request,
    geometry: &Geometry,
    left: &mut f64,
    right: &mut f64,
) -> Vec<DirectText> {
    let Some((start, size)) = req.direct_label else {
        return Vec::new();
    };
    let mut chosen = vec![None::<&Point>; req.series.len().max(1)];
    for p in geometry.segments.iter().flatten() {
        let slot = &mut chosen[p.series_index.unwrap_or(0)];
        if slot.is_none_or(|other| if start { p.x < other.x } else { p.x > other.x }) {
            *slot = Some(p);
        }
    }
    let text_x = if start {
        -*left - 12.0
    } else {
        req.plot.width + 16.0
    };
    let mut labels: Vec<_> = chosen
        .into_iter()
        .flatten()
        .map(|p| DirectText {
            point_id: p.id.clone(),
            series: p.series_index,
            label: p
                .series_index
                .map_or(&req.labels.series_label, |i| &req.series[i])
                .clone(),
            x: p.x,
            y: p.y,
            text_x,
            text_y: p.y,
            font_size: size,
        })
        .collect();
    labels.sort_by(|a, b| a.y.total_cmp(&b.y));
    let step = size + 4.0;
    let mut floor = size / 2.0;
    let mut width: f64 = 0.0;
    for label in &mut labels {
        label.text_y = label.y.max(floor);
        floor = label.text_y + step;
        width = width.max(category_width(&label.label) * size / 11.0);
    }
    let mut ceiling = req.plot.height - size / 2.0;
    ceiling = ceiling.max(size / 2.0 + labels.len().saturating_sub(1) as f64 * step);
    for label in labels.iter_mut().rev() {
        label.text_y = label.text_y.min(ceiling);
        ceiling = label.text_y - step;
    }
    if !labels.is_empty() {
        if start {
            *left += width + 20.0
        } else {
            *right = right.max(width + 24.0)
        }
    }
    labels
}

fn line(
    rows: &[LineRow],
    area: &crate::input::FillArea,
    series: &[String],
    plot: Size,
    forecast_steps: Option<usize>,
    x_extent: Option<[f64; 2]>,
    y_extent: Option<[f64; 2]>,
) -> Result<Geometry, Error> {
    let mut g = Geometry::default();
    let mut ids = BTreeSet::new();
    let mut samples = 0;
    for row in rows {
        admit_id(&row.id, &mut ids)?;
        match (row.x, row.y) {
            (Some(x), Some(y)) => {
                extend_domain(&mut g.x_domain, x);
                samples += 1;
                extend_domain(&mut g.y_domain, y);
                if area.includes(row.series.as_ref()) {
                    extend_domain(&mut g.y_domain, 0.0);
                }
                for bound in [row.lower_bounds, row.upper_bounds].into_iter().flatten() {
                    extend_domain(&mut g.y_domain, bound);
                }
            }
            (x, y) => {
                let mut fields = Vec::new();
                if x.is_none() {
                    fields.push("x");
                }
                if y.is_none() {
                    fields.push("y");
                }
                g.omissions.push(Omission {
                    id: row.id.clone(),
                    fields,
                });
            }
        }
    }
    if let (Some(steps), Some([lo, hi])) = (forecast_steps, g.x_domain) {
        if samples >= 3 && hi > lo {
            let step = (hi - lo) / ((samples - 1) as f64);
            let end = hi + step * (steps as f64);
            if end.is_finite() {
                extend_domain(&mut g.x_domain, end);
            }
        }
    }
    // Forecast spacing comes from observations, never the authored padding.
    extend_axis(&mut g.x_domain, x_extent);
    extend_axis(&mut g.y_domain, y_extent);
    if let (Some([xmin, xmax]), Some([ymin, ymax])) = (g.x_domain, g.y_domain) {
        let mut segment: Vec<Point> = Vec::new();
        for row in rows {
            let series_index = row
                .series
                .as_ref()
                .and_then(|s| series.iter().position(|name| name == s));
            if segment
                .last()
                .is_some_and(|p| p.series_index != series_index)
            {
                g.segments.push(std::mem::take(&mut segment));
            }
            if let (Some(x), Some(y)) = (row.x, row.y) {
                segment.push(Point {
                    series_index,
                    spline: None,
                    id: row.id.clone(),
                    x: project(x, xmin, xmax, plot.width),
                    y: project(y, ymax, ymin, plot.height),
                });
                g.navigation.push(row.id.clone());
            } else if !segment.is_empty() {
                g.segments.push(std::mem::take(&mut segment));
            }
        }
        if !segment.is_empty() {
            g.segments.push(segment);
        }
    }
    Ok(g)
}

/// An unshaped width budget for the static 11px axis font and common
/// fallbacks. Preserve natural glyph rendering. Allow an em or more for wide
/// Latin faces and non-ASCII fallback glyphs, including combining sequences
/// whose shaping varies by font. Browser hosts can use measured envelopes.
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

/// Coordinates are plot-local. The anchor follows the final display order,
/// while the authored offset is in pixels at the intrinsic export size.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacedLabel<'a> {
    #[serde(skip)]
    pub source: &'a crate::input::PortableNote,
    pub side: &'static str,
    pub id: &'a str,
    pub label: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_id: Option<&'a str>,
    pub x: f64,
    pub y: f64,
    pub left: f64,
    pub top: f64,
    pub width: f64,
}

impl<'a> Scene<'a> {
    fn place_label(&self, note: &'a crate::input::PortableNote) -> Option<PlacedLabel<'a>> {
        let g = &self.geometry;
        let Size { width, height } = self.plot;
        let scale = |v: f64, [lo, hi]: [f64; 2], size, reverse| {
            if lo != hi && !(lo..=hi).contains(&v) {
                return None;
            }
            Some(if reverse {
                project(v, hi, lo, size)
            } else {
                project(v, lo, hi, size)
            })
        };
        let (x, y) = if let Some(id) = &note.point_id {
            if matches!(self.chart, Chart::Bar) {
                let bar = g.bars.iter().find(|b| b.id == *id)?;
                let r = bar.rect;
                if self.horizontal() {
                    (
                        if bar.value < 0. { r.x } else { r.x + r.width },
                        r.y + r.height / 2.,
                    )
                } else {
                    (
                        r.x + r.width / 2.,
                        if bar.value < 0. { r.y + r.height } else { r.y },
                    )
                }
            } else {
                let p = g.segments.iter().flatten().find(|p| p.id == *id)?;
                (p.x, p.y)
            }
        } else if let Some(category) = &note.category {
            let i = g.categories.iter().position(|name| name == category)?;
            let band = |size| size / g.categories.len() as f64 * (i as f64 + 0.5);
            if self.horizontal() {
                (scale(note.value?, g.x_domain?, width, false)?, band(height))
            } else {
                (band(width), scale(note.value?, g.y_domain?, height, true)?)
            }
        } else {
            (
                scale(note.x?, g.x_domain?, width, false)?,
                scale(note.y?, g.y_domain?, height, true)?,
            )
        };
        Some(PlacedLabel {
            source: note,
            side: "fixed",
            id: &note.id,
            label: &note.label,
            point_id: note.point_id.as_deref(),
            x,
            y,
            left: x + note.dx,
            top: y + note.dy,
            width: category_width(&note.label) + 8.,
        })
    }
}

fn extend_axis(domain: &mut Option<[f64; 2]>, extent: Option<[f64; 2]>) {
    if domain.is_some() {
        for value in extent.into_iter().flatten() {
            extend_domain(domain, value);
        }
    }
}

fn bar(
    rows: &[BarRow],
    plot: Size,
    extent: Option<[f64; 2]>,
    horizontal: bool,
    theme: &ResolvedTheme,
    tick_scale: f64,
) -> Result<Geometry, Error> {
    let mut g = Geometry::default();
    let mut domain = None;
    let mut ids = BTreeSet::new();
    let mut categories = BTreeSet::new();
    for row in rows {
        admit_id(&row.id, &mut ids)?;
        if !categories.insert(&row.category) {
            return Err("duplicateCategory");
        }
        g.categories.push(row.category.clone());
        if let Some(value) = row.value {
            extend_domain(&mut domain, 0.0);
            extend_domain(&mut domain, value);
        } else {
            g.omissions.push(Omission {
                id: row.id.clone(),
                fields: vec!["value"],
            });
        }
    }
    if rows.is_empty() {
        return Ok(g);
    }
    let (across, along) = if horizontal {
        (plot.height, plot.width)
    } else {
        (plot.width, plot.height)
    };
    let band = across / rows.len() as f64;
    // Round the static font budget outwards to 1/64 pixel. The
    // input profile bounds plot widths and category lengths, so both scaled
    // coordinates fit in i32. Every source category retains its table row.
    let center = |i: usize| (i as f64 + 0.5) * band;
    let labels = g
        .categories
        .iter()
        .enumerate()
        .map(|(i, category)| {
            let span = if horizontal {
                11.0
            } else {
                category_width(category)
            };
            let half_width = span * tick_scale / 2.0;
            LabelInterval {
                start: ((center(i) - half_width) * 64.0).floor() as i32,
                end: ((center(i) + half_width) * 64.0).ceil() as i32,
                weight: 1,
                required: false,
            }
        })
        .collect();
    let selected = solve(&AxisLabelRequest {
        gap: 10 * 64,
        plans: vec![LabelPlan { labels, penalty: 0 }],
    })
    .expect("admitted bar categories fit the axis solver limits");
    let ticks = selected
        .selected
        .into_iter()
        .map(|i| Tick {
            label: g.categories[i].clone(),
            pixel: center(i),
        })
        .collect();
    extend_axis(&mut domain, extent);
    if horizontal {
        g.ticks.y = ticks;
        g.x_domain = domain;
    } else {
        g.ticks.x = ticks;
        g.y_domain = domain;
    }
    if let Some([lo, hi]) = domain {
        let position = |value| {
            if horizontal {
                project(value, lo, hi, along)
            } else {
                project(value, hi, lo, along)
            }
        };
        let baseline = position(0.0);
        g.baseline = Some(baseline);
        let shape = &theme.marks.bar;
        let full = (1.0 - shape.band_padding) * band;
        let thickness = shape.max_width.map_or(full, |max| full.min(max));
        for (i, row) in rows.iter().enumerate() {
            if let Some(value) = row.value {
                let start = baseline.min(position(value));
                let length = project_length(0.0, value, [lo, hi], along);
                // A capped bar stays centered in its band.
                let edge = if thickness < full {
                    center(i) - thickness / 2.0
                } else {
                    (i as f64 + shape.band_padding / 2.0) * band
                };
                g.bars.push(Bar {
                    id: row.id.clone(),
                    category: row.category.clone(),
                    value,
                    rect: if horizontal {
                        Rect {
                            x: start,
                            y: edge,
                            width: length,
                            height: thickness,
                        }
                    } else {
                        Rect {
                            x: edge,
                            y: start,
                            width: thickness,
                            height: length,
                        }
                    },
                });
                g.navigation.push(row.id.clone());
            }
        }
    }
    Ok(g)
}

/// The rule style of every drawable record, and the stroked runs of each line.
fn styles(
    req: &Request,
    rows: &Rows,
    g: &Geometry,
) -> (Vec<Option<Patch>>, Option<Vec<LineRun>>, Vec<Painted>) {
    let Some(rules) = req.rules.as_ref().filter(|rules| !rules.is_empty()) else {
        // Explicit themes own the series ink and stroke width, including dark
        // and high-contrast surfaces. Viridis is the unthemed default.
        if req.trajectory && req.theme.is_none() {
            let mut runs = Vec::new();
            let mut paints = Vec::new();
            for (i, segment) in g.segments.iter().enumerate() {
                for end in 1..segment.len() {
                    let n = segment.len() - 1;
                    let mut paint = Painted::resolve(MarkKind::Line, None, req.theme(), 0.);
                    paint.stroke = Some(trajectory_color(end - 1, n).into());
                    paint.stroke_width =
                        Some(1. + 4. * (end - 1) as f64 / n.saturating_sub(1).max(1) as f64);
                    runs.push(LineRun(i, end - 1, end));
                    paints.push(paint);
                }
            }
            return (Vec::new(), Some(runs), paints);
        }
        return (Vec::new(), None, Vec::new());
    };
    let theme = req.theme();
    let patches: Vec<_> = match rows {
        Rows::Line(rows) => rows
            .iter()
            .enumerate()
            .filter_map(|(index, row)| {
                let (x, y) = (row.x?, row.y?);
                Some(rules.style(&Datum {
                    id: &row.id,
                    value: Some(y),
                    x: Some(x),
                    y: Some(y),
                    category: None,
                    index,
                }))
            })
            .collect(),
        Rows::Bar(rows) => rows
            .iter()
            .enumerate()
            .filter_map(|(index, row)| {
                let value = row.value?;
                Some(rules.style(&Datum {
                    id: &row.id,
                    value: Some(value),
                    x: None,
                    y: Some(value),
                    category: Some(&row.category),
                    index,
                }))
            })
            .collect(),
    };
    if !matches!(req.chart, Chart::Line) {
        return (patches, None, Vec::new());
    }
    // The stroke between two points takes the style of the point it arrives
    // at, so a projection begins at the last settled observation.
    let stroke = |point: usize| {
        let patch = patches.get(point).and_then(Option::as_ref);
        Painted::resolve(MarkKind::Line, patch, theme, 0.0)
    };
    let (mut runs, mut paint) = (Vec::new(), Vec::new());
    let mut offset = 0;
    for (index, segment) in g.segments.iter().enumerate() {
        if segment.len() > 1 {
            let mut first = 0;
            let mut current = stroke(offset + 1);
            for point in 2..segment.len() {
                let next = stroke(offset + point);
                if next != current {
                    runs.push(LineRun(index, first, point - 1));
                    paint.push(std::mem::replace(&mut current, next));
                    first = point - 1;
                }
            }
            runs.push(LineRun(index, first, segment.len() - 1));
            paint.push(current);
        }
        offset += segment.len();
    }
    (patches, Some(runs), paint)
}

pub fn legend_step(theme: &ResolvedTheme) -> f64 {
    theme.typography.legend_size.max(theme.legend.swatch_size) + 6.0
}

pub fn prepare(req: &Request) -> Result<Scene<'_>, Error> {
    let theme = req.theme();
    let metrics = Metrics::new(theme);
    let scale = metrics.tick_scale;
    let horizontal = req.orientation == Some(Orientation::Horizontal);
    if let Rows::Bar(rows) = &req.rows {
        crate::input::check_bar_traces(rows, req.units.as_ref())?;
    }
    let rows = req.display_rows();
    let mut g = match rows.as_ref() {
        Rows::Line(rows) => line(
            rows,
            &req.fill_area,
            &req.series,
            req.plot,
            req.forecast_steps,
            req.x_extent,
            req.y_extent,
        )?,
        Rows::Bar(rows) => bar(
            rows,
            req.plot,
            req.y_extent.or(req.x_extent),
            horizontal,
            theme,
            scale,
        )?,
    };
    let mut area_segments = Vec::new();
    for (i, segment) in g.segments.iter_mut().enumerate() {
        if let Some(curve) = req.curve {
            smooth(segment, curve);
        }
        if segment.len() >= 2
            && req
                .fill_area
                .includes(segment[0].series_index.map(|s| &req.series[s]))
        {
            area_segments.push(i);
        }
    }
    if !area_segments.is_empty() {
        if let Some([lo, hi]) = g.y_domain {
            g.baseline = Some(project(0.0, hi, lo, req.plot.height));
        }
    }
    // Use the same wording for the fitted axes and the displayed table.
    // The raw rows and semantic cells remain numeric for linking and analysis.
    let time = req
        .units
        .as_ref()
        .and_then(|u| u.x.as_ref())
        .map(|time| Unit::Time(&time.0));
    let money = req
        .units
        .as_ref()
        .and_then(|u| u.y.as_ref().or(u.value.as_ref()))
        .map(|m| Unit::Currency(&m.0));
    if horizontal || matches!(req.chart, Chart::Line) {
        g.ticks.x = numeric_ticks(
            g.x_domain,
            req.plot.width,
            false,
            scale,
            if horizontal { money } else { time },
        );
    }
    if !horizontal {
        g.ticks.y = numeric_ticks(g.y_domain, req.plot.height, true, scale, money);
    }
    let display_cells = req.units.as_ref().map(|_| {
        let amount = |value: Option<f64>| value.zip(money).map(|(v, u)| u.label(v));
        match rows.as_ref() {
            Rows::Line(lines) => lines
                .iter()
                .map(|row| [row.x.zip(time).map(|(v, u)| u.label(v)), amount(row.y)])
                .collect(),
            Rows::Bar(bars) => bars.iter().map(|row| [None, amount(row.value)]).collect(),
        }
    });
    let chrome = req.chrome;
    // An axis that is not drawn has no ticks to label.
    if !chrome.x {
        g.ticks.x.clear();
    }
    if !chrome.y {
        g.ticks.y.clear();
    }
    let fitted = MarkSizes::fit(req.plot, theme);
    // A side with nothing drawn on it keeps only the room an edge mark needs, at most a quarter of the plot.
    let short = sizes::short_side(req.plot.width, req.plot.height);
    let reach = match req.chart {
        Chart::Line => fitted.point_radius.max(fitted.line_width / 2.0),
        Chart::Bar => 0.0,
    };
    let edge = sizes::inset(reach, short);
    let y_tick_width = g
        .ticks
        .y
        .iter()
        .map(|t| {
            if horizontal || money.is_some() {
                category_width(&t.label)
            } else {
                t.label.len() as f64 * 8.0
            }
        })
        .fold(0.0, f64::max)
        * scale;
    // Reserve the full width of centered categories and single-valued x ticks.
    let mut left = if chrome.y {
        12.0 + (metrics.tick + 3.0) + y_tick_width
    } else {
        edge
    };
    let mut right: f64 = if chrome.x { 16.0 } else { edge };
    for t in &g.ticks.x {
        let width = match req.chart {
            Chart::Bar if !horizontal => category_width(&t.label) * scale,
            _ if time.is_some() || money.is_some() && horizontal => {
                category_width(&t.label) * scale
            }
            _ => t.label.chars().count() as f64 * 8.0 * scale,
        };
        let (before, after) = if t.pixel == 0.0 {
            (0.0, width)
        } else if t.pixel == req.plot.width {
            (width, 0.0)
        } else {
            (width / 2.0, width / 2.0)
        };
        left = left.max(before - t.pixel + 8.0);
        right = right.max(t.pixel + after - req.plot.width + 8.0);
    }
    let labels = &req.labels;
    let t = &theme.typography;
    let chars = |text: &str| text.chars().count() as f64;
    let drawn = |shown: bool, width: f64| if shown { width } else { 0.0 };
    let text_width = drawn(
        chrome.title,
        chars(&labels.title) * 19.0 * (t.title_size / 18.0),
    )
    .max(drawn(
        chrome.x,
        chars(&labels.x_label) * 14.0 * (t.label_size / 12.0),
    ))
    .max(drawn(
        chrome.y,
        chars(&labels.y_label) * 14.0 * (t.label_size / 12.0),
    ))
    .max(drawn(
        chrome.legend,
        req.series
            .iter()
            .map(|s| chars(s))
            .reduce(f64::max)
            .unwrap_or_else(|| chars(&labels.series_label))
            * 14.0
            * (t.legend_size / 12.0)
            + theme.legend.swatch_size
            + 13.0,
    ));
    // The title sits above the y axis's own label; either needs the room above the plot.
    let top = if chrome.title {
        metrics.top
    } else if chrome.y {
        -metrics.y_label_y + t.label_size + 4.0
    } else {
        edge
    };
    let bottom = if chrome.legend {
        metrics.bottom + req.series.len().saturating_sub(1) as f64 * legend_step(theme)
    } else if chrome.x {
        metrics.x_label_y + 8.0
    } else {
        edge
    };
    let direct_labels = endpoints(req, &g, &mut left, &mut right);
    let bottom = direct_labels.last().map_or(bottom, |last| {
        bottom.max(last.text_y + last.font_size - req.plot.height)
    });
    let plot_rect = Rect {
        x: left,
        y: top,
        width: req.plot.width,
        height: req.plot.height,
    };
    let viewport = Size {
        width: left + req.plot.width.max(req.measured_text.unwrap_or(text_width)) + right,
        height: plot_rect.y + req.plot.height + bottom,
    };
    let usual = MarkSizes {
        point_radius: theme.marks.line.point_radius,
        line_width: theme.marks.line.width,
        crowded: Vec::new(),
    };
    let reported = chrome != Chrome::default()
        || fitted.point_radius != usual.point_radius
        || fitted.line_width != usual.line_width;
    let (patches, line_runs, run_paint) = styles(req, &rows, &g);
    let mut scene = Scene {
        trajectory: req.trajectory
            && req.theme.is_none()
            && req.rules.as_ref().is_none_or(|rules| rules.is_empty()),
        intent: None,
        line_runs,
        report: req.theme.as_ref().map(ResolvedTheme::report),
        theme,
        metrics,
        data_states: patches
            .iter()
            .zip(&g.navigation)
            .filter_map(|(patch, id)| {
                let state = patch.as_ref()?.state();
                (state != DataState::Settled).then(|| (id.clone(), state.as_str()))
            })
            .collect(),
        patches,
        run_paint,
        ingestion: req.stream.as_ref().map(|owner| owner.progress()),
        version: 3,
        chart: req.chart,
        series: &req.series,
        plot: req.plot,
        plot_rect,
        viewport,
        horizontal_margin: left + right,
        labels: &req.labels,
        display_cells,
        rows,
        sort: req.sort,
        curve: req.curve,
        direct_labels,
        area_segments,
        area_opacity: req.area_opacity,
        last_retained_id: (req.sort.is_some() || !req.series.is_empty())
            .then_some(&req.rows)
            .and_then(|rows| match rows {
                Rows::Bar(rows) => rows.last().map(|r| r.id.as_str()),
                Rows::Line(rows) => rows.last().map(|r| r.id.as_str()),
            }),
        sort_description: req.sort.map(|sort| match sort {
            Sort::X => "Each line segment is ordered by increasing x.",
            Sort::ValueAsc => "Bars are ordered from lowest to highest signed value.",
            Sort::ValueDesc => "Bars are ordered from highest to lowest signed value.",
            Sort::MagnitudeAsc => "Bars are ordered by absolute value, smallest first.",
            Sort::MagnitudeDesc => "Bars are ordered by absolute value, largest first.",
        }),
        orientation: req.orientation,
        geometry: g,
        requested_direction: req.direction,
        annotations: Vec::new(),
        direction: None,
        sizes: reported.then_some(fitted),
        chrome,
    };
    scene.annotations = req
        .annotations
        .iter()
        .filter_map(|a| scene.place_label(a))
        .collect();
    if scene
        .annotations
        .iter()
        .any(|a| a.source.placement == "auto")
    {
        crate::annotation_placement::place_export(&mut scene)?;
    }
    if req.direction {
        scene.direction = scene.path_direction(req.trajectory);
    }
    // The receipt reads the facts the frame report reads, from the scene as drawn.
    scene.intent = req
        .intent
        .as_ref()
        .map(|intent| crate::intent_receipt(&scene, intent));
    Ok(scene)
}

// Declared last so that every line above keeps its number: panic locations
// are compiled into the chart owners, and this module is not part of them.
pub mod frame;
pub mod rect;
pub mod ticks;
