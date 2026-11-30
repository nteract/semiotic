#![forbid(unsafe_code)]

use std::collections::BTreeSet;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Coordinate {
    Missing,
    Number(f64),
    Invalid,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Row {
    pub id: u32,
    pub x: Coordinate,
    pub y: Coordinate,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Plot {
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SemanticRow {
    pub id: u32,
    pub x: Option<f64>,
    pub y: Option<f64>,
}

#[derive(Debug, PartialEq)]
pub struct Scene {
    pub source_revision: u32,
    pub plot: Plot,
    pub x_domain: Option<[f64; 2]>,
    pub y_domain: Option<[f64; 2]>,
    pub marks: Vec<(u32, f64, f64)>,
    pub omissions: Vec<(u32, Vec<&'static str>)>,
    pub rows: Vec<SemanticRow>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    InvalidPlot,
    DuplicateId(u32),
    InvalidCoordinate { id: u32, field: &'static str },
}

impl Coordinate {
    fn normalize(self, id: u32, field: &'static str) -> Result<Option<f64>, Error> {
        match self {
            Coordinate::Missing => Ok(None),
            Coordinate::Number(value) if value.is_finite() => {
                Ok(Some(if value == 0.0 { 0.0 } else { value }))
            }
            _ => Err(Error::InvalidCoordinate { id, field }),
        }
    }
}

fn extend_domain(domain: &mut Option<[f64; 2]>, value: f64) {
    match domain {
        Some([lo, hi]) => {
            *lo = lo.min(value);
            *hi = hi.max(value);
        }
        None => *domain = Some([value, value]),
    }
}

// Both endpoints and the sample are finite. Reversing the endpoints measures
// distance from the top of the y-axis directly, including close to that end.
fn project(value: f64, from: f64, to: f64, pixels: f64) -> f64 {
    if from == to {
        return pixels * 0.5;
    }
    if value == from {
        return 0.0;
    }
    if value == to {
        return pixels;
    }
    let mut span = (to - from).abs();
    let mut distance = (value - from).abs();
    let mut correction = 1.0;
    if span.is_infinite() {
        span = (to * 0.5 - from * 0.5).abs();
        if distance.is_infinite() {
            distance = (value * 0.5 - from * 0.5).abs();
        } else {
            correction = 0.5;
        }
    }

    let fraction = (distance / span) * correction;
    let position = if fraction < f64::MIN_POSITIVE && pixels > 1.0 {
        // The ratio may round to zero before a large viewport magnifies it.
        // Reorder the product and division while keeping intermediates finite.
        let scale = pixels / span;
        if scale.is_normal() {
            (distance * scale) * correction
        } else {
            ((distance * pixels) / span) * correction
        }
    } else {
        fraction * pixels
    };
    position.min(pixels)
}

/// Prepare mark positions and accessible rows in source order. Missing pairs
/// remain in the accessible projection and are omitted from both domains.
pub fn prepare_scatter(rows: &[Row], plot: Plot, source_revision: u32) -> Result<Scene, Error> {
    if !plot.width.is_finite()
        || plot.width <= 0.0
        || !plot.height.is_finite()
        || plot.height <= 0.0
    {
        return Err(Error::InvalidPlot);
    }
    let mut scene = Scene {
        source_revision,
        plot,
        x_domain: None,
        y_domain: None,
        marks: Vec::new(),
        omissions: Vec::new(),
        rows: Vec::with_capacity(rows.len()),
    };
    let mut ids = BTreeSet::new();
    for row in rows {
        if !ids.insert(row.id) {
            return Err(Error::DuplicateId(row.id));
        }
        let x = row.x.normalize(row.id, "x")?;
        let y = row.y.normalize(row.id, "y")?;
        match (x, y) {
            (Some(x), Some(y)) => {
                extend_domain(&mut scene.x_domain, x);
                extend_domain(&mut scene.y_domain, y);
            }
            (None, None) => scene.omissions.push((row.id, vec!["x", "y"])),
            (None, Some(_)) => scene.omissions.push((row.id, vec!["x"])),
            (Some(_), None) => scene.omissions.push((row.id, vec!["y"])),
        }
        scene.rows.push(SemanticRow { id: row.id, x, y });
    }
    if let (Some([xmin, xmax]), Some([ymin, ymax])) = (scene.x_domain, scene.y_domain) {
        for row in &scene.rows {
            if let (Some(x), Some(y)) = (row.x, row.y) {
                scene.marks.push((
                    row.id,
                    project(x, xmin, xmax, plot.width),
                    project(y, ymax, ymin, plot.height),
                ));
            }
        }
    }
    Ok(scene)
}
