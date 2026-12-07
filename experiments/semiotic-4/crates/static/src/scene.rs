use crate::input::{BarRow, Chart, Labels, LineRow, Request, Rows, Size};
use crate::Error;
use semiotic_chart_core::axis_labels::{solve, AxisLabelRequest, LabelInterval, LabelPlan};
use semiotic_chart_core::theme::{DataState, Datum, MarkKind, Painted, Patch, ResolvedTheme};
use semiotic_chart_core::{extend_domain, project, project_length, tick_label, ticks};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Serialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Serialize)]
pub struct Point {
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
    pub fn paint_y_height(&self, plot_height: f64) -> (f64, f64) {
        if self.value == 0.0 {
            let height = plot_height.min(1.);
            (
                (self.rect.y - height / 2.).clamp(0., plot_height - height),
                height,
            )
        } else {
            (self.rect.y, self.rect.height)
        }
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) ingestion: Option<crate::line_stream::Progress>,
    pub version: u32,
    pub chart: Chart,
    pub labels: &'a Labels,
    pub plot: Size,
    pub viewport: Size,
    pub plot_rect: Rect,
    pub rows: &'a Rows,
    #[serde(flatten)]
    pub geometry: Geometry,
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
}

fn numeric_ticks(domain: Option<[f64; 2]>, pixels: f64, vertical: bool, scale: f64) -> Vec<Tick> {
    ticks(domain, pixels, vertical, &|v| {
        (tick_label(v).len() as f64 * scale).ceil() as usize
    })
    .into_iter()
    .map(|t| Tick {
        label: tick_label(t.value),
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

fn line(
    rows: &[LineRow],
    plot: Size,
    forecast_steps: Option<usize>,
    y_extent: Option<[f64; 2]>,
    tick_scale: f64,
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
    extend_y(&mut g, y_extent);
    if let (Some([xmin, xmax]), Some([ymin, ymax])) = (g.x_domain, g.y_domain) {
        let mut segment = Vec::new();
        for row in rows {
            if let (Some(x), Some(y)) = (row.x, row.y) {
                segment.push(Point {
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
    g.ticks.x = numeric_ticks(g.x_domain, plot.width, false, tick_scale);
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

fn extend_y(g: &mut Geometry, extent: Option<[f64; 2]>) {
    if g.y_domain.is_some() {
        for value in extent.into_iter().flatten() {
            extend_domain(&mut g.y_domain, value);
        }
    }
}

fn bar(
    rows: &[BarRow],
    plot: Size,
    y_extent: Option<[f64; 2]>,
    theme: &ResolvedTheme,
    tick_scale: f64,
) -> Result<Geometry, Error> {
    let mut g = Geometry::default();
    let mut ids = BTreeSet::new();
    let mut categories = BTreeSet::new();
    for row in rows {
        admit_id(&row.id, &mut ids)?;
        if !categories.insert(&row.category) {
            return Err("duplicateCategory");
        }
        g.categories.push(row.category.clone());
        if let Some(value) = row.value {
            extend_domain(&mut g.y_domain, 0.0);
            extend_domain(&mut g.y_domain, value);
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
    let band = plot.width / rows.len() as f64;
    // Round the static font budget outwards to 1/64 pixel. The
    // input profile bounds plot widths and category lengths, so both scaled
    // coordinates fit in i32. Every source category retains its table row.
    let center = |i: usize| (i as f64 + 0.5) * band;
    let labels = g
        .categories
        .iter()
        .enumerate()
        .map(|(i, category)| {
            let half_width = category_width(category) * tick_scale / 2.0;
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
    g.ticks.x = selected
        .selected
        .into_iter()
        .map(|i| Tick {
            label: g.categories[i].clone(),
            pixel: center(i),
        })
        .collect();
    extend_y(&mut g, y_extent);
    if let Some([lo, hi]) = g.y_domain {
        let baseline = project(0.0, hi, lo, plot.height);
        g.baseline = Some(baseline);
        let shape = &theme.marks.bar;
        let full = (1.0 - shape.band_padding) * band;
        let width = shape.max_width.map_or(full, |max| full.min(max));
        for (i, row) in rows.iter().enumerate() {
            if let Some(value) = row.value {
                let y = project(value, hi, lo, plot.height);
                // A capped bar stays centered in its band.
                let x = if width < full {
                    center(i) - width / 2.0
                } else {
                    (i as f64 + shape.band_padding / 2.0) * band
                };
                g.bars.push(Bar {
                    id: row.id.clone(),
                    category: row.category.clone(),
                    value,
                    rect: Rect {
                        x,
                        y: baseline.min(y),
                        width,
                        height: project_length(0.0, value, [lo, hi], plot.height),
                    },
                });
                g.navigation.push(row.id.clone());
            }
        }
    }
    Ok(g)
}

/// The rule style of every drawable record, and the stroked runs of each line.
fn styles(req: &Request, g: &Geometry) -> (Vec<Option<Patch>>, Option<Vec<LineRun>>, Vec<Painted>) {
    let Some(rules) = req.rules.as_ref().filter(|rules| !rules.is_empty()) else {
        return (Vec::new(), None, Vec::new());
    };
    let theme = req.theme();
    let patches: Vec<_> = match &req.rows {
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

pub fn prepare(req: &Request) -> Result<Scene<'_>, Error> {
    let theme = req.theme();
    let metrics = Metrics::new(theme);
    let scale = metrics.tick_scale;
    let mut g = match &req.rows {
        Rows::Line(rows) => line(rows, req.plot, req.forecast_steps, req.y_extent, scale)?,
        Rows::Bar(rows) => bar(rows, req.plot, req.y_extent, theme, scale)?,
    };
    g.ticks.y = numeric_ticks(g.y_domain, req.plot.height, true, scale);
    let y_tick_width =
        g.ticks.y.iter().map(|t| t.label.len()).max().unwrap_or(0) as f64 * 8.0 * scale;
    // Reserve the full width of centered categories and single-valued x ticks.
    let mut left = 12.0 + (metrics.tick + 3.0) + y_tick_width;
    let mut right: f64 = 16.0;
    for t in &g.ticks.x {
        let width = match req.chart {
            Chart::Bar => category_width(&t.label) * scale,
            Chart::Line => t.label.chars().count() as f64 * 8.0 * scale,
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
    let text_width = (chars(&labels.title) * 19.0 * (t.title_size / 18.0))
        .max(chars(&labels.x_label) * 14.0 * (t.label_size / 12.0))
        .max(chars(&labels.y_label) * 14.0 * (t.label_size / 12.0))
        .max(
            chars(&labels.series_label) * 14.0 * (t.legend_size / 12.0)
                + theme.legend.swatch_size
                + 13.0,
        );
    let plot_rect = Rect {
        x: left,
        y: metrics.top,
        width: req.plot.width,
        height: req.plot.height,
    };
    let viewport = Size {
        width: left + req.plot.width.max(text_width) + right,
        height: plot_rect.y + req.plot.height + metrics.bottom,
    };
    let (patches, line_runs, run_paint) = styles(req, &g);
    let mut scene = Scene {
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
        plot: req.plot,
        plot_rect,
        viewport,
        labels: &req.labels,
        rows: &req.rows,
        geometry: g,
    };
    // The receipt reads the facts the frame report reads, from the scene as drawn.
    scene.intent = req
        .intent
        .as_ref()
        .map(|intent| crate::intent_receipt(&scene, intent));
    Ok(scene)
}

// Declared last so that every line above keeps its number: panic locations
// are compiled into the chart owners, and this module is not part of them.
pub mod rect;
