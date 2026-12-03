//! Bounded arrival-order waterfall. The historical swarm is built only for v3 differential replay.
use crate::{json, Error, MAX_INPUT_BYTES};
use semiotic_chart_core::project;
use serde::{Deserialize, Serialize};
#[cfg(feature = "historical-swarm-replay")]
use std::collections::BTreeMap;
use std::collections::{HashSet, VecDeque};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Row {
    id: String,
    time: f64,
    value: Option<f64>,
    category: Option<String>,
}
#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Plot {
    width: f64,
    height: f64,
}

#[derive(Deserialize)]
#[serde(
    tag = "chart",
    rename_all = "lowercase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Profile {
    Waterfall {
        #[serde(default)]
        initial_value: f64,
        #[serde(default = "default_gap")]
        gap: f64,
        #[serde(default = "default_gain")]
        positive_color: String,
        #[serde(default = "default_loss")]
        negative_color: String,
    },
    #[cfg(feature = "historical-swarm-replay")]
    Swarm {
        #[serde(default = "default_radius")]
        radius: f64,
        #[serde(default = "default_opacity")]
        opacity: f64,
        #[serde(default = "default_fill")]
        fill: String,
        #[serde(default)]
        colors: BTreeMap<String, String>,
    },
}
fn default_gap() -> f64 {
    1.0
}
fn default_gain() -> String {
    "#28a745".into()
}
fn default_loss() -> String {
    "#dc3545".into()
}
#[cfg(feature = "historical-swarm-replay")]
fn default_radius() -> f64 {
    3.0
}
#[cfg(feature = "historical-swarm-replay")]
fn default_opacity() -> f64 {
    0.7
}
#[cfg(feature = "historical-swarm-replay")]
fn default_fill() -> String {
    "#007bff".into()
}

#[derive(Deserialize)]
struct Request {
    capacity: usize,
    plot: Plot,
    #[serde(default, deserialize_with = "data")]
    data: Option<Vec<Row>>,
    #[serde(flatten)]
    profile: Profile,
}
fn data<'de, D: serde::Deserializer<'de>>(parser: D) -> Result<Option<Vec<Row>>, D::Error> {
    Vec::<Row>::deserialize(parser).map(Some)
}

#[derive(Serialize)]
#[serde(
    tag = "type",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
enum Mark<'a> {
    Rect {
        id: &'a str,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        baseline: f64,
        cum_end: f64,
        delta: f64,
        fill: &'a str,
    },
    #[cfg(feature = "historical-swarm-replay")]
    Point {
        id: &'a str,
        x: f64,
        y: f64,
        r: f64,
        opacity: f64,
        fill: &'a str,
    },
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Scene<'a> {
    chart: &'static str,
    revision: u32,
    capacity: usize,
    plot: Plot,
    x_domain: Option<[f64; 2]>,
    y_domain: Option<[f64; 2]>,
    baseline: Option<f64>,
    rows: Vec<&'a Row>,
    marks: Vec<Mark<'a>>,
}
fn finite(value: f64) -> Result<f64, Error> {
    if value.is_finite() {
        Ok(value)
    } else {
        Err("numericOverflow")
    }
}
fn extent(values: impl Iterator<Item = f64>) -> Option<[f64; 2]> {
    values.fold(None, |range, v| {
        Some(range.map_or([v, v], |[a, b]: [f64; 2]| [a.min(v), b.max(v)]))
    })
}

pub struct TimePlot {
    profile: Profile,
    plot: Plot,
    capacity: usize,
    rows: VecDeque<Row>,
    carry: f64,
    revision: u32,
    frame: Vec<u8>,
}

impl TimePlot {
    pub fn open(bytes: &[u8]) -> Result<Self, Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        let Request {
            profile,
            plot,
            capacity,
            data,
        } = serde_json::from_slice(bytes).map_err(|_| "invalidInput")?;
        if !(1..=50_000).contains(&capacity)
            || !(1.0..=32767.0).contains(&plot.width)
            || !(1.0..=32767.0).contains(&plot.height)
        {
            return Err("invalidCapacityOrPlot");
        }
        match &profile {
            Profile::Waterfall { gap, .. } if *gap < 0.0 => return Err("invalidGap"),
            #[cfg(feature = "historical-swarm-replay")]
            Profile::Swarm {
                radius, opacity, ..
            } if *radius <= 0.0 || !(0.0..=1.0).contains(opacity) => {
                return Err("invalidSwarmStyle")
            }
            _ => {}
        }
        let revision = u32::from(data.is_some());
        let mut feed = Self {
            profile,
            plot,
            capacity,
            rows: VecDeque::new(),
            carry: 0.0,
            revision: 0,
            frame: Vec::new(),
        };
        feed.apply(data.unwrap_or_default(), revision)?;
        Ok(feed)
    }
    pub fn snapshot(&self) -> &[u8] {
        &self.frame
    }
    pub fn push(&mut self, bytes: &[u8]) -> Result<(), Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        let raw: &serde_json::value::RawValue =
            serde_json::from_slice(bytes).map_err(|_| "invalidInput")?;
        let batch = if raw.get().starts_with('[') {
            serde_json::from_str(raw.get()).map_err(|_| "invalidRows")?
        } else {
            vec![serde_json::from_str(raw.get()).map_err(|_| "invalidRow")?]
        };
        let revision = self.revision.checked_add(1).ok_or("revisionOverflow")?;
        self.apply(batch, revision)
    }
    fn apply(&mut self, batch: Vec<Row>, revision: u32) -> Result<(), Error> {
        if batch.len() > 50_000 {
            return Err("tooManyRows");
        }
        if batch.iter().any(|r| r.id.is_empty()) {
            return Err("emptyId");
        }
        // Validate every intermediate insertion, including evictions inside a large batch.
        let mut ids: HashSet<&str> = self.rows.iter().map(|r| r.id.as_str()).collect();
        let mut oldest = self.rows.iter().chain(&batch);
        let mut carry = self.carry;
        for row in &batch {
            if ids.len() == self.capacity {
                let evicted = oldest.next().expect("full window has a first row");
                ids.remove(evicted.id.as_str());
                if matches!(self.profile, Profile::Waterfall { .. }) {
                    carry = finite(carry + evicted.value.unwrap_or(0.0))?;
                }
            }
            if !ids.insert(&row.id) {
                return Err("duplicateId");
            }
        }
        let drop = (self.rows.len() + batch.len()).saturating_sub(self.capacity);
        let rows = self.rows.iter().chain(&batch).skip(drop).collect();
        let frame = self.render(rows, carry, revision)?;
        let removed = self.rows.len().min(drop);
        self.rows.drain(..removed);
        self.rows.extend(batch.into_iter().skip(drop - removed));
        self.carry = carry;
        self.revision = revision;
        self.frame = frame;
        Ok(())
    }

    fn render<'a>(
        &'a self,
        rows: Vec<&'a Row>,
        carry: f64,
        revision: u32,
    ) -> Result<Vec<u8>, Error> {
        let plot = self.plot;
        let mut x_domain = extent(rows.iter().map(|r| r.time));
        let mut marks = Vec::with_capacity(rows.len());
        let (chart, baseline, y_domain) = match &self.profile {
            #[cfg(feature = "historical-swarm-replay")]
            Profile::Swarm {
                radius,
                opacity,
                fill,
                colors,
            } => {
                let ys = extent(rows.iter().filter_map(|r| r.value));
                if let (Some([x0, x1]), Some([y0, y1])) = (x_domain, ys) {
                    for row in &rows {
                        if let Some(value) = row.value {
                            marks.push(Mark::Point {
                                id: &row.id,
                                x: project(row.time, x0, x1, plot.width),
                                y: project(value, y1, y0, plot.height),
                                r: *radius,
                                opacity: *opacity,
                                fill: row
                                    .category
                                    .as_ref()
                                    .and_then(|c| colors.get(c))
                                    .filter(|color| !color.is_empty())
                                    .unwrap_or(fill),
                            });
                        }
                    }
                }
                ("swarm", None, ys)
            }
            Profile::Waterfall {
                initial_value,
                gap,
                positive_color,
                negative_color,
            } => {
                let start = finite(initial_value + carry)?;
                let mut ends = Vec::with_capacity(rows.len());
                let (mut last, mut lo, mut hi) = (start, start.min(0.0), start.max(0.0));
                if let Some([min, max]) = x_domain {
                    // Distinct endpoint neighbors suffice for v3's half-interval margins.
                    // Two linear scans avoid sorting the whole window.
                    if min != max {
                        let second = rows
                            .iter()
                            .map(|r| r.time)
                            .filter(|v| *v > min)
                            .fold(max, f64::min);
                        let penultimate = rows
                            .iter()
                            .map(|r| r.time)
                            .filter(|v| *v < max)
                            .fold(min, f64::max);
                        x_domain = Some([
                            finite(min - (second - min) / 2.0)?,
                            finite(max + (max - penultimate) / 2.0)?,
                        ]);
                    }
                    let [x0, x1] = x_domain.unwrap();
                    for row in &rows {
                        if let Some(delta) = row.value {
                            let end = finite(last + delta)?;
                            lo = lo.min(end);
                            hi = hi.max(end);
                            ends.push((
                                row.id.as_str(),
                                project(row.time, x0, x1, plot.width),
                                last,
                                end,
                                delta,
                            ));
                            last = end;
                        }
                    }
                }
                for (i, &(id, center, before, end, delta)) in ends.iter().enumerate() {
                    let prev = i.checked_sub(1).map(|j| ends[j].1);
                    let next = ends.get(i + 1).map(|v| v.1);
                    let half = plot.width / 20.0;
                    let a = prev.map_or_else(
                        || center - next.map_or(half, |n| (n - center) / 2.0),
                        |p| (p + center) / 2.0,
                    );
                    let b = next.map_or_else(
                        || center + prev.map_or(half, |p| (center - p) / 2.0),
                        |n| (center + n) / 2.0,
                    );
                    let x = a.min(b) + gap / 2.0;
                    let width = a.max(b) - gap / 2.0 - x;
                    if width > 0.0 {
                        let top = project(end, hi, lo, plot.height);
                        let base = project(before, hi, lo, plot.height);
                        marks.push(Mark::Rect {
                            id,
                            x,
                            y: top.min(base),
                            width,
                            height: (base - top).abs(),
                            baseline: before,
                            cum_end: end,
                            delta,
                            fill: if delta >= 0.0 {
                                positive_color
                            } else {
                                negative_color
                            },
                        });
                    }
                }
                ("waterfall", Some(start), Some([lo, hi]))
            }
        };
        let scene = Scene {
            chart,
            revision,
            capacity: self.capacity,
            plot,
            x_domain,
            y_domain,
            baseline,
            rows,
            marks,
        };
        let mut bytes = Vec::new();
        json(&mut bytes, &scene)?;
        Ok(bytes)
    }
}
