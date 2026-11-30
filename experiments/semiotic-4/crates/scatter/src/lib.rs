#![forbid(unsafe_code)]

pub mod chart;

use std::collections::BTreeSet;

pub mod engine;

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

use semiotic_chart_core::{extend_domain, project};

/// Prepare mark positions and accessible rows in source order. Missing pairs
/// remain in the accessible projection and are omitted from both domains.
pub fn prepare_scatter(rows: &[Row], plot: Plot, source_revision: u32) -> Result<Scene, Error> {
    plot.validate()?;
    let mut ids = BTreeSet::new();
    let mut normalized = Vec::with_capacity(rows.len());
    for &row in rows {
        if !ids.insert(row.id) {
            return Err(Error::DuplicateId(row.id));
        }
        normalized.push(row.normalize()?);
    }
    Ok(prepare_normalized(normalized, plot, source_revision))
}

impl Plot {
    fn validate(self) -> Result<(), Error> {
        if self.width.is_finite()
            && self.width > 0.0
            && self.height.is_finite()
            && self.height > 0.0
        {
            Ok(())
        } else {
            Err(Error::InvalidPlot)
        }
    }
}

impl Row {
    fn normalize(self) -> Result<SemanticRow, Error> {
        Ok(SemanticRow {
            id: self.id,
            x: self.x.normalize(self.id, "x")?,
            y: self.y.normalize(self.id, "y")?,
        })
    }
}

fn prepare_normalized(rows: Vec<SemanticRow>, plot: Plot, source_revision: u32) -> Scene {
    let mut scene = Scene {
        source_revision,
        plot,
        x_domain: None,
        y_domain: None,
        marks: Vec::new(),
        omissions: Vec::new(),
        rows,
    };
    for row in &scene.rows {
        let (x, y) = (row.x, row.y);
        match (x, y) {
            (Some(x), Some(y)) => {
                extend_domain(&mut scene.x_domain, x);
                extend_domain(&mut scene.y_domain, y);
            }
            (None, None) => scene.omissions.push((row.id, vec!["x", "y"])),
            (None, Some(_)) => scene.omissions.push((row.id, vec!["x"])),
            (Some(_), None) => scene.omissions.push((row.id, vec!["y"])),
        }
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
    scene
}
