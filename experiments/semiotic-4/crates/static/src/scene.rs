use crate::input::{valid_category, valid_id, BarRow, Chart, Labels, LineRow, Request, Rows, Size};
use crate::Error;
use semiotic_chart_core::{extend_domain, project, project_length, tick_label, ticks};
use serde::Serialize;
use std::collections::BTreeSet;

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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scene<'a> {
    pub version: u32,
    pub chart: Chart,
    pub labels: &'a Labels,
    pub plot: Size,
    pub viewport: Size,
    pub plot_rect: Rect,
    pub rows: &'a Rows,
    #[serde(flatten)]
    pub geometry: Geometry,
}

fn numeric_ticks(domain: Option<[f64; 2]>, pixels: f64, vertical: bool) -> Vec<Tick> {
    ticks(domain, pixels, vertical, &|v| tick_label(v).len())
        .into_iter()
        .map(|t| Tick {
            label: tick_label(t.value),
            pixel: t.pixel,
        })
        .collect()
}

fn admit_id<'a>(id: &'a str, ids: &mut BTreeSet<&'a str>) -> Result<(), Error> {
    if !valid_id(id) {
        return Err("invalidId");
    }
    if !ids.insert(id) {
        return Err("duplicateId");
    }
    Ok(())
}

fn line(rows: &[LineRow], plot: Size) -> Result<Geometry, Error> {
    let mut g = Geometry::default();
    let mut ids = BTreeSet::new();
    for row in rows {
        admit_id(&row.id, &mut ids)?;
        match (row.x, row.y) {
            (Some(x), Some(y)) => {
                extend_domain(&mut g.x_domain, x);
                extend_domain(&mut g.y_domain, y);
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
    g.ticks.x = numeric_ticks(g.x_domain, plot.width, false);
    Ok(g)
}

fn bar(rows: &[BarRow], plot: Size) -> Result<Geometry, Error> {
    let mut g = Geometry::default();
    let mut ids = BTreeSet::new();
    let mut categories = BTreeSet::new();
    for row in rows {
        admit_id(&row.id, &mut ids)?;
        if !valid_category(&row.category) {
            return Err("invalidCategory");
        }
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
    // Fit actual category labels in source order; every category stays in the table.
    let mut right = f64::NEG_INFINITY;
    for (i, category) in g.categories.iter().enumerate() {
        let center = (i as f64 + 0.5) * band;
        let half_label = category.chars().count() as f64 * 4.0;
        if center - half_label >= right {
            g.ticks.x.push(Tick {
                label: category.clone(),
                pixel: center,
            });
            right = center + half_label + 10.0;
        }
    }
    if let Some([lo, hi]) = g.y_domain {
        let baseline = project(0.0, hi, lo, plot.height);
        g.baseline = Some(baseline);
        for (i, row) in rows.iter().enumerate() {
            if let Some(value) = row.value {
                let y = project(value, hi, lo, plot.height);
                g.bars.push(Bar {
                    id: row.id.clone(),
                    category: row.category.clone(),
                    value,
                    rect: Rect {
                        x: (i as f64 + 0.1) * band,
                        y: baseline.min(y),
                        width: 0.8 * band,
                        height: project_length(0.0, value, [lo, hi], plot.height),
                    },
                });
                g.navigation.push(row.id.clone());
            }
        }
    }
    Ok(g)
}

pub fn prepare(req: &Request) -> Result<Scene<'_>, Error> {
    let mut g = match &req.rows {
        Rows::Line(rows) => line(rows, req.plot)?,
        Rows::Bar(rows) => bar(rows, req.plot)?,
    };
    g.ticks.y = numeric_ticks(g.y_domain, req.plot.height, true);
    let y_tick_width = g.ticks.y.iter().map(|t| t.label.len()).max().unwrap_or(0) as f64 * 8.0;
    // Reserve the full width of centered categories and single-valued x ticks.
    let mut left = 20.0 + y_tick_width;
    let mut right: f64 = 16.0;
    for t in &g.ticks.x {
        let width = t.label.chars().count() as f64 * 8.0;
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
    let text_width = (labels.title.chars().count() * 19)
        .max(labels.x_label.chars().count() * 14)
        .max(labels.y_label.chars().count() * 14)
        .max(labels.series_label.chars().count() * 14 + 21);
    let plot_rect = Rect {
        x: left,
        y: 68.0,
        width: req.plot.width,
        height: req.plot.height,
    };
    let viewport = Size {
        width: left + req.plot.width.max(text_width as f64) + right,
        height: plot_rect.y + req.plot.height + 82.0,
    };
    Ok(Scene {
        version: 3,
        chart: req.chart,
        plot: req.plot,
        plot_rect,
        viewport,
        labels: &req.labels,
        rows: &req.rows,
        geometry: g,
    })
}
