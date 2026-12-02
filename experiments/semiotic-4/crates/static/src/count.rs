//! Fixed-width histogram and heatmap counts over the newest records in
//! arrival order. The queue stores only each record's bin or omission.
use crate::{Error, MAX_INPUT_BYTES};
use semiotic_chart_core::object::{object, objects, Object};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, VecDeque};

const MAX_ROWS: usize = 50_000;
const MAX_CELLS: usize = 1_000_000;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Chart {
    Histogram,
    Heatmap,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Bins {
    start: f64,
    step: f64,
    bins: usize,
}

struct Axis {
    spec: Bins,
    edges: Vec<f64>,
}

impl Axis {
    fn new(spec: Bins) -> Result<Self, Error> {
        if !spec.start.is_finite()
            || !spec.step.is_finite()
            || spec.step <= 0.0
            || !(1..=MAX_CELLS).contains(&spec.bins)
        {
            return Err("invalidBins");
        }
        let edges: Vec<_> = (0..=spec.bins)
            .map(|i| spec.start + spec.step * i as f64)
            .collect();
        if !edges[spec.bins].is_finite() || edges.windows(2).any(|e| e[0] >= e[1]) {
            return Err("invalidBins");
        }
        Ok(Self { spec, edges })
    }

    fn index(&self, value: f64, clamp_upper: bool) -> Option<usize> {
        if value < self.edges[0] {
            return None;
        }
        if value >= self.edges[self.spec.bins] {
            return clamp_upper.then_some(self.spec.bins - 1);
        }
        let estimate = ((value - self.spec.start) / self.spec.step) as usize;
        if estimate < self.spec.bins
            && self.edges[estimate] <= value
            && value < self.edges[estimate + 1]
        {
            return Some(estimate);
        }
        // The subtraction or quotient can round across a boundary, or
        // overflow when a small grid spans opposite ends of the f64 range.
        Some(self.edges.partition_point(|&edge| edge <= value) - 1)
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
struct Row {
    x: Option<f64>,
    y: Option<f64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    chart: Chart,
    capacity: usize,
    #[serde(deserialize_with = "object")]
    x: Bins,
    y: Option<Object<Bins>>,
    #[serde(default, deserialize_with = "objects")]
    data: Vec<Row>,
}

#[derive(Serialize)]
pub struct Snapshot<'a> {
    chart: Chart,
    capacity: usize,
    x: Bins,
    y: Option<Bins>,
    revision: u32,
    retained: usize,
    counted: usize,
    omitted: usize,
    counts: &'a [u32],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Work {
    offered: usize,
    evicted: usize,
    bin_writes: usize,
}

#[derive(Serialize)]
pub struct Patch {
    revision: u32,
    retained: usize,
    counted: usize,
    omitted: usize,
    changes: Vec<(usize, u32)>,
    work: Work,
}

pub struct CountFeed {
    chart: Chart,
    capacity: usize,
    x: Axis,
    y: Option<Axis>,
    queue: VecDeque<Option<usize>>,
    counts: Vec<u32>,
    counted: usize,
    revision: u32,
}

impl CountFeed {
    pub fn open(bytes: &[u8]) -> Result<Self, Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        let Object(req): Object<Request> =
            serde_json::from_slice(bytes).map_err(|_| "invalidInput")?;
        if !(1..=MAX_ROWS).contains(&req.capacity) || req.data.len() > MAX_ROWS {
            return Err("rowLimit");
        }
        if matches!(req.chart, Chart::Heatmap) != req.y.is_some() {
            return Err("invalidBins");
        }
        let cells = req
            .x
            .bins
            .checked_mul(req.y.as_ref().map_or(1, |y| y.0.bins))
            .filter(|n| (1..=MAX_CELLS).contains(n))
            .ok_or("invalidBins")?;
        let mut feed = Self {
            chart: req.chart,
            capacity: req.capacity,
            x: Axis::new(req.x)?,
            y: req.y.map(|y| Axis::new(y.0)).transpose()?,
            queue: VecDeque::with_capacity(req.capacity),
            counts: vec![0; cells],
            counted: 0,
            revision: 0,
        };
        for row in &req.data[req.data.len().saturating_sub(req.capacity)..] {
            let cell = feed.bin(row);
            if let Some(i) = cell {
                feed.counts[i] += 1;
                feed.counted += 1;
            }
            feed.queue.push_back(cell);
        }
        Ok(feed)
    }

    fn bin(&self, row: &Row) -> Option<usize> {
        let xi = self.x.index(row.x?, self.y.is_some())?;
        match &self.y {
            None => Some(xi),
            Some(y) => Some(y.index(row.y?, true)? * self.x.spec.bins + xi),
        }
    }

    pub fn snapshot(&self) -> Snapshot<'_> {
        Snapshot {
            chart: self.chart,
            capacity: self.capacity,
            x: self.x.spec,
            y: self.y.as_ref().map(|y| y.spec),
            revision: self.revision,
            retained: self.queue.len(),
            counted: self.counted,
            omitted: self.queue.len() - self.counted,
            counts: &self.counts,
        }
    }

    pub fn push(&mut self, bytes: &[u8]) -> Result<Patch, Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        let rows: Vec<Object<Row>> = match bytes.iter().find(|c| !c.is_ascii_whitespace()) {
            Some(b'[') => serde_json::from_slice(bytes),
            Some(b'{') => serde_json::from_slice(bytes).map(|row| vec![row]),
            _ => return Err("invalidInput"),
        }
        .map_err(|_| "invalidInput")?;
        let offered = rows.len();
        if offered > MAX_ROWS {
            return Err("rowLimit");
        }
        let revision = self.revision.checked_add(1).ok_or("revisionOverflow")?;
        let evicted = (self.queue.len() + offered).saturating_sub(self.capacity);
        let mut previous = BTreeMap::new();
        let mut bin_writes = 0;
        for cell in self.queue.drain(..evicted.min(self.queue.len())).flatten() {
            previous.entry(cell).or_insert(self.counts[cell]);
            self.counts[cell] -= 1;
            self.counted -= 1;
            bin_writes += 1;
        }
        // Earlier records in a burst larger than the window have already
        // left the observable state. All records were validated above.
        for row in &rows[offered.saturating_sub(self.capacity)..] {
            let cell = self.bin(&row.0);
            if let Some(i) = cell {
                previous.entry(i).or_insert(self.counts[i]);
                self.counts[i] += 1;
                self.counted += 1;
                bin_writes += 1;
            }
            self.queue.push_back(cell);
        }
        self.revision = revision;
        let changes = previous
            .into_iter()
            .filter_map(|(i, before)| (before != self.counts[i]).then_some((i, self.counts[i])))
            .collect();
        Ok(Patch {
            revision,
            retained: self.queue.len(),
            counted: self.counted,
            omitted: self.queue.len() - self.counted,
            changes,
            work: Work {
                offered,
                evicted,
                bin_writes,
            },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn bytes(v: &Value) -> Vec<u8> {
        serde_json::to_vec(v).unwrap()
    }

    #[test]
    fn count_recurrence_matches_an_independent_full_window_scan() {
        for heatmap in [false, true] {
            let mut config = json!({"chart":if heatmap {"heatmap"} else {"histogram"},
                "capacity":23,"x":{"start":-1,"step":0.25,"bins":8}});
            if heatmap {
                config["y"] = json!({"start":-1,"step":0.25,"bins":8});
            }
            let mut feed = CountFeed::open(&bytes(&config)).unwrap();
            let mut window = Vec::new();
            let mut updated = feed.counts.clone();
            let mut seed = 7771_u32;
            let mut random = || {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                seed >> 12
            };
            for i in 0..300 {
                let batch: Vec<Value> = (0..random() % 41)
                    .map(|_| {
                        let x = (random() % 19) as f64 / 8.0 - 1.125;
                        let y = (random() % 19) as f64 / 8.0 - 1.125;
                        match random() % 7 {
                            0 => json!({}),
                            1 => json!({"x":x,"y":null}),
                            _ => json!({"x":x,"y":y}),
                        }
                    })
                    .collect();
                let before = updated.clone();
                let patch = feed.push(&serde_json::to_vec(&batch).unwrap()).unwrap();
                window.extend(batch);
                window.drain(..window.len().saturating_sub(23));
                let mut scan = vec![0_u32; if heatmap { 64 } else { 8 }];
                let interval = |v: Option<f64>| -> Option<usize> {
                    let v = v?;
                    if v < -1.0 {
                        return None;
                    }
                    if v >= 1.0 {
                        return heatmap.then_some(7);
                    }
                    (0..8).find(|&j| v < -1.0 + (j + 1) as f64 / 4.0)
                };
                for row in &window {
                    let Some(x) = interval(row["x"].as_f64()) else {
                        continue;
                    };
                    let y = if heatmap {
                        let Some(y) = interval(row["y"].as_f64()) else {
                            continue;
                        };
                        y
                    } else {
                        0
                    };
                    scan[y * 8 + x] += 1;
                }
                assert_eq!(
                    patch.changes,
                    before
                        .iter()
                        .zip(&scan)
                        .enumerate()
                        .filter_map(|(i, (a, b))| (a != b).then_some((i, *b)))
                        .collect::<Vec<_>>()
                );
                for (i, value) in patch.changes {
                    updated[i] = value;
                }
                assert_eq!(patch.revision, i + 1);
                assert_eq!(patch.retained, window.len());
                assert_eq!(patch.counted, scan.iter().sum::<u32>() as usize);
                assert_eq!(patch.omitted, patch.retained - patch.counted);
                assert_eq!(updated, scan);
                assert_eq!(feed.snapshot().counts, scan);
                config["data"] = json!(window);
                assert_eq!(
                    CountFeed::open(&bytes(&config)).unwrap().snapshot().counts,
                    scan
                );
            }
        }
    }

    #[test]
    fn rejects_atomically_and_uses_declared_floating_point_bin_edges() {
        let mut feed = CountFeed::open(br#"{"chart":"histogram","capacity":1,"x":{"start":0.1,"step":0.2,"bins":4},"data":[{"x":0.3}]}"#).unwrap();
        // The second declared edge is 0.30000000000000004, one ulp above 0.3.
        assert_eq!(feed.counts, [1, 0, 0, 0]);
        let before = serde_json::to_vec(&feed.snapshot()).unwrap();
        for malformed in [
            r#"[{"x":"invalid"},{"x":1.0}]"#,
            "[[0,1]]",
            r#"{"x":1e999}"#,
            r#"{"x":1,"x":2}"#,
        ] {
            assert!(feed.push(malformed.as_bytes()).is_err());
            assert_eq!(serde_json::to_vec(&feed.snapshot()).unwrap(), before);
        }
        let p = feed.push(br#"{"x":0.30000000000000004}"#).unwrap();
        assert_eq!(p.changes, [(0, 0), (1, 1)]);
        assert_eq!(p.work.bin_writes, 2);
        let p = feed.push(br#"[{"x":-8},{"x":0.31}]"#).unwrap();
        assert!(p.changes.is_empty());
        assert_eq!(
            (p.work.offered, p.work.evicted, p.work.bin_writes),
            (2, 2, 2)
        );
        for bad in [
            r#"{"chart":"heatmap","capacity":2,"x":{"start":0,"step":1,"bins":3}}"#,
            r#"{"chart":"histogram","capacity":0,"x":{"start":0,"step":1,"bins":3}}"#,
            r#"{"chart":"histogram","capacity":2,"x":{"start":1e300,"step":1,"bins":3}}"#,
            r#"{"chart":"histogram","capacity":2,"x":{"start":0,"step":1e308,"bins":3}}"#,
            r#"{"chart":"heatmap","capacity":2,"x":{"start":0,"step":1,"bins":1001},"y":{"start":0,"step":1,"bins":1000}}"#,
        ] {
            assert!(CountFeed::open(bad.as_bytes()).is_err());
        }
    }

    #[test]
    fn single_row_maintenance_touches_two_counts_at_all_supported_window_sizes() {
        for capacity in [1, 128, 10_000, 50_000] {
            let config = json!({"chart":"heatmap","capacity":capacity,
                "x":{"start":0,"step":1,"bins":1000},"y":{"start":0,"step":1,"bins":1000},
                "data":vec![json!({"x":0,"y":0});capacity]});
            let mut feed = CountFeed::open(&bytes(&config)).unwrap();
            let p = feed.push(br#"{"x":999,"y":999}"#).unwrap();
            assert_eq!(p.work.bin_writes, 2);
            assert_eq!(p.changes, [(0, capacity as u32 - 1), (999_999, 1)]);
        }
    }
}
