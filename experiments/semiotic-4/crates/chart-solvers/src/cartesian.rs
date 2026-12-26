use super::*;
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Matrix {
    pub series: Vec<String>,
    pub rows: Vec<Row>,
    #[serde(default)]
    pub normalize: bool,
    /// Rows are points, so each may name a category. Set by the dispatcher.
    #[serde(skip)]
    pub points: bool,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Row {
    pub id: String,
    pub x: Option<f64>,
    pub values: Vec<f64>,
    category: Option<String>,
}
/// A category colors a point and joins it to a legend entry. Color never
/// moves a point, so the solver only checks the names it was given.
fn categories<'a>(rows: impl Iterator<Item = Option<&'a str>>) -> Result<()> {
    let mut seen = BTreeSet::new();
    let (mut named, mut total) = (0, 0);
    for category in rows {
        total += 1;
        if let Some(name) = category {
            check(
                !name.is_empty() && name.len() <= 256,
                "expected nonempty categories of at most 256 bytes",
            )?;
            named += 1;
            seen.insert(name);
        }
    }
    check(
        named == 0 || named == total,
        "expected a category on every point or on none",
    )?;
    within(seen.len() <= 32, "too many categories")
}
impl Matrix {
    pub fn validate(&self) -> Result<()> {
        check(!self.series.is_empty(), "expected at least one series")?;
        within(
            self.series.len() <= 32
                && self.rows.len() <= MAX_ROWS
                && self.rows.len() * self.series.len() <= MAX_MARKS,
            "matrix dimensions exceed budget",
        )?;
        names(self.series.iter().map(String::as_str))?;
        names(self.rows.iter().map(|r| r.id.as_str()))?;
        for row in &self.rows {
            check(
                row.values.len() == self.series.len(),
                "one value required per series",
            )?;
            check(
                row.category.is_none() || self.points,
                "a category applies only to points",
            )?;
            if let Some(x) = row.x {
                number(x)?
            }
            for v in &row.values {
                number(*v)?
            }
        }
        Ok(())
    }
}
// At zero the same layer can end on the positive stack and restart on the
// negative stack. Keep both offsets until the side of an interval is known.
struct BandValue {
    value: f64,
    positive: f64,
    negative: f64,
}
impl BandValue {
    fn edges(&self, negative: bool, y: Scale) -> [f64; 2] {
        let base = if negative {
            self.negative
        } else {
            self.positive
        };
        [y.at(base + self.value), y.at(base)]
    }
}
struct Knot {
    x: f64,
    row: usize,
    values: Vec<BandValue>,
}
fn area(s: &mut Scene, p: Plot, m: &Matrix, xs: &[f64]) -> Result<()> {
    let domain = extent(
        m.rows
            .iter()
            .flat_map(|r| r.values.iter().copied())
            .chain([0.]),
    );
    let y = s.scale("y", domain, [p.height, 0.]);
    for (j, id) in m.series.iter().enumerate() {
        let mut points: Vec<_> = m
            .rows
            .iter()
            .zip(xs)
            .map(|(r, &x)| [x, y.at(r.values[j])])
            .collect();
        points.extend(xs.iter().rev().map(|&x| [x, y.at(0.)]));
        s.path("area", &[id], points, true)?;
    }
    Ok(())
}
fn stacked_area(s: &mut Scene, p: Plot, m: &Matrix, xs: &[f64]) -> Result<()> {
    let mut knots = Vec::new();
    let (mut lo, mut hi) = (0.0_f64, 0.0_f64);
    let mut sample = |x, row, raw: &[f64]| -> Result<()> {
        within(
            knots.len() < MAX_MARKS / m.series.len(),
            "area geometry exceeds sample budget",
        )?;
        let sum = if m.normalize {
            raw.iter().map(|v| v.abs()).sum()
        } else {
            1.
        };
        let (mut positive, mut negative) = (0., 0.);
        let mut values = Vec::with_capacity(raw.len());
        for &v in raw {
            let value = if sum > 0. { v / sum } else { 0. };
            values.push(BandValue {
                value,
                positive,
                negative,
            });
            if value < 0. {
                negative += value;
            } else {
                positive += value;
            }
        }
        lo = lo.min(negative);
        hi = hi.max(positive);
        knots.push(Knot { x, row, values });
        Ok(())
    };
    sample(xs[0], 0, &m.rows[0].values)?;
    for (i, pair) in m.rows.windows(2).enumerate() {
        let a = &pair[0].values;
        let b = &pair[1].values;
        let mut crossings = Vec::new();
        for (j, (&l, &r)) in a.iter().zip(b).enumerate() {
            if (l < 0. && r > 0.) || (l > 0. && r < 0.) {
                crossings.push((l / (l - r), j));
            }
        }
        crossings.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut rest = crossings.as_slice();
        while let Some(&(t, _)) = rest.first() {
            let end = rest.partition_point(|c| c.0 == t);
            let mut values: Vec<_> = a
                .iter()
                .zip(b)
                .map(|(&l, &r)| {
                    if t <= 0.5 {
                        l + (r - l) * t
                    } else {
                        r + (l - r) * (1. - t)
                    }
                })
                .collect();
            for &(_, j) in &rest[..end] {
                values[j] = 0.;
            }
            sample(xs[i] + (xs[i + 1] - xs[i]) * t, i, &values)?;
            rest = &rest[end..];
        }
        sample(xs[i + 1], i + 1, b)?;
    }
    let y = s.scale("y", [lo, hi], [p.height, 0.]);
    for (j, id) in m.series.iter().enumerate() {
        let mut upper = Vec::new();
        let mut lower = Vec::new();
        let mut start = 0;
        let mut side = None;
        let mut emit = |upper: &mut Vec<Point>, lower: &mut Vec<Point>, start: usize| {
            upper.extend(lower.drain(..).rev());
            let mut key = vec![id.as_str()];
            if start != 0 {
                key.push(&m.rows[knots[start].row].id);
            }
            s.path("area", &key, std::mem::take(upper), true)
        };
        for (k, knots) in knots.windows(2).enumerate() {
            let left = &knots[0].values[j];
            let right = &knots[1].values[j];
            let negative = if left.value == 0. && right.value == 0. {
                side.unwrap_or(false)
            } else {
                left.value < 0. || right.value < 0.
            };
            if side.is_some_and(|old| old != negative) {
                emit(&mut upper, &mut lower, start)?;
                start = k;
            }
            if upper.is_empty() {
                let [top, bottom] = left.edges(negative, y);
                upper.push([knots[0].x, top]);
                lower.push([knots[0].x, bottom]);
            }
            let [top, bottom] = right.edges(negative, y);
            upper.push([knots[1].x, top]);
            lower.push([knots[1].x, bottom]);
            side = Some(negative);
        }
        if knots.len() == 1 {
            let v = &knots[0].values[j];
            let [top, bottom] = v.edges(v.value < 0., y);
            upper.push([knots[0].x, top]);
            lower.push([knots[0].x, bottom]);
        }
        emit(&mut upper, &mut lower, start)?;
    }
    Ok(())
}
pub fn matrix(chart: &str, p: Plot, mut m: Matrix, s: &mut Scene) -> Result<()> {
    m.points = chart == "scatterplot-matrix";
    m.validate()?;
    categories(m.rows.iter().map(|r| r.category.as_deref()))?;
    check(
        !m.normalize || chart == "stacked-area",
        "normalize applies only to a stack",
    )?;
    if chart == "difference" {
        check(m.series.len() == 2, "difference requires two series")?
    }
    if chart == "radar" {
        check(m.series.len() >= 3, "radar requires three axes")?
    }
    if m.rows.is_empty() {
        return Ok(());
    }
    if chart == "scatterplot-matrix" {
        return scatter_matrix(p, &m, s);
    }
    if chart == "radar" {
        return radar(p, &m, s);
    }
    let coords: Vec<_> = m
        .rows
        .iter()
        .enumerate()
        .map(|(i, r)| r.x.unwrap_or(i as f64))
        .collect();
    check(
        coords.windows(2).all(|v| v[0] < v[1]),
        "x must strictly increase",
    )?;
    let x = s.scale("x", extent(coords.iter().copied()), [0., p.width]);
    let xs: Vec<_> = coords.iter().map(|v| x.at(*v)).collect();
    match chart {
        "area" => area(s, p, &m, &xs),
        "stacked-area" => stacked_area(s, p, &m, &xs),
        "difference" => {
            let y = s.scale(
                "y",
                extent(m.rows.iter().flat_map(|r| r.values.iter().copied())),
                [p.height, 0.],
            );
            for (i, pair) in m.rows.windows(2).enumerate() {
                let a = &pair[0].values;
                let b = &pair[1].values;
                let left = xs[i];
                let right = xs[i + 1];
                let d = a[0] - a[1];
                let e = b[0] - b[1];
                let top = |k: usize| [left, y.at(a[k])];
                let end = |k: usize| [right, y.at(b[k])];
                if d == 0. && e == 0. {
                    continue;
                }
                if (d < 0. && e > 0.) || (d > 0. && e < 0.) {
                    let t = d / (d - e);
                    let cross = [left + t * (right - left), y.at(a[0] + t * (b[0] - a[0]))];
                    s.path(
                        "difference",
                        &[&pair[0].id, &m.series[usize::from(d < 0.)]],
                        vec![top(0), cross, top(1)],
                        true,
                    )?;
                    s.path(
                        "difference",
                        &[&pair[0].id, &m.series[usize::from(e < 0.)]],
                        vec![cross, end(0), end(1)],
                        true,
                    )?;
                } else {
                    s.path(
                        "difference",
                        &[&pair[0].id, &m.series[usize::from(d < 0. || e < 0.)]],
                        vec![top(0), end(0), end(1), top(1)],
                        true,
                    )?;
                }
            }
            Ok(())
        }
        "multi-axis-line" | "bump" => {
            for (j, id) in m.series.iter().enumerate() {
                let rank = chart == "bump";
                let domain = if rank {
                    [1., m.series.len() as f64]
                } else {
                    extent(m.rows.iter().map(|r| r.values[j]))
                };
                let y = s.scale(
                    &format!("series:{id}"),
                    domain,
                    if rank { [0., p.height] } else { [p.height, 0.] },
                );
                let pts = m
                    .rows
                    .iter()
                    .enumerate()
                    .map(|(i, r)| {
                        let v = if rank {
                            1. + r.values.iter().filter(|v| **v > r.values[j]).count() as f64
                        } else {
                            r.values[j]
                        };
                        [xs[i], y.at(v)]
                    })
                    .collect();
                s.path(if rank { "rank" } else { "series" }, &[id], pts, false)?;
            }
            Ok(())
        }
        _ => unreachable!(),
    }
}
fn radar(p: Plot, m: &Matrix, s: &mut Scene) -> Result<()> {
    check(
        m.rows.iter().all(|r| r.values.iter().all(|v| *v >= 0.)),
        "negative radar value",
    )?;
    let max = extent(m.rows.iter().flat_map(|r| r.values.iter().copied()))[1];
    let radius = p.width.min(p.height) * 0.5;
    let center = [p.width / 2., p.height / 2.];
    let axes: Vec<_> = (0..m.series.len())
        .map(|j| {
            let a = std::f64::consts::TAU * j as f64 / m.series.len() as f64;
            [a.sin(), -a.cos()]
        })
        .collect();
    for (ray, id) in axes.iter().zip(&m.series) {
        s.path(
            "axis",
            &[id],
            vec![
                center,
                [center[0] + radius * ray[0], center[1] + radius * ray[1]],
            ],
            false,
        )?;
    }
    for row in &m.rows {
        s.path(
            "series",
            &[&row.id],
            row.values
                .iter()
                .zip(&axes)
                .map(|(v, a)| {
                    let r = if max > 0. { v / max * radius } else { 0. };
                    [center[0] + r * a[0], center[1] + r * a[1]]
                })
                .collect(),
            true,
        )?;
    }
    Ok(())
}
fn scatter_matrix(p: Plot, m: &Matrix, s: &mut Scene) -> Result<()> {
    let k = m.series.len();
    within(
        m.rows.len() * k * (k - 1) + k * 8 <= MAX_MARKS,
        "scatterplot matrix exceeds mark budget",
    )?;
    let w = p.width / k as f64;
    let h = p.height / k as f64;
    let domains: Vec<_> = (0..k)
        .map(|j| extent(m.rows.iter().map(|r| r.values[j])))
        .collect();
    for (j, col) in m.series.iter().enumerate() {
        for (i, row) in m.series.iter().enumerate() {
            let [left, top] = [j as f64 * w, i as f64 * h];
            let x = Scale {
                domain: domains[j],
                range: [0., 1.],
            };
            if i == j {
                let mut bins = [0usize; 8];
                for r in &m.rows {
                    bins[((x.at(r.values[i]) * 8.) as usize).min(7)] += 1;
                }
                let max = *bins.iter().max().unwrap() as f64;
                for (b, &n) in bins.iter().enumerate().filter(|(_, n)| **n > 0) {
                    s.rect(
                        "distribution",
                        &[col, &b.to_string()],
                        [left + w * b as f64 / 8., top + h],
                        [
                            left + w * (b + 1) as f64 / 8.,
                            top + h * (1. - n as f64 / max),
                        ],
                    )?;
                }
            } else {
                let radius = 2.0_f64.min(w / 2.).min(h / 2.);
                let y = Scale {
                    domain: domains[i],
                    range: [h - radius, radius],
                };
                for r in &m.rows {
                    s.point(
                        "observation",
                        &[col, row, &r.id],
                        [
                            left + radius + x.at(r.values[j]) * (w - 2. * radius),
                            top + y.at(r.values[i]),
                        ],
                        radius,
                    )?;
                }
            }
        }
    }
    Ok(())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Points {
    rows: Vec<XY>,
    threshold: Option<Point>,
    max_radius: Option<f64>,
    #[serde(default, deserialize_with = "positive_size")]
    point_radius: Option<f64>,
    quadrants: Option<Quadrants>,
    center_lines: Option<bool>,
}
fn positive_size<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<f64>, D::Error> {
    let size = f64::deserialize(d)?;
    if size.is_finite() && size > 0. {
        Ok(Some(size))
    } else {
        Err(serde::de::Error::custom("expected a positive size"))
    }
}
/// What each region is called. A region without a name is drawn unlabeled.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Quadrants {
    top_left: Option<String>,
    top_right: Option<String>,
    bottom_left: Option<String>,
    bottom_right: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct XY {
    id: String,
    x: f64,
    y: f64,
    size: Option<f64>,
    category: Option<String>,
}
pub fn points(chart: &str, p: Plot, data: Points, s: &mut Scene) -> Result<()> {
    within(data.rows.len() <= MAX_ROWS, "too many points")?;
    names(data.rows.iter().map(|r| r.id.as_str()))?;
    let bubble = chart == "bubble";
    check(
        (bubble
            && data.point_radius.is_none()
            && data.threshold.is_none()
            && data.quadrants.is_none()
            && data.center_lines.is_none())
            || (!bubble && data.max_radius.is_none()),
        "option for different point chart",
    )?;
    if let Some(q) = &data.quadrants {
        for name in [&q.top_left, &q.top_right, &q.bottom_left, &q.bottom_right]
            .into_iter()
            .flatten()
        {
            check(
                !name.trim().is_empty() && name.len() <= 256,
                "expected nonempty quadrant labels of at most 256 bytes",
            )?;
        }
    }
    categories(data.rows.iter().map(|r| r.category.as_deref()))?;
    let threshold = if bubble {
        None
    } else {
        Some(data.threshold.unwrap_or([0., 0.]))
    };
    for v in threshold.iter().flatten() {
        number(*v)?;
    }
    let max_r = data
        .max_radius
        .unwrap_or(12.)
        .min(p.width.min(p.height) / 2.);
    check(max_r > 0., "invalid bubble radius")?;
    for r in &data.rows {
        number(r.x)?;
        number(r.y)?;
        if bubble {
            let size = r.size.ok_or("bubble needs size")?;
            number(size)?;
            check(size >= 0., "negative bubble size")?
        } else {
            check(r.size.is_none(), "unexpected quadrant size")?
        }
    }
    // Preserve the original edge-to-edge scales when the radius is automatic.
    let inset = data.point_radius;
    if let Some(r) = inset {
        check(
            r * 2. < p.width.min(p.height),
            "point radius leaves no scale",
        )?;
    }
    let margin = if bubble { max_r } else { inset.unwrap_or(0.) };
    let x = s.scale(
        "x",
        extent(data.rows.iter().map(|r| r.x).chain(threshold.map(|t| t[0]))),
        [margin, p.width - margin],
    );
    let y = s.scale(
        "y",
        extent(data.rows.iter().map(|r| r.y).chain(threshold.map(|t| t[1]))),
        [p.height - margin, margin],
    );
    if let Some([a, b]) = threshold {
        let xs = [0., x.at(a), p.width];
        let ys = [0., y.at(b), p.height];
        for (i, side) in ["left", "right"].iter().enumerate() {
            for (j, half) in ["upper", "lower"].iter().enumerate() {
                s.rect(
                    "quadrant",
                    &[side, half],
                    [xs[i], ys[j]],
                    [xs[i + 1], ys[j + 1]],
                )?;
            }
        }
    }
    let peak = data.rows.iter().filter_map(|r| r.size).fold(0., f64::max);
    for r in data.rows {
        let radius = if bubble {
            if peak == 0. {
                0.
            } else {
                (r.size.unwrap() / peak).sqrt() * max_r
            }
        } else {
            inset.unwrap_or(3.)
        };
        s.point("observation", &[&r.id], [x.at(r.x), y.at(r.y)], radius)?;
    }
    Ok(())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Candle {
    id: String,
    x: f64,
    open: Option<f64>,
    high: f64,
    low: f64,
    close: Option<f64>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct CandleFrame {
    rows: Vec<Candle>,
    #[serde(default, deserialize_with = "positive_size")]
    body_width: Option<f64>,
}
pub(super) fn candles(p: Plot, data: &serde_json::value::RawValue, s: &mut Scene) -> Result<()> {
    // The original public solver takes a bare list. A frame can also cap
    // the width, without repeating that presentation setting on every row.
    let CandleFrame {
        mut rows,
        body_width,
    } = if data.get().starts_with('[') {
        CandleFrame {
            rows: decode(data)?,
            body_width: None,
        }
    } else {
        decode(data)?
    };
    within(rows.len() <= MAX_ROWS, "too many candles")?;
    names(rows.iter().map(|r| r.id.as_str()))?;
    // Rows without an open and a close are ranges. A chart reads as one or the other.
    let ranges = rows.first().is_some_and(|r| r.open.is_none());
    check(
        !ranges || body_width.is_none(),
        "ranges have no candle body",
    )?;
    for r in &rows {
        for n in [r.x, r.high, r.low]
            .into_iter()
            .chain(r.open)
            .chain(r.close)
        {
            number(n)?
        }
        check(
            r.open.is_none() == ranges && r.close.is_none() == ranges,
            "expected an open and a close on every row or on none",
        )?;
        let [open, close] = [r.open.unwrap_or(r.low), r.close.unwrap_or(r.high)];
        check(
            r.low <= open.min(close) && r.high >= open.max(close),
            "invalid OHLC interval",
        )?;
    }
    rows.sort_by(|a, b| a.x.total_cmp(&b.x));
    check(
        rows.windows(2).all(|r| r[0].x < r[1].x),
        "duplicate candle x",
    )?;
    let margin = p.width / (2. * rows.len().max(1) as f64);
    let x = s.scale(
        "x",
        extent(rows.iter().map(|r| r.x)),
        [margin, p.width - margin],
    );
    let half = rows
        .windows(2)
        .map(|r| (x.at(r[1].x) - x.at(r[0].x)) * 0.4)
        .fold(0.8 * margin, f64::min)
        .min(body_width.unwrap_or(p.width) / 2.);
    let y = s.scale(
        "y",
        extent(rows.iter().flat_map(|r| [r.low, r.high])),
        [p.height, 0.],
    );
    for r in rows {
        let mid = x.at(r.x);
        s.path(
            if ranges { "range" } else { "wick" },
            &[&r.id],
            vec![[mid, y.at(r.low)], [mid, y.at(r.high)]],
            false,
        )?;
        if let (Some(open), Some(close)) = (r.open, r.close) {
            s.rect(
                if close >= open { "rise" } else { "fall" },
                &[&r.id],
                [mid - half, y.at(open)],
                [mid + half, y.at(close)],
            )?;
        }
    }
    Ok(())
}
