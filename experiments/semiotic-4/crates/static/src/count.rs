//! Fixed and data-derived histogram/heatmap grids. Static rows and all updates
//! use the same projection, aggregation, and bounded arrival-order window.
use crate::{Error, MAX_INPUT_BYTES};
use semiotic_chart_core::object::Object;
use serde::{Deserialize, Serialize};
use serde_json::{value::RawValue, Value};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::Arc;

#[cfg(not(target_arch = "wasm32"))]
pub use dashboard::bin_dashboard;

const MAX_ROWS: usize = 50_000;
const MAX_CELLS: usize = 1_000_000;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Chart {
    Histogram,
    Heatmap,
}

#[derive(Clone, Copy, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Aggregation {
    #[default]
    Count,
    Sum,
    Mean,
}

#[derive(Clone, Copy, PartialEq, Serialize)]
struct Bins {
    start: f64,
    step: f64,
    bins: usize,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AxisRequest {
    start: Option<f64>,
    step: Option<f64>,
    bins: Option<usize>,
    categories: Option<Vec<String>>,
}

impl AxisRequest {
    fn size(&self) -> usize {
        self.categories
            .as_ref()
            .map_or(self.bins.unwrap_or(0), Vec::len)
    }
}

#[derive(Serialize)]
struct ResolvedAxis {
    #[serde(flatten)]
    spec: Bins,
    #[serde(skip_serializing_if = "Option::is_none")]
    categories: Option<Vec<String>>,
    #[serde(rename = "firstBin", skip_serializing_if = "Option::is_none")]
    first_bin: Option<i64>,
}

struct Axis {
    spec: Bins,
    first_bin: Option<i64>,
    edges: Vec<f64>,
    labels: Option<Vec<String>>,
    lookup: BTreeMap<String, usize>,
}

impl Axis {
    fn new(spec: Bins) -> Result<Self, Error> {
        Self::with_origin(spec, None)
    }
    fn with_origin(spec: Bins, first_bin: Option<i64>) -> Result<Self, Error> {
        if !spec.start.is_finite()
            || !spec.step.is_finite()
            || spec.step <= 0.0
            || !(1..=MAX_CELLS).contains(&spec.bins)
        {
            return Err("invalidBins");
        }
        let edges: Vec<_> = (0..=spec.bins)
            .map(|i| match first_bin {
                Some(first) => (first + i as i64) as f64 * spec.step,
                None => spec.start + spec.step * i as f64,
            })
            .collect();
        if !edges[spec.bins].is_finite() || edges.windows(2).any(|e| e[0] >= e[1]) {
            return Err("invalidBins");
        }
        Ok(Self {
            spec,
            first_bin,
            edges,
            labels: None,
            lookup: BTreeMap::new(),
        })
    }
    fn resolved(&self) -> ResolvedAxis {
        ResolvedAxis {
            spec: self.spec,
            categories: self.labels.clone(),
            first_bin: self.first_bin,
        }
    }
    fn coordinate(&self, input: Option<&Value>) -> Result<Option<f64>, Error> {
        match input {
            None | Some(Value::Null) => Ok(None),
            Some(value) if self.labels.is_some() => {
                let label = value.as_str().ok_or("invalidInput")?;
                Ok(self.lookup.get(label).map(|&i| i as f64))
            }
            Some(value) => number(Some(value)),
        }
    }
    fn index(&self, value: f64, clamp_upper: bool) -> Option<usize> {
        if value < self.edges[0] {
            return None;
        }
        if value >= self.edges[self.spec.bins] {
            return (clamp_upper && self.first_bin.is_none()).then_some(self.spec.bins - 1);
        }
        let estimate = ((value - self.spec.start) / self.spec.step) as usize;
        if estimate < self.spec.bins
            && self.edges[estimate] <= value
            && value < self.edges[estimate + 1]
        {
            return Some(estimate);
        }
        Some(self.edges.partition_point(|&edge| edge <= value) - 1)
    }
    // Signed offset from an old slot to the same interval on the new grid.
    // Offsets past the grid have no overlap, including on 32-bit WASM.
    fn slot_offset(&self, next: Option<&Axis>, all_counted: bool) -> Option<isize> {
        let Some(next) = next else { return Some(0) };
        let offset = self.first_bin? - next.first_bin?;
        let span = self.spec.bins as i64;
        (offset <= 0 || all_counted).then(|| offset.clamp(-span, span) as isize)
    }
}

pub(crate) const SAFE_GRID_INDEX: i64 = (1_i64 << 53) - 1;

// A rounded quotient is a hint. Admit the index only after checking the two
// canonical binary64 edges that the chart actually reports.
pub(crate) fn grid_index(value: f64, step: f64) -> Option<i64> {
    let approximate = (value / step).floor();
    if approximate.abs() > SAFE_GRID_INDEX as f64 {
        return None;
    }
    let mut index = approximate as i64;
    if index as f64 * step > value {
        index -= 1;
    } else if (index + 1) as f64 * step <= value {
        index += 1;
    }
    ((-SAFE_GRID_INDEX..SAFE_GRID_INDEX).contains(&index)
        && index as f64 * step <= value
        && value < (index + 1) as f64 * step)
        .then_some(index)
}

fn trailing_first(latest: f64, step: f64, bins: usize) -> Result<i64, Error> {
    if !step.is_finite() || step <= 0. || !(1..=MAX_CELLS).contains(&bins) {
        return Err("invalidBins");
    }
    let last = grid_index(latest, step).ok_or("unrepresentableTrailingDomain")?;
    let first = last - (bins as i64 - 1);
    (first >= -SAFE_GRID_INDEX)
        .then_some(first)
        .ok_or("unrepresentableTrailingDomain")
}

fn trailing_axis(first: i64, step: f64, bins: usize) -> Result<Axis, Error> {
    Axis::with_origin(
        Bins {
            start: first as f64 * step,
            step,
            bins,
        },
        Some(first),
    )
}

fn axis(request: Option<Object<AxisRequest>>) -> Result<(Axis, Option<Domain>), Error> {
    let Object(request) = request.unwrap_or(Object(AxisRequest {
        start: None,
        step: None,
        bins: Some(10),
        categories: None,
    }));
    let bins = request.size();
    if let Some(labels) = request.categories {
        if request.start.is_some() || request.step.is_some() || request.bins.is_some() {
            return Err("invalidBins");
        }
        let mut axis = Axis::new(Bins {
            start: 0.,
            step: 1.,
            bins,
        })?;
        for (i, label) in labels.iter().enumerate() {
            if axis.lookup.insert(label.clone(), i).is_some() {
                return Err("duplicateCategory");
            }
        }
        axis.labels = Some(labels);
        return Ok((axis, None));
    }
    let (start, step, domain) = match (request.start, request.step) {
        (Some(start), Some(step)) => (start, step, None),
        (None, Some(step)) => {
            let first = trailing_first(0., step, bins)?;
            return Ok((trailing_axis(first, step, bins)?, Some(Domain::default())));
        }
        (None, None) => (0., 1., Some(Domain::default())),
        _ => return Err("invalidBins"),
    };
    Ok((Axis::new(Bins { start, step, bins })?, domain))
}

#[derive(Clone, Copy, PartialEq)]
struct Finite(f64);
impl Eq for Finite {}
impl PartialOrd for Finite {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Finite {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.0.partial_cmp(&other.0).unwrap()
    }
}

#[derive(Default)]
struct Domain(BTreeMap<Finite, u32>);
impl Domain {
    fn update(&mut self, v: f64, add: bool) {
        if add {
            *self.0.entry(Finite(v)).or_default() += 1;
        } else {
            let n = self.0.get_mut(&Finite(v)).unwrap();
            *n -= 1;
            if *n == 0 {
                self.0.remove(&Finite(v));
            }
        }
    }
    fn bins(&self, bins: usize) -> Result<Bins, Error> {
        let Some((&Finite(lo), _)) = self.0.first_key_value() else {
            return Ok(Bins {
                start: 0.,
                step: 1.,
                bins,
            });
        };
        let (&Finite(hi), _) = self.0.last_key_value().unwrap();
        let n = bins as f64;
        // Power-of-two widths and aligned starts keep the same grid while
        // extrema move inside it. Reserve enough precision for distinct edges.
        let raw = if hi == lo {
            1.
        } else {
            (hi / n - lo / n).max(f64::from_bits(1))
        };
        let width = raw.max(lo.abs().max(hi.abs()) * f64::EPSILON);
        let exponent = width.log2().ceil();
        // powi can underflow for subnormal powers if evaluated by reciprocation.
        let mut step = exponent.exp2();
        if step == 0. {
            step = f64::from_bits(1);
        }
        for _ in 0..3 {
            let aligned = (lo / step).floor() * step;
            // For one bin spanning zero an aligned start cannot include both sides.
            let start = if bins == 1 || !aligned.is_finite() {
                lo
            } else {
                aligned
            };
            if start.is_finite()
                && step.is_finite()
                && (start + step * n).is_finite()
                && start <= lo
                && start + step * n >= hi
            {
                return Ok(Bins { start, step, bins });
            }
            // At the positive limit, place the largest sample on the last
            // (inclusive) edge instead of extending the grid past f64::MAX.
            let start = hi - step * n;
            if start.is_finite() && start <= lo && start + step * n == hi {
                return Ok(Bins { start, step, bins });
            }
            step *= 2.;
        }
        Err("unrepresentableAutoDomain")
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Request<'a> {
    chart: Chart,
    #[serde(default = "default_capacity")]
    capacity: usize,
    x: Option<Object<AxisRequest>>,
    y: Option<Object<AxisRequest>>,
    aggregation: Option<Aggregation>,
    x_field: Option<String>,
    y_field: Option<String>,
    value_field: Option<String>,
    missing_weight: Option<f64>,
    category_field: Option<String>,
    id_field: Option<String>,
    #[serde(borrow, default)]
    data: Option<&'a RawValue>,
}
fn default_capacity() -> usize {
    MAX_ROWS
}

#[derive(Deserialize)]
struct PlainRow {
    #[serde(default, deserialize_with = "present_x")]
    x: Option<Option<f64>>,
    y: Option<Value>,
    value: Option<Value>,
}
fn present_x<'de, D: serde::Deserializer<'de>>(de: D) -> Result<Option<Option<f64>>, D::Error> {
    Option::<f64>::deserialize(de).map(Some)
}
fn number(input: Option<&Value>) -> Result<Option<f64>, Error> {
    match input {
        None | Some(Value::Null) => Ok(None),
        Some(v) => v
            .as_f64()
            .filter(|n| n.is_finite())
            .map(Some)
            .ok_or("invalidInput"),
    }
}

struct Fields {
    x: String,
    histogram_value_fallback: bool,
    y: String,
    value: String,
    missing_weight: Option<f64>,
    category: Option<String>,
}
type Category = Option<Arc<str>>;
#[derive(Clone)]
struct Sample {
    x: f64,
    y: f64,
    value: f64,
    category: Category,
}

// Keep duplicate keys invalid in author records just as in the compact wire format.
struct FieldsRow(BTreeMap<String, Value>);
impl<'de> Deserialize<'de> for FieldsRow {
    fn deserialize<D: serde::Deserializer<'de>>(de: D) -> Result<Self, D::Error> {
        struct Visitor;
        impl<'de> serde::de::Visitor<'de> for Visitor {
            type Value = FieldsRow;
            fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("an object with unique named fields")
            }
            fn visit_map<M: serde::de::MapAccess<'de>>(
                self,
                mut map: M,
            ) -> Result<Self::Value, M::Error> {
                let mut fields = BTreeMap::new();
                while let Some((key, value)) = map.next_entry()? {
                    if fields.insert(key, value).is_some() {
                        return Err(serde::de::Error::custom("duplicate field"));
                    }
                }
                Ok(FieldsRow(fields))
            }
        }
        de.deserialize_map(Visitor)
    }
}

fn read_rows<T: serde::de::DeserializeOwned>(
    bytes: &[u8],
    single: bool,
) -> Result<Vec<Object<T>>, Error> {
    match bytes.iter().find(|c| !c.is_ascii_whitespace()) {
        Some(b'[') => serde_json::from_slice(bytes),
        Some(b'{') if single => serde_json::from_slice(bytes).map(|row| vec![row]),
        _ => return Err("invalidInput"),
    }
    .map_err(|_| "invalidInput")
}

// A non-overlapping floating expansion represents the exact sum of retained
// values. Subtracting an evicted contribution also removes its rounding error.
#[derive(Default)]
struct Sum(Vec<f64>);
impl Sum {
    fn add(&mut self, mut x: f64) {
        let mut used = 0;
        for i in 0..self.0.len() {
            let mut y = self.0[i];
            if x.abs() < y.abs() {
                std::mem::swap(&mut x, &mut y);
            }
            let hi = x + y;
            let lo = y - (hi - x);
            if lo != 0. {
                self.0[used] = lo;
                used += 1;
            }
            x = hi;
        }
        self.0.truncate(used);
        if x != 0. {
            self.0.push(x);
        }
    }
    fn rounded(&self) -> f64 {
        let mut parts = self.0.iter().rev().copied();
        let mut hi = parts.next().unwrap_or(0.);
        while let Some(y) = parts.next() {
            let old = hi;
            hi += y;
            let lo = y - (hi - old);
            if lo != 0. {
                // Resolve a halfway result from the sign of the smaller terms.
                if parts
                    .next()
                    .is_some_and(|next| next.is_sign_positive() == lo.is_sign_positive())
                {
                    let twice = lo * 2.;
                    let rounded = hi + twice;
                    if rounded - hi == twice {
                        hi = rounded;
                    }
                }
                break;
            }
        }
        hi
    }
}
impl Aggregation {
    fn value(self, count: u32, sum: &Sum) -> f64 {
        match self {
            Self::Count => f64::from(count),
            Self::Sum => sum.rounded(),
            Self::Mean if count > 0 => sum.rounded() / f64::from(count),
            Self::Mean => 0.,
        }
    }
}

#[derive(Serialize)]
pub struct Snapshot<'a> {
    chart: Chart,
    capacity: usize,
    x: ResolvedAxis,
    y: Option<ResolvedAxis>,
    revision: u32,
    retained: usize,
    counted: usize,
    omitted: usize,
    counts: &'a [u32],
    #[serde(skip_serializing_if = "Option::is_none")]
    values: Option<Vec<f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    groups: Option<Vec<Group>>,
}
type Key = (usize, Category);
#[derive(Serialize)]
struct Group {
    bin: usize,
    category: Option<String>,
    count: u32,
    value: f64,
}
impl Group {
    fn new((bin, category): &Key, (count, value): (u32, f64)) -> Self {
        Self {
            bin: *bin,
            category: category.as_ref().map(ToString::to_string),
            count,
            value,
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Work {
    offered: usize,
    evicted: usize,
    bin_writes: usize,
}
#[derive(Serialize)]
struct Axes {
    x: ResolvedAxis,
    y: Option<ResolvedAxis>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Patch {
    revision: u32,
    retained: usize,
    counted: usize,
    omitted: usize,
    changes: Vec<(usize, u32)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    value_changes: Option<Vec<(usize, f64)>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    group_changes: Option<Vec<Group>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    axes: Option<Axes>,
    work: Work,
}
#[derive(Default)]
struct Touched {
    bins: BTreeMap<usize, (u32, f64)>,
    groups: BTreeMap<Key, (u32, f64)>,
    writes: usize,
}
#[derive(Clone, Eq, PartialEq, Ord, PartialOrd, Serialize)]
#[serde(untagged)]
enum SourceId {
    Text(String),
    Integer(i64),
}
impl SourceId {
    fn read(v: Option<&Value>) -> Result<Self, Error> {
        match v {
            Some(Value::String(s)) if !s.is_empty() => Ok(Self::Text(s.clone())),
            Some(Value::Number(n)) => n
                .as_f64()
                .filter(|x| x.fract() == 0. && x.abs() <= 9_007_199_254_740_991.)
                .map(|x| Self::Integer(x as i64))
                .ok_or("invalidContributor"),
            _ => Err("invalidContributor"),
        }
    }
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
enum BinOmission {
    MissingX,
    MissingY,
    UnknownX,
    UnknownY,
    MissingValue,
    OutsideBins,
}

struct Contributor {
    id: SourceId,
    // Incomplete rows have no Sample. Keep their measure and first omission
    // here. A complete row can move into or out of a trailing grid on a push.
    incomplete: Option<(BinOmission, Option<f64>)>,
}

// Identity storage is opt-in and bounded by the same eviction policy as the samples.
struct Identities {
    field: String,
    queue: VecDeque<Contributor>,
    live: BTreeSet<SourceId>,
}

pub struct CountFeed {
    identities: Option<Identities>,
    chart: Chart,
    capacity: usize,
    x: Axis,
    y: Option<Axis>,
    x_domain: Option<Domain>,
    y_domain: Option<Domain>,
    fields: Option<Fields>,
    aggregation: Aggregation,
    grouped: bool,
    queue: VecDeque<Option<Sample>>,
    counts: Vec<u32>,
    occupied: Option<BTreeSet<usize>>,
    totals: BTreeMap<usize, Sum>,
    groups: BTreeMap<Key, (u32, Sum)>,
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
        if !(1..=MAX_ROWS).contains(&req.capacity) {
            return Err("rowLimit");
        }
        let heat = matches!(req.chart, Chart::Heatmap);
        if !heat && (req.y.is_some() || req.y_field.is_some()) {
            return Err("invalidBins");
        }
        let x_bins = req.x.as_ref().map_or(10, |a| a.0.size());
        let y_bins = if heat {
            req.y.as_ref().map_or(10, |a| a.0.size())
        } else {
            1
        };
        let cells = x_bins
            .checked_mul(y_bins)
            .filter(|n| (1..=MAX_CELLS).contains(n))
            .ok_or("invalidBins")?;
        let (x, x_domain) = axis(req.x)?;
        let (y, y_domain) = if heat {
            let (a, d) = axis(req.y)?;
            (Some(a), d)
        } else {
            (None, None)
        };
        let grouped = !heat && req.category_field.is_some();
        let aggregation = req.aggregation.unwrap_or(if req.value_field.is_some() {
            Aggregation::Sum
        } else {
            Aggregation::Count
        });
        if req.id_field.as_deref() == Some("") {
            return Err("invalidContributor");
        }
        let fields = if req.id_field.is_some()
            || req.x_field.is_some()
            || req.y_field.is_some()
            || req.value_field.is_some()
            || req.category_field.is_some()
            || aggregation != Aggregation::Count
            || x.labels.is_some()
            || y.as_ref().is_some_and(|axis| axis.labels.is_some())
            || x_domain.is_some()
            || y_domain.is_some()
        {
            let numeric_y = y.as_ref().is_some_and(|axis| axis.labels.is_none());
            let y = req.y_field.unwrap_or_else(|| "y".into());
            let value =
                req.value_field
                    .unwrap_or_else(|| if numeric_y { y.clone() } else { "value".into() });
            Some(Fields {
                histogram_value_fallback: !heat && req.x_field.is_none(),
                x: req.x_field.unwrap_or_else(|| "x".into()),
                y,
                value,
                missing_weight: req.missing_weight,
                category: if grouped { req.category_field } else { None },
            })
        } else {
            None
        };
        let trailing = x.first_bin.is_some() || y.as_ref().is_some_and(|a| a.first_bin.is_some());
        let mut feed = Self {
            identities: req.id_field.map(|field| Identities {
                field,
                queue: VecDeque::new(),
                live: BTreeSet::new(),
            }),
            chart: req.chart,
            capacity: req.capacity,
            x,
            y,
            x_domain,
            y_domain,
            fields,
            aggregation,
            grouped,
            queue: VecDeque::new(),
            counts: vec![0; cells],
            occupied: trailing.then(BTreeSet::new),
            totals: BTreeMap::new(),
            groups: BTreeMap::new(),
            counted: 0,
            revision: 0,
        };
        if let Some(data) = req.data {
            feed.ingest(data.get().as_bytes(), false, false)?;
            feed.revision = 0;
        }
        Ok(feed)
    }

    fn ingest(&mut self, bytes: &[u8], single: bool, reset: bool) -> Result<Patch, Error> {
        let mut ids = Vec::new();
        let rows = self.parse(bytes, single, &mut ids)?;
        if let Some(source) = &self.identities {
            let mut batch = BTreeSet::new();
            for row in &ids {
                if !batch.insert(&row.id) || (!reset && source.live.contains(&row.id)) {
                    return Err("duplicateContributor");
                }
            }
        }
        let patch = self.update(rows, reset)?;
        if let Some(source) = &mut self.identities {
            let n = patch.work.evicted.min(source.queue.len());
            for row in source.queue.drain(..n) {
                source.live.remove(&row.id);
            }
            let skip = ids.len().saturating_sub(self.capacity);
            for row in ids.into_iter().skip(skip) {
                source.live.insert(row.id.clone());
                source.queue.push_back(row);
            }
            debug_assert_eq!(source.queue.len(), self.queue.len());
        }
        Ok(patch)
    }

    /// Read on demand, after the axes have settled. Use the exact same bin
    /// function and ordered keys as the aggregate snapshot, even for omissions.
    pub fn contributors(&self) -> Result<Vec<u8>, Error> {
        self.contribution_frame(|_, row, _, _| &row.id)
    }

    /// Include the retained position so a reader can reconstruct arrival order
    /// even when grouping separates two observations with the same coordinate.
    pub fn bin_trace(&self) -> Result<Vec<u8>, Error> {
        self.contribution_frame(|index, row, sample, omitted| {
            let (reason, value) = match row.incomplete {
                Some((reason, value)) => (Some(reason), value),
                None => (
                    omitted.then_some(BinOmission::OutsideBins),
                    sample.map(|s| s.value),
                ),
            };
            (index, &row.id, value, reason)
        })
    }

    fn contribution_frame<'a, T: Serialize>(
        &'a self,
        project: impl Fn(usize, &'a Contributor, Option<&Sample>, bool) -> T,
    ) -> Result<Vec<u8>, Error> {
        let source = self.identities.as_ref().ok_or("missingContributorField")?;
        let mut groups = BTreeMap::<Key, Vec<T>>::new();
        let mut omitted = Vec::new();
        for (index, (sample, row)) in self.queue.iter().zip(&source.queue).enumerate() {
            let key = sample
                .as_ref()
                .and_then(|s| self.bin(s).map(|bin| (bin, s.category.clone())));
            let entry = project(index, row, sample.as_ref(), key.is_none());
            match key {
                Some(key) => groups.entry(key).or_default().push(entry),
                None => omitted.push(entry),
            }
        }
        #[derive(Serialize)]
        struct Frame<T> {
            revision: u32,
            groups: Vec<Vec<T>>,
            omitted: Vec<T>,
        }
        let frame = Frame {
            revision: self.revision,
            groups: groups.into_values().collect(),
            omitted,
        };
        let mut bytes = Vec::new();
        crate::json(&mut bytes, &frame)?;
        Ok(bytes)
    }

    fn parse(
        &self,
        bytes: &[u8],
        single: bool,
        ids: &mut Vec<Contributor>,
    ) -> Result<Vec<Option<Sample>>, Error> {
        if let Some(fields) = &self.fields {
            let rows: Vec<Object<FieldsRow>> = read_rows(bytes, single)?;
            if rows.len() > MAX_ROWS {
                return Err("rowLimit");
            }
            return rows
                .into_iter()
                .map(|Object(FieldsRow(row))| {
                    let id = self
                        .identities
                        .as_ref()
                        .map(|source| SourceId::read(row.get(&source.field)))
                        .transpose()?;
                    let x_field = row.get(&fields.x).or_else(|| {
                        if fields.histogram_value_fallback {
                            row.get("value")
                        } else {
                            None
                        }
                    });
                    let x = self.x.coordinate(x_field)?;
                    let y = if let Some(axis) = &self.y {
                        axis.coordinate(row.get(&fields.y))?
                    } else {
                        Some(0.)
                    };
                    let value = if self.aggregation == Aggregation::Count {
                        Some(1.)
                    } else if let Some(raw) = row.get(&fields.value) {
                        number(Some(raw))?
                    } else {
                        fields.missing_weight
                    };
                    // Headroom prevents overflow in every intermediate addition,
                    // including a subsequent eviction. All common data units fit.
                    if value.is_some_and(|v| v.abs() > f64::MAX / (self.capacity as f64 + 1.)) {
                        return Err("aggregateRange");
                    }
                    let category = match fields.category.as_ref().and_then(|name| row.get(name)) {
                        None | Some(Value::Null) => None,
                        Some(Value::String(s)) => Some(Arc::from(s.as_str())),
                        _ => return Err("invalidInput"),
                    };
                    if let Some(id) = id {
                        let reason = if x.is_none() {
                            Some(if matches!(x_field, Some(Value::String(_))) {
                                BinOmission::UnknownX
                            } else {
                                BinOmission::MissingX
                            })
                        } else if y.is_none() {
                            Some(if matches!(row.get(&fields.y), Some(Value::String(_))) {
                                BinOmission::UnknownY
                            } else {
                                BinOmission::MissingY
                            })
                        } else {
                            value.is_none().then_some(BinOmission::MissingValue)
                        };
                        ids.push(Contributor {
                            id,
                            incomplete: reason.map(|why| (why, value)),
                        });
                    }
                    Ok(match (x, y, value) {
                        (Some(x), Some(y), Some(value)) => Some(Sample {
                            x,
                            y,
                            value,
                            category,
                        }),
                        _ => None,
                    })
                })
                .collect();
        }
        let rows: Vec<Object<PlainRow>> = read_rows(bytes, single)?;
        if rows.len() > MAX_ROWS {
            return Err("rowLimit");
        }
        rows.into_iter()
            .map(|Object(row)| {
                let x = match row.x {
                    Some(v) => v,
                    None if self.y.is_none() => number(row.value.as_ref())?,
                    None => None,
                };
                let y = if self.y.is_some() {
                    number(row.y.as_ref())?
                } else {
                    Some(0.)
                };
                Ok(x.zip(y).map(|(x, y)| Sample {
                    x,
                    y,
                    value: 1.,
                    category: None,
                }))
            })
            .collect()
    }
    fn bin(&self, row: &Sample) -> Option<usize> {
        let xi = self
            .x
            .index(row.x, self.y.is_some() || self.x_domain.is_some())?;
        match &self.y {
            None => Some(xi),
            Some(y) => Some(y.index(row.y, true)? * self.x.spec.bins + xi),
        }
    }
    fn value(&self, bin: usize) -> f64 {
        self.totals
            .get(&bin)
            .map_or(f64::from(self.counts[bin]), |s| {
                self.aggregation.value(self.counts[bin], s)
            })
    }
    fn group(&self, key: &Key) -> (u32, f64) {
        self.groups
            .get(key)
            .map_or((0, 0.), |(n, s)| (*n, self.aggregation.value(*n, s)))
    }
    fn adjust(&mut self, row: &Sample, add: bool, previous: &mut Touched) {
        let Some(bin) = self.bin(row) else { return };
        previous.writes += 1;
        previous
            .bins
            .entry(bin)
            .or_insert_with(|| (self.counts[bin], self.value(bin)));
        let delta = if add { row.value } else { -row.value };
        if add {
            self.counts[bin] += 1;
            self.counted += 1
        } else {
            self.counts[bin] -= 1;
            self.counted -= 1
        }
        if let Some(occupied) = &mut self.occupied {
            if add && self.counts[bin] == 1 {
                occupied.insert(bin);
            }
            if self.counts[bin] == 0 {
                occupied.remove(&bin);
            }
        }
        if self.aggregation != Aggregation::Count {
            if self.counts[bin] == 0 {
                self.totals.remove(&bin);
            } else {
                self.totals.entry(bin).or_default().add(delta);
            }
        }
        if self.grouped {
            let key = (bin, row.category.clone());
            previous
                .groups
                .entry(key.clone())
                .or_insert_with(|| self.group(&key));
            let (count, sum) = self.groups.entry(key.clone()).or_default();
            if add {
                *count += 1
            } else {
                *count -= 1
            }
            if *count == 0 {
                self.groups.remove(&key);
            } else if self.aggregation != Aggregation::Count {
                sum.add(delta);
            }
        }
    }
    pub fn snapshot(&self) -> Snapshot<'_> {
        Snapshot {
            chart: self.chart,
            capacity: self.capacity,
            x: self.x.resolved(),
            y: self.y.as_ref().map(Axis::resolved),
            revision: self.revision,
            retained: self.queue.len(),
            counted: self.counted,
            omitted: self.queue.len() - self.counted,
            counts: &self.counts,
            values: (self.aggregation != Aggregation::Count).then(|| {
                let mut values = vec![0.; self.counts.len()];
                for &i in self.totals.keys() {
                    values[i] = self.value(i);
                }
                values
            }),
            groups: self.grouped.then(|| {
                self.groups
                    .keys()
                    .map(|key| Group::new(key, self.group(key)))
                    .collect()
            }),
        }
    }

    fn update_domains(&mut self, records: &[Option<Sample>], add: bool) {
        if self.x_domain.is_none() && self.y_domain.is_none() {
            return;
        }
        for r in records.iter().flatten() {
            if self.x_domain.is_none() && self.x.index(r.x, self.y.is_some()).is_none() {
                continue;
            }
            if self.y_domain.is_none()
                && self
                    .y
                    .as_ref()
                    .is_some_and(|y| y.index(r.y, true).is_none())
            {
                continue;
            }
            if let Some(d) = &mut self.x_domain {
                d.update(r.x, add);
            }
            if let Some(d) = &mut self.y_domain {
                d.update(r.y, add);
            }
        }
    }
    fn new_axis(axis: &Axis, domain: &Option<Domain>) -> Result<Option<Axis>, Error> {
        let Some(domain) = domain else {
            return Ok(None);
        };
        if let Some(old) = axis.first_bin {
            let latest = domain.0.last_key_value().map_or(0., |(&Finite(hi), _)| hi);
            let first = trailing_first(latest, axis.spec.step, axis.spec.bins)?;
            return if first == old {
                Ok(None)
            } else {
                trailing_axis(first, axis.spec.step, axis.spec.bins).map(Some)
            };
        }
        let spec = domain.bins(axis.spec.bins)?;
        if spec == axis.spec {
            Ok(None)
        } else {
            Axis::new(spec).map(Some)
        }
    }

    // Transfer each occupied interval once. Check both coordinates before
    // flattening so a column leaving the grid cannot wrap to another row.
    fn shift_cells(&mut self, dx: isize, dy: isize, previous: &mut Touched) {
        let cols = self.x.spec.bins;
        let rows = self.counts.len() / cols;
        let destination = |bin: usize| -> Option<usize> {
            let x = (bin % cols).checked_add_signed(dx)?;
            let y = (bin / cols).checked_add_signed(dy)?;
            (x < cols && y < rows).then(|| y * cols + x)
        };
        let mut occupied = self
            .occupied
            .take()
            .expect("trailing axis has an occupancy index");
        let mut cells = Vec::with_capacity(occupied.len());
        for &bin in &occupied {
            let value = self.value(bin);
            let count = std::mem::take(&mut self.counts[bin]);
            previous.bins.entry(bin).or_insert((count, value));
            previous.writes += 1;
            let sum = self.totals.remove(&bin);
            if let Some(next) = destination(bin) {
                cells.push((next, count, sum));
            } else {
                self.counted -= count as usize;
            }
        }
        occupied.clear();
        for (bin, count, sum) in cells {
            previous.bins.entry(bin).or_insert((0, 0.));
            previous.writes += 1;
            self.counts[bin] = count;
            if let Some(sum) = sum {
                self.totals.insert(bin, sum);
            }
            occupied.insert(bin);
        }
        self.occupied = Some(occupied);
        if self.grouped {
            for (key, (count, sum)) in std::mem::take(&mut self.groups) {
                previous
                    .groups
                    .entry(key.clone())
                    .or_insert_with(|| (count, self.aggregation.value(count, &sum)));
                if let Some(bin) = destination(key.0) {
                    self.groups.insert((bin, key.1), (count, sum));
                }
            }
            for key in self.groups.keys() {
                previous.groups.entry(key.clone()).or_insert((0, 0.));
            }
        }
    }
    fn update(&mut self, rows: Vec<Option<Sample>>, reset: bool) -> Result<Patch, Error> {
        let revision = self.revision.checked_add(1).ok_or("revisionOverflow")?;
        let offered = rows.len();
        let evicted = if reset {
            self.queue.len() + offered.saturating_sub(self.capacity)
        } else {
            (self.queue.len() + offered).saturating_sub(self.capacity)
        };
        let dropped = evicted.min(self.queue.len());
        let mut removed: Vec<_> = self.queue.drain(..dropped).collect();
        let new = &rows[offered.saturating_sub(self.capacity)..];
        self.update_domains(&removed, false);
        self.update_domains(new, true);
        let axes = Self::new_axis(&self.x, &self.x_domain).and_then(|x| {
            let y = self
                .y
                .as_ref()
                .map(|y| Self::new_axis(y, &self.y_domain))
                .transpose()?
                .flatten();
            Ok((x, y))
        });
        let (x, y) = match axes {
            Ok(axes) => axes,
            Err(e) => {
                self.update_domains(new, false);
                self.update_domains(&removed, true);
                for r in removed.drain(..).rev() {
                    self.queue.push_front(r);
                }
                return Err(e);
            }
        };
        let rebound = x.is_some() || y.is_some();
        let mut previous = Touched::default();
        for r in removed.iter().flatten() {
            self.adjust(r, false, &mut previous);
        }
        if rebound {
            // A sparse patch still compares old and new counts at each index.
            // Readers reproject every occupied index when an axis changed.
            // A trailing maximum bounds every eligible old row from above.
            // Advancing cannot recover a low omission. Retreating can, unless
            // every survivor was counted. Check after eviction, before inserts.
            let all_counted = self.counted == self.queue.len();
            let shift = self.x.slot_offset(x.as_ref(), all_counted).zip(
                self.y
                    .as_ref()
                    .map_or(Some(0), |axis| axis.slot_offset(y.as_ref(), all_counted)),
            );
            let retained = if let Some((dx, dy)) = shift {
                self.shift_cells(dx, dy, &mut previous);
                None
            } else {
                let retained = std::mem::take(&mut self.queue);
                for r in retained.iter().flatten() {
                    self.adjust(r, false, &mut previous);
                }
                Some(retained)
            };
            if let Some(x) = x {
                self.x = x;
            }
            if let Some(y) = y {
                self.y = Some(y);
            }
            if let Some(retained) = retained {
                for r in retained.iter().flatten() {
                    self.adjust(r, true, &mut previous);
                }
                self.queue = retained;
            }
        }
        for row in rows.into_iter().skip(offered.saturating_sub(self.capacity)) {
            if let Some(ref r) = row {
                self.adjust(r, true, &mut previous);
            }
            self.queue.push_back(row);
        }
        self.revision = revision;
        let mut changes = Vec::new();
        let mut value_changes = (self.aggregation != Aggregation::Count).then(Vec::new);
        for (i, (count, value)) in previous.bins {
            if count != self.counts[i] {
                changes.push((i, self.counts[i]));
            }
            if let Some(changed) = &mut value_changes {
                let next = self.value(i);
                if value != next {
                    changed.push((i, next));
                }
            }
        }
        let group_changes = self.grouped.then(|| {
            previous
                .groups
                .into_iter()
                .filter_map(|(key, before)| {
                    let after = self.group(&key);
                    (after != before).then(|| Group::new(&key, after))
                })
                .collect()
        });
        Ok(Patch {
            revision,
            retained: self.queue.len(),
            counted: self.counted,
            omitted: self.queue.len() - self.counted,
            changes,
            value_changes,
            group_changes,
            axes: rebound.then(|| Axes {
                x: self.x.resolved(),
                y: self.y.as_ref().map(Axis::resolved),
            }),
            work: Work {
                offered,
                evicted,
                bin_writes: previous.writes,
            },
        })
    }
    pub fn push(&mut self, bytes: &[u8]) -> Result<Patch, Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        // An operation tuple cannot collide with an author row or array of rows.
        let mut head = bytes.iter().copied().filter(|b| !b.is_ascii_whitespace());
        if head.next() == Some(b'[') && head.next() == Some(b'"') {
            #[derive(Deserialize)]
            enum Operation {
                #[serde(rename = "reset")]
                Reset,
            }
            let (_op, rows): (Operation, &RawValue) =
                serde_json::from_slice(bytes).map_err(|_| "invalidInput")?;
            return self.ingest(rows.get().as_bytes(), false, true);
        }
        self.ingest(bytes, true, false)
    }
}

// Export the owner's private bin dimensions and membership on native hosts.
// No separate binning implementation or dashboard code enters the WASM build.
#[cfg(not(target_arch = "wasm32"))]
mod dashboard {
    //! Replay all bin views from a single source edition, using the same
    //! admission, membership, weights and totals as the browser count owner.
    use super::*;
    use semiotic_chart_core::semantic::js_number;
    use serde_json::json;

    #[derive(Deserialize)]
    #[serde(deny_unknown_fields, rename_all = "camelCase")]
    struct Dashboard {
        scope: String,
        revision: u64,
        id_field: String,
        data: Vec<Value>,
        views: BTreeMap<String, Value>,
    }

    pub fn bin_dashboard(input: &[u8]) -> Result<Vec<u8>, Error> {
        if input.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        let Object(request): Object<Dashboard> =
            serde_json::from_slice(input).map_err(|_| "invalidDashboard")?;
        let Dashboard {
            scope,
            revision,
            id_field,
            data,
            views,
        } = request;
        if scope.trim().is_empty()
            || id_field.trim().is_empty()
            || revision > 9_007_199_254_740_991
            || !(1..=32).contains(&views.len())
            || data.len() > MAX_ROWS
        {
            return Err("invalidDashboard");
        }
        let mut traces = BTreeMap::new();
        for (name, mut config) in views {
            let view = config.as_object_mut().ok_or("invalidDashboard")?;
            let unit = view.remove("unit").ok_or("missingUnit")?;
            if name.trim().is_empty()
                || unit.as_str().is_none_or(|s| s.trim().is_empty())
                || ["data", "idField", "capacity"]
                    .iter()
                    .any(|key| view.contains_key(*key))
            {
                return Err("invalidDashboard");
            }
            view.insert("idField".into(), json!(id_field));
            view.insert("data".into(), json!(data));
            let feed =
                CountFeed::open(&serde_json::to_vec(&config).map_err(|_| "invalidDashboard")?)?;
            traces.insert(name, feed.export(unit)?);
        }
        serde_json::to_vec(&json!({"scope":scope,"revision":revision,"views":traces}))
            .map_err(|_| "writeFailed")
    }

    impl Axis {
        fn dimension(
            &self,
            field: &str,
            index: usize,
            heat: bool,
            automatic: bool,
        ) -> (Value, String) {
            if let Some(labels) = &self.labels {
                return (
                    json!({"field":field,"index":index,"category":labels[index]}),
                    labels[index].clone(),
                );
            }
            let last = index + 1 == self.spec.bins && self.first_bin.is_none();
            let lower = self.edges[index];
            let upper = (!(heat && last)).then(|| self.edges[index + 1]);
            let inclusive = upper.is_some() && last && automatic;
            let label = match upper {
                Some(end) => format!(
                    "[{}, {}{}",
                    js_number(lower),
                    js_number(end),
                    if inclusive { "]" } else { ")" }
                ),
                None => format!("≥ {}", js_number(lower)),
            };
            (
                json!({"field":field,"index":index,"lower":lower,"upper":upper,"upperInclusive":inclusive}),
                label,
            )
        }
    }

    impl CountFeed {
        fn export(&self, unit: Value) -> Result<Value, Error> {
            let fields = self.fields.as_ref().ok_or("missingContributorField")?;
            let heat = self.y.is_some();
            let auto_x = self.x_domain.is_some();
            let moving = auto_x || self.y_domain.is_some();
            let snapshot = self.snapshot();
            let mut occupied = snapshot.groups.unwrap_or_else(|| {
                self.counts
                    .iter()
                    .enumerate()
                    .filter(|(_, n)| **n > 0)
                    .map(|(bin, &count)| Group {
                        bin,
                        category: None,
                        count,
                        value: self.value(bin),
                    })
                    .collect()
            });
            let raw: Value =
                serde_json::from_slice(&self.bin_trace()?).map_err(|_| "invalidBinTrace")?;
            let entries = |v: &Value| v.as_u64().map(|x| x as usize).ok_or("invalidBinTrace");
            let mut inputs = vec![Value::Null; snapshot.retained];
            for row in raw["omitted"].as_array().ok_or("invalidBinTrace")? {
                inputs[entries(&row[0])?] =
                    json!({"sourceId":row[1],"value":row[2],"omission":row[3]});
            }
            let members = raw["groups"].as_array().ok_or("invalidBinTrace")?;
            if members.len() != occupied.len() {
                return Err("invalidBinTrace");
            }
            let mut groups = Vec::new();
            for (group, records) in occupied.drain(..).zip(members) {
                let Group {
                    bin,
                    category,
                    count,
                    value,
                } = group;
                let (x, x_label) =
                    self.x
                        .dimension(&fields.x, bin % self.x.spec.bins, heat, auto_x);
                let mut dimensions = vec![x];
                let y_label = self.y.as_ref().map(|axis| {
                    let (y, label) = axis.dimension(&fields.y, bin / self.x.spec.bins, true, false);
                    dimensions.push(y);
                    label
                });
                let mark = if moving {
                    format!("range:{}", json!([x_label, y_label, category]))
                } else if self.grouped {
                    format!("group:{}", json!([bin, category]))
                } else {
                    format!("bin:{bin}")
                };
                let mut ids = Vec::new();
                for row in records.as_array().ok_or("invalidBinTrace")? {
                    inputs[entries(&row[0])?] =
                        json!({"sourceId":row[1],"value":row[2],"markId":mark});
                    ids.push(&row[1]);
                }
                if ids.len() != count as usize {
                    return Err("invalidBinTrace");
                }
                let mut record = json!({"markId":mark,"sourceIds":ids,"dimensions":dimensions,"count":count,"value":value});
                if self.grouped {
                    record["group"] = json!({"field":fields.category,"category":category});
                }
                if self.aggregation == Aggregation::Mean {
                    record["meanDivisor"] = json!(count);
                }
                groups.push(record);
            }
            Ok(
                json!({"revision":self.revision,"component":if heat {"Heatmap"} else {"Histogram"},"unit":unit,
           "aggregate":self.aggregation, "inputs":inputs,"groups":groups,
           "observations":{"retained":snapshot.retained,"counted":snapshot.counted,"omitted":snapshot.omitted}}),
            )
        }
    }
}

#[cfg(test)]
mod tests {
    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn bin_dashboard_requires_a_single_identified_ledger() {
        let request = json!({
            "scope":"sales","revision":1,"idField":"id",
            "data":[{"id":1,"x":0.25},{"id":"1","x":0.5}],
            "views":{"days":{"unit":"orders","chart":"histogram","x":{"start":0,"step":0.5,"bins":2}}}
        });
        let export: Value =
            serde_json::from_slice(&bin_dashboard(&bytes(&request)).unwrap()).unwrap();
        assert_eq!(
            export["views"]["days"]["groups"][0]["sourceIds"],
            json!([1])
        );
        assert_eq!(
            export["views"]["days"]["groups"][1]["sourceIds"],
            json!(["1"])
        );
        for (path, value) in [
            ("/scope", json!(" ")),
            ("/revision", json!(9007199254740992_u64)),
            ("/views/days/unit", json!("")),
            ("/data/0/id", json!("1")),
            ("/views", json!({})),
        ] {
            let mut invalid = request.clone();
            *invalid.pointer_mut(path).unwrap() = value;
            assert!(bin_dashboard(&bytes(&invalid)).is_err(), "{path}");
        }
        for key in ["data", "idField", "capacity"] {
            let mut invalid = request.clone();
            invalid["views"]["days"][key] = json!(null);
            assert!(bin_dashboard(&bytes(&invalid)).is_err(), "{key}");
        }
    }

    use super::*;
    use serde_json::{json, Value};

    fn bytes(v: &Value) -> Vec<u8> {
        serde_json::to_vec(v).unwrap()
    }

    #[test]
    fn bin_trace_uses_retained_positions_and_rechecks_moving_edges() {
        let mut feed = CountFeed::open(&bytes(&json!({
            "chart":"heatmap", "capacity":5, "idField":"id",
            "x":{"step":10,"bins":2}, "y":{"categories":["A"]},
            "valueField":"amount", "aggregation":"mean",
            "data":[{"id":"late","x":35,"y":"A","amount":-5},
                    {"id":1,"x":5,"y":"A","amount":0},
                    {"id":"1","x":5,"y":"B","amount":4},
                    {"id":"future","x":5,"y":"A","amount":null},
                    {"id":"lost","x":null,"y":"A","amount":2}]
        })))
        .unwrap();
        let read =
            |f: &CountFeed| serde_json::from_slice::<Value>(&f.bin_trace().unwrap()).unwrap();
        let before = read(&feed);
        assert_eq!(
            before,
            json!({
                "revision":0, "groups":[[[0,"late",-5.0,null]]],
                "omitted":[[1,1,0.0,"outsideBins"],[2,"1",4.0,"unknownY"],
                           [3,"future",null,"missingValue"],[4,"lost",2.0,"missingX"]]
            })
        );
        assert!(feed
            .push(&bytes(&json!(["reset",[{"id":1},{"id":1}]])))
            .is_err());
        assert_eq!(read(&feed), before);
        feed.push(&bytes(&json!({"id":2,"x":5,"y":"A","amount":-6})))
            .unwrap();
        let after = read(&feed);
        assert_eq!(
            after["groups"],
            json!([[[0, 1, 0.0, null], [4, 2, -6.0, null]]])
        );
        assert_eq!(after["omitted"].as_array().unwrap().len(), 3);
        assert_eq!(after["revision"], 1);
        feed.push(&bytes(&json!(["reset",[{"id":2,"x":5,"amount":2}]])))
            .unwrap();
        assert_eq!(
            read(&feed),
            json!({"revision":2,"groups":[],"omitted":[[0,2,2.0,"missingY"]]})
        );
        let anonymous = CountFeed::open(br#"{"chart":"histogram"}"#).unwrap();
        assert_eq!(anonymous.bin_trace(), Err("missingContributorField"));
    }

    #[test]
    fn contributions_follow_the_same_group_keys_edges_weights_and_evictions() {
        let mut feed = CountFeed::open(&bytes(&json!({
            "chart":"histogram","capacity":4,"idField":"id","categoryField":"group",
            "x":{"start":0.0,"step":0.1,"bins":10},"valueField":"weight",
            "data":[{"id":7,"x":0.6,"group":"β","weight":2},
                    {"id":"7","x":0.6,"group":null,"weight":1},
                    {"id":"omitted","x":0.6,"weight":null}]
        })))
        .unwrap();
        let read =
            |f: &CountFeed| serde_json::from_slice::<Value>(&f.contributors().unwrap()).unwrap();
        let before = read(&feed);
        assert_eq!(
            before,
            json!({"revision":0,"groups":[["7"],[7]],"omitted":["omitted"]})
        );
        for bad in [
            json!({"id":7}),
            json!({"id":0.25}),
            json!({"id":9007199254740992_u64}),
            json!([{"id":2},{"id":2}]),
            json!({"x":0.1}),
            json!({"id":""}),
        ] {
            assert!(feed.push(&bytes(&bad)).is_err());
            assert_eq!(read(&feed), before);
        }
        feed.push(&bytes(
            &json!([{"id":"x","x":0.6,"weight":1},{"id":"y","x":1.2,"weight":1}]),
        ))
        .unwrap();
        assert_eq!(
            read(&feed),
            json!({"revision":1,"groups":[["7","x"]],"omitted":["omitted","y"]})
        );
        feed.push(&bytes(&json!(["reset",[{"id":"x","x":0.5,"weight":0}]])))
            .unwrap();
        assert_eq!(
            read(&feed),
            json!({"revision":2,"groups":[["x"]],"omitted":[]})
        );
        assert!(!serde_json::to_string(&feed.snapshot())
            .unwrap()
            .contains("members"));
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
            r#"{"chart":"heatmap","capacity":2,"x":{"start":0,"step":1,"bins":3},"y":{"start":0,"bins":3}}"#,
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

    #[test]
    fn weighted_and_grouped_windows_match_a_fresh_scan_including_signed_cancellation() {
        for chart in ["histogram", "heatmap"] {
            for aggregation in ["count", "sum", "mean"] {
                let mut spec = json!({"chart":chart,"capacity":4,"x":{"start":0,"step":10,"bins":2},
                    "xField":"when","valueField":"watts","categoryField":"sensor","aggregation":aggregation});
                if chart == "heatmap" {
                    spec["y"] = json!({"start":0,"step":1,"bins":2});
                    spec["yField"] = json!("level");
                }
                let mut feed = CountFeed::open(&bytes(&spec)).unwrap();
                let mut window = vec![];
                let mut totals = vec![0.; feed.counts.len()];
                let mut groups = BTreeMap::new();
                for (pos, v) in [1e16, 1., -1e16, -3., 2., 0., 4.25, 1., 8., -4.]
                    .into_iter()
                    .enumerate()
                {
                    let mut row = json!({"when":if pos<6 {2} else {19},"watts":v,"level":0,"extra":{"id":pos}});
                    if pos % 2 == 0 {
                        row["sensor"] = json!("rack A");
                    }
                    if pos == 8 {
                        row["watts"] = Value::Null;
                    }
                    let p = feed.push(&bytes(&row)).unwrap();
                    window.push(row);
                    if window.len() > 4 {
                        window.remove(0);
                    }
                    let mut numbers = vec![Vec::new(); feed.counts.len()];
                    let mut categories = BTreeMap::<(usize, Option<String>), Vec<f64>>::new();
                    for row in &window {
                        let Some(v) = (if aggregation == "count" {
                            Some(1.)
                        } else {
                            row["watts"].as_f64()
                        }) else {
                            continue;
                        };
                        let b = usize::from(row["when"] == 19);
                        numbers[b].push(v);
                        categories
                            .entry((b, row["sensor"].as_str().map(str::to_owned)))
                            .or_default()
                            .push(v);
                    }
                    // All inputs are quarter-integers; the integer oracle is exact even at 1e16.
                    let value = |ns: &[f64]| -> f64 {
                        let sum = ns.iter().map(|n| (4. * n) as i128).sum::<i128>() as f64 / 4.;
                        match aggregation {
                            "count" => ns.len() as f64,
                            "mean" if !ns.is_empty() => sum / ns.len() as f64,
                            _ => sum,
                        }
                    };
                    let expected: Vec<_> = numbers.iter().map(|ns| value(ns)).collect();
                    if aggregation == "count" {
                        for &(i, n) in &p.changes {
                            totals[i] = f64::from(n);
                        }
                    } else {
                        for &(i, n) in p.value_changes.as_ref().unwrap() {
                            totals[i] = n;
                        }
                    }
                    assert_eq!(totals, expected);
                    let scene = serde_json::to_value(feed.snapshot()).unwrap();
                    if chart == "histogram" {
                        for g in p.group_changes.unwrap() {
                            let key = (g.bin, g.category);
                            if g.count == 0 {
                                groups.remove(&key);
                            } else {
                                groups.insert(key, (g.count, g.value));
                            }
                        }
                        assert_eq!(
                            groups,
                            categories
                                .iter()
                                .map(|(k, ns)| (k.clone(), (ns.len() as u32, value(ns))))
                                .collect()
                        );
                    } else {
                        assert!(scene.get("groups").is_none());
                    }
                    spec["data"] = json!(window);
                    let mut batch =
                        serde_json::to_value(CountFeed::open(&bytes(&spec)).unwrap().snapshot())
                            .unwrap();
                    batch["revision"] = scene["revision"].clone();
                    assert_eq!(scene, batch);
                }
            }
        }
    }

    #[test]
    fn automatic_grids_rebin_only_on_extent_changes_and_reset_is_atomic() {
        for chart in ["histogram", "heatmap"] {
            let mut spec = json!({"chart":chart,"xField":"time","capacity":4,"aggregation":"mean","valueField":"val","categoryField":"zone"});
            if chart == "heatmap" {
                spec["yField"] = json!("val");
                spec["y"] = json!({"bins":3});
            }
            let mut feed = CountFeed::open(&bytes(&spec)).unwrap();
            let mut window = vec![];
            let mut patched = feed.counts.clone();
            for t in [-32., 64., 0., 1060., 63., 65., 63., 64., 65.] {
                let row = json!({"time":t,"val":1.5,"zone":"A"});
                let before = serde_json::to_value(feed.snapshot()).unwrap();
                let p = feed.push(&bytes(&row)).unwrap();
                window.push(row);
                if window.len() > 4 {
                    window.remove(0);
                }
                let after = serde_json::to_value(feed.snapshot()).unwrap();
                assert_eq!(
                    p.axes.is_some(),
                    before["x"] != after["x"] || before["y"] != after["y"]
                );
                if p.axes.is_none() {
                    assert!(p.work.bin_writes <= 2);
                }
                for (i, n) in p.changes {
                    patched[i] = n;
                }
                assert_eq!(patched, feed.counts);
                assert_eq!(p.counted, window.len());
                spec["data"] = json!(window);
                let mut batch =
                    serde_json::to_value(CountFeed::open(&bytes(&spec)).unwrap().snapshot())
                        .unwrap();
                batch["revision"] = after["revision"].clone();
                assert_eq!(batch, after);
            }
            let before = serde_json::to_value(feed.snapshot()).unwrap();
            for bad in [
                json!(["reset",[{"time":2,"val":1},{"time":"bad","val":1}]]),
                json!(["reset", {}]),
            ] {
                assert!(feed.push(&bytes(&bad)).is_err());
                assert_eq!(serde_json::to_value(feed.snapshot()).unwrap(), before);
            }
            let cleared = feed.push(br#"["reset",[]]"#).unwrap();
            assert_eq!(cleared.work.evicted, 4);
            assert_eq!(cleared.retained, 0);
            assert!(feed.counts.iter().all(|n| *n == 0));
            let reset = feed.push(&bytes(&json!(["reset", window]))).unwrap();
            assert_eq!(reset.counted, 4);
            let again = serde_json::to_value(feed.snapshot()).unwrap();
            assert_eq!(again["values"], before["values"]);
            assert_eq!(again["x"], before["x"]);
            assert_eq!(again["groups"], before["groups"]);
        }
    }

    #[test]
    fn omitted_coordinates_have_no_effect_on_the_other_auto_axis() {
        let spec = json!({"chart":"heatmap","x":{"start":0,"step":1,"bins":3},"data":[{"x":-1,"y":10000},{"x":2,"y":0.25}]});
        let feed = CountFeed::open(&bytes(&spec)).unwrap();
        assert_eq!(feed.counted, 1);
        let reference = CountFeed::open(
            br#"{"chart":"heatmap","x":{"start":0,"step":1,"bins":3},"data":[{"x":2,"y":0.25}]}"#,
        )
        .unwrap();
        assert_eq!(
            serde_json::to_value(feed.snapshot()).unwrap()["y"],
            serde_json::to_value(reference.snapshot()).unwrap()["y"]
        );
        let default = CountFeed::open(
            br#"{"chart":"heatmap","aggregation":"sum","data":[{"x":-100,"y":22.5}]}"#,
        )
        .unwrap();
        assert_eq!(default.capacity, 50000);
        assert_eq!(
            default.snapshot().values.unwrap().into_iter().sum::<f64>(),
            22.5
        );
    }

    #[test]
    fn author_buckets_have_stable_ids_and_sum_at_the_same_coordinates() {
        for chart in ["histogram", "heatmap"] {
            let mut spec = json!({"chart":chart,"capacity":3,"x":{"categories":["ten","one"]},"xField":"bucket","valueField":"count"});
            if chart == "heatmap" {
                spec["y"] = json!({"categories":["sun","moon"]});
                spec["yField"] = json!("shift");
            }
            let rows = json!([{"bucket":"one","shift":"moon","count":3},{"bucket":"ten","shift":"sun","count":2},{"bucket":"one","shift":"moon","count":5}]);
            let mut feed = CountFeed::open(&bytes(&spec)).unwrap();
            let patch = feed.push(&bytes(&rows)).unwrap();
            let last = if chart == "histogram" { 1 } else { 3 };
            assert_eq!(patch.value_changes.unwrap(), [(0, 2.), (last, 8.)]);
            let scene = serde_json::to_value(feed.snapshot()).unwrap();
            assert_eq!(scene["x"]["categories"], json!(["ten", "one"]));
            if chart == "heatmap" {
                assert_eq!(scene["y"]["categories"], json!(["sun", "moon"]));
            }
            spec["data"] = rows;
            let mut batch =
                serde_json::to_value(CountFeed::open(&bytes(&spec)).unwrap().snapshot()).unwrap();
            batch["revision"] = scene["revision"].clone();
            assert_eq!(batch, scene);
            let p = feed
                .push(br#"{"bucket":"other","shift":"sun","count":20}"#)
                .unwrap();
            assert_eq!(p.omitted, 1);
            assert_eq!(p.value_changes.unwrap(), [(last, 5.)]);
        }
        for x in [
            json!({"categories":[]}),
            json!({"categories":["a","a"]}),
            json!({"categories":["a"],"bins":1}),
        ] {
            assert!(CountFeed::open(&bytes(&json!({"chart":"histogram","x":x}))).is_err());
        }
    }

    #[test]
    fn default_histogram_uses_value_only_when_x_is_absent() {
        let samples = json!([{"value":10},{"x":null,"value":22},{"x":12,"value":52},{"other":2}]);
        for x in [None, Some(json!({"start":0,"step":1,"bins":20}))] {
            let mut config = json!({"chart":"histogram"});
            if let Some(x) = x {
                config["x"] = x;
            }
            let mut feed = CountFeed::open(&bytes(&config)).unwrap();
            assert_eq!(feed.push(&bytes(&samples)).unwrap().counted, 2);
            config["data"] = samples.clone();
            assert_eq!(
                CountFeed::open(&bytes(&config)).unwrap().counts,
                feed.counts
            );
            config["xField"] = json!("latency");
            assert_eq!(CountFeed::open(&bytes(&config)).unwrap().counted, 0);
        }
    }

    #[test]
    fn matrix_values_and_unit_weight_observations_share_one_window() {
        let axis = json!({"categories":["day"]});
        let mut spec = json!({"chart":"heatmap","capacity":3,"x":axis,"y":axis,
            "valueField":"value","aggregation":"sum","missingWeight":1,
            "data":[{"x":"day","y":"day"},{"x":"day","y":"day","value":6}]});
        let mut feed = CountFeed::open(&bytes(&spec)).unwrap();
        assert_eq!(feed.snapshot().values.unwrap(), [7.]);
        let null = feed.push(br#"{"x":"day","y":"day","value":null}"#).unwrap();
        assert_eq!((null.counted, null.omitted), (2, 1));
        let changed = feed.push(br#"{"x":"day","y":"day","value":3}"#).unwrap();
        assert!(changed.changes.is_empty());
        assert_eq!(changed.value_changes.unwrap(), [(0, 9.)]);
        spec["aggregation"] = json!("count");
        let mut count = CountFeed::open(&bytes(&spec)).unwrap();
        assert_eq!(
            count
                .push(br#"{"x":"day","y":"day","value":null}"#)
                .unwrap()
                .counted,
            3
        );
    }

    #[test]
    fn trailing_grids_follow_retained_maxima_and_omit_earlier_intervals() {
        for chart in ["histogram", "heatmap"] {
            let heat = chart == "heatmap";
            let mut config = json!({"chart":chart,"capacity":4,"x":{"step":2,"bins":3},
                "xField":"t","valueField":"v","categoryField":"group","aggregation":"mean"});
            if heat {
                config["y"] = json!({"step":1,"bins":2});
            }
            let mut feed = CountFeed::open(&bytes(&config)).unwrap();
            let mut history = Vec::new();
            let mut counts = vec![0_u32; if heat { 6 } else { 3 }];
            let mut values = vec![0.; counts.len()];
            let mut categories = BTreeMap::new();
            for (t, y, v) in [
                (-4., -1., 2.),
                (-2., -1., 4.),
                (-1., 0., -1.),
                (0., 0., 8.),
                (1., 1., 2.),
                (10., 3., 3.),
                (-4., -2., 4.),
                (-1., 0., 6.),
                (-2., 0., 8.),
                (-1.5, -1., 4.),
            ] {
                let row = json!({"t":t,"y":y,"v":v,"group":if v>2. {"B"} else {"A"}});
                let patch = feed.push(&bytes(&row)).unwrap();
                history.push(row);
                if history.len() > 4 {
                    history.remove(0);
                }
                let last = history
                    .iter()
                    .map(|r| (r["t"].as_f64().unwrap() / 2.).floor() as i64)
                    .max()
                    .unwrap();
                let top = history
                    .iter()
                    .map(|r| r["y"].as_f64().unwrap().floor() as i64)
                    .max()
                    .unwrap();
                let mut scan = vec![Vec::new(); counts.len()];
                for r in &history {
                    let col = (r["t"].as_f64().unwrap() / 2.).floor() as i64 - (last - 2);
                    let row = if heat {
                        r["y"].as_f64().unwrap().floor() as i64 - (top - 1)
                    } else {
                        0
                    };
                    if col >= 0 && row >= 0 {
                        scan[(row * 3 + col) as usize].push(r["v"].as_f64().unwrap());
                    }
                }
                assert_eq!(feed.x.first_bin, Some(last - 2));
                for (i, n) in patch.changes {
                    counts[i] = n;
                }
                for (i, n) in patch.value_changes.unwrap() {
                    values[i] = n;
                }
                if let Some(gs) = patch.group_changes {
                    for g in gs {
                        let key = (g.bin, g.category);
                        if g.count == 0 {
                            categories.remove(&key);
                        } else {
                            categories.insert(key, (g.count, g.value));
                        }
                    }
                }
                for (i, nums) in scan.iter().enumerate() {
                    assert_eq!(counts[i] as usize, nums.len());
                    assert_eq!(
                        values[i],
                        if nums.is_empty() {
                            0.
                        } else {
                            nums.iter().sum::<f64>() / nums.len() as f64
                        }
                    );
                }
                config["data"] = json!(history);
                let fresh = CountFeed::open(&bytes(&config)).unwrap();
                let expected = fresh.snapshot();
                assert_eq!(expected.counts, counts);
                assert_eq!(expected.values.unwrap(), values);
                if let Some(gs) = expected.groups {
                    assert_eq!(
                        categories,
                        gs.into_iter()
                            .map(|g| ((g.bin, g.category), (g.count, g.value)))
                            .collect()
                    );
                }
                assert_eq!(feed.counted, counts.iter().sum::<u32>() as usize);
            }
            let before = serde_json::to_value(feed.snapshot()).unwrap();
            assert!(feed
                .push(br#"[{"t":12,"y":1,"v":4},{"t":1e280,"y":1,"v":2}]"#)
                .is_err());
            assert_eq!(serde_json::to_value(feed.snapshot()).unwrap(), before);
            feed.push(&bytes(&json!(["reset", history]))).unwrap();
            assert_eq!(feed.counts, counts);
            feed.push(br#"["reset",[]]"#).unwrap();
            assert_eq!(feed.x.first_bin, Some(-2));
            assert_eq!(feed.counted, 0);
        }
    }

    #[test]
    fn retreat_transfers_surviving_cells_but_rescans_for_hidden_rows() {
        // The oldest maximum leaves. Ten thousand observations share one
        // interval. Only eviction, release, placement and insertion write bins.
        let mut data = vec![json!({"x":2, "g":"high", "v":8})];
        data.extend(vec![json!({"x":1, "g":"kept", "v":3}); 10000]);
        let config = json!({"chart":"histogram", "x":{"step":1,"bins":3},
            "capacity":10001, "categoryField":"g", "valueField":"v",
            "aggregation":"sum", "data":data});
        let mut feed = CountFeed::open(&bytes(&config)).unwrap();
        let shift = feed.push(br#"{"x":1,"g":"kept","v":-5}"#).unwrap();
        assert_eq!(shift.work.bin_writes, 4);
        assert_eq!(feed.counts, [0, 0, 10001]);
        assert_eq!(feed.group(&(2, Some("kept".into()))), (10001, 29995.));
        assert_eq!(feed.groups.len(), 1);
        assert_eq!(feed.value(2), 29995.);

        // Same movement with a formerly hidden point. Losing it would
        // preserve the old total while giving the wrong answer for [-1, 0).
        let mut hidden = CountFeed::open(
            br#"{"chart":"histogram","x":{"step":1,"bins":3},
            "capacity":3,"data":[{"x":2},{"x":-1},{"x":1}]}"#,
        )
        .unwrap();
        assert_eq!(hidden.counted, 2);
        let report = hidden.push(br#"{"x":1}"#).unwrap();
        assert_eq!(hidden.counts, [1, 0, 2]);
        assert_eq!((report.counted, report.omitted), (3, 0));
    }

    #[test]
    fn heatmap_can_retreat_one_axis_and_advance_the_other() {
        let mut feed = CountFeed::open(
            br#"{"chart":"heatmap","x":{"step":1,"bins":3},
            "y":{"step":1,"bins":2},"capacity":4,"valueField":"v","aggregation":"mean",
            "data":[{"x":2,"y":0,"v":3},{"x":0,"y":0,"v":5},
                    {"x":1,"y":1,"v":-2},{"x":1,"y":1,"v":6}]}"#,
        )
        .unwrap();
        let shift = feed.push(br#"{"x":0,"y":2,"v":7}"#).unwrap();
        assert_eq!(shift.work.bin_writes, 5);
        assert_eq!((shift.counted, shift.omitted), (3, 1));
        assert_eq!(feed.counts, [0, 0, 2, 0, 1, 0]);
        assert_eq!(feed.value(2), 2.);
        assert_eq!(feed.value(4), 7.);
    }

    #[test]
    fn trailing_bins_share_decimal_edges_and_shift_counts_without_scanning_every_row() {
        let mut decimal=CountFeed::open(br#"{"chart":"histogram","x":{"step":0.1,"bins":3},"data":[{"x":0.1},{"x":0.2},{"x":0.3}]}"#).unwrap();
        assert_eq!(decimal.x.first_bin, Some(0));
        assert_eq!(decimal.counts, [0, 1, 2]);
        let edge = decimal.x.edges[3];
        decimal.push(&bytes(&json!({"x":edge}))).unwrap();
        assert_eq!(decimal.x.first_bin, Some(1));
        assert_eq!(decimal.x.edges[2], edge);
        assert_eq!(decimal.counts, [1, 2, 1]);
        let spec = json!({"chart":"histogram","capacity":10001,"x":{"step":1000,"bins":20},
            "data":vec![json!({"x":100});10000]});
        let mut dense = CountFeed::open(&bytes(&spec)).unwrap();
        let shift = dense.push(br#"{"x":1000}"#).unwrap();
        assert_eq!(shift.work.bin_writes, 3);
        assert_eq!(shift.changes, [(18, 10000), (19, 1)]);
    }
}
