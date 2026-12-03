#![forbid(unsafe_code)]

pub mod chart;
mod domains;
mod observation;
mod observation_domain;

use std::collections::BTreeSet;

pub mod engine;
pub mod projection;
pub use projection::{Plot, Scene, SemanticRow};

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

use semiotic_chart_core::project;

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
    let (x_domain, y_domain) =
        observation_domain::scan(&rows, semiotic_chart_core::extend_bounds).unzip();
    project_rows(rows, plot, source_revision, x_domain, y_domain)
}

/// Project a complete window or just its new suffix in the *whole* window's
/// coordinate system. Missing pairs contribute to the table and omissions only.
fn project_rows(
    rows: Vec<SemanticRow>,
    plot: Plot,
    source_revision: u32,
    x_domain: Option<[f64; 2]>,
    y_domain: Option<[f64; 2]>,
) -> Scene {
    observation::project_rows(rows, plot, source_revision, x_domain, y_domain, |x, y| {
        let [xmin, xmax] = x_domain.expect("drawable row has an x domain");
        let [ymin, ymax] = y_domain.expect("drawable row has a y domain");
        (
            project(x, xmin, xmax, plot.width),
            project(y, ymax, ymin, plot.height),
        )
    })
}
