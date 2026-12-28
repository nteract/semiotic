use super::*;
use crate::cartesian::Matrix;
#[derive(Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Orientation {
    #[default]
    #[serde(skip)]
    Unspecified,
    Vertical,
    Horizontal,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Bars {
    series: Vec<String>,
    rows: Vec<crate::cartesian::Row>,
    #[serde(default)]
    normalize: bool,
    #[serde(default)]
    orientation: Orientation,
    #[serde(default, rename = "groupPadding")]
    group_padding: Option<f64>,
    #[serde(default, rename = "barTraces", deserialize_with = "bar_traces")]
    bar_traces: Option<Vec<Value>>,
}

// Omission is allowed, explicit null is not. Validate the exact JSON objects
// the hosts publish, including the absence of extra fields in nested inputs.
fn bar_traces<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<Vec<Value>>, D::Error> {
    Vec::deserialize(d).map(Some)
}

fn printable(text: &str) -> bool {
    !text.trim().is_empty()
        && text
            .chars()
            .all(|c| !c.is_control() && c != '\u{fffe}' && c != '\u{ffff}')
}

fn validate_bar_traces(m: &Matrix, traces: &[Value]) -> Result<()> {
    let width = m.series.len();
    check(
        traces.len() == m.rows.len() * width,
        "one trace required per bar cell",
    )?;
    let Some(first) = traces.first() else {
        return Ok(());
    };
    let aggregate = first["aggregate"]
        .as_str()
        .ok_or("expected a bar reduction")?;
    check(
        matches!(aggregate, "sum" | "mean" | "count" | "identity")
            && first["revision"]
                .as_u64()
                .is_some_and(|n| n <= 9_007_199_254_740_991)
            && first["unit"]
                .as_str()
                .is_some_and(|u| u.chars().count() <= 120 && printable(u)),
        "invalid bar trace metadata",
    )?;
    check(
        m.series.iter().all(|s| printable(s)) && m.rows.iter().all(|r| printable(&r.id)),
        "expected printable bar trace keys",
    )?;
    let mut ids = BTreeSet::new();
    for (row, cells) in m.rows.iter().zip(traces.chunks_exact(width)) {
        let total: f64 = row.values.iter().map(|v| v.abs()).sum();
        for ((series, &value), trace) in m.series.iter().zip(&row.values).zip(cells) {
            check(
                trace
                    .as_object()
                    .is_some_and(|obj| obj.len() == 6 + usize::from(m.normalize))
                    && trace["category"] == row.id
                    && trace["series"] == *series
                    && trace["revision"] == first["revision"]
                    && trace["unit"] == first["unit"]
                    && trace["aggregate"] == aggregate
                    && (!m.normalize || trace["denominator"].as_f64() == Some(total)),
                "bar trace does not match its cell or snapshot",
            )?;
            let inputs = trace["inputs"].as_array().ok_or("expected bar inputs")?;
            within(ids.len() + inputs.len() <= 50_000, "too many bar inputs")?;
            check(
                aggregate != "identity" || inputs.len() <= 1,
                "identity requires at most one input",
            )?;
            // Match the adapter's compensated sum in ingestion order. A fill
            // has no observations and therefore no mean divisor.
            let (mut sum, mut correction) = (0.0_f64, 0.0);
            for input in inputs {
                let id = input["sourceId"]
                    .as_str()
                    .ok_or("expected a bar source ID")?;
                let v = input["value"]
                    .as_f64()
                    .ok_or("expected a bar input value")?;
                check(
                    input.as_object().is_some_and(|obj| obj.len() == 2)
                        && id.len() <= 256
                        && printable(id)
                        && ids.insert(id)
                        && (aggregate != "count" || v == 1.0),
                    "invalid or duplicate bar input",
                )?;
                let next = sum + v;
                correction += if sum.abs() >= v.abs() {
                    (sum - next) + v
                } else {
                    (v - next) + sum
                };
                sum = next;
            }
            let divisor = if aggregate == "mean" {
                inputs.len().max(1)
            } else {
                1
            };
            check(
                (sum + correction) / divisor as f64 == value,
                "bar inputs do not reproduce the cell",
            )?;
        }
    }
    Ok(())
}

pub(super) fn bars(chart: &str, p: Plot, data: Bars, s: &mut Scene) -> Result<()> {
    let padding = data.group_padding.unwrap_or(0.);
    check(
        data.group_padding.is_none() || (chart == "grouped-bar" && (0.0..1.).contains(&padding)),
        "groupPadding requires grouped bars and a fraction in [0,1)",
    )?;
    let fixed = matches!(chart, "likert" | "swimlane");
    check(
        !fixed || matches!(data.orientation, Orientation::Unspecified),
        "orientation requires grouped or stacked bars",
    )?;
    let horizontal = fixed || matches!(data.orientation, Orientation::Horizontal);
    let m = Matrix {
        series: data.series,
        rows: data.rows,
        normalize: data.normalize,
        points: false,
    };
    m.validate()?;
    check(
        m.rows.iter().all(|r| r.x.is_none()),
        "bar categories use row IDs",
    )?;
    let stacked = matches!(chart, "stacked-bar" | "likert");
    check(!m.normalize || stacked, "normalization requires a stack")?;
    if let Some(traces) = data.bar_traces {
        check(!fixed, "bar traces require grouped or stacked bars")?;
        validate_bar_traces(&m, &traces)?;
    }
    let mut bars = Vec::new();
    let k = m.series.len();
    for (i, row) in m.rows.iter().enumerate() {
        let total: f64 = row.values.iter().map(|v| v.abs()).sum();
        let values: Vec<_> = row
            .values
            .iter()
            .map(|&v| {
                if m.normalize && total > 0. {
                    v / total
                } else {
                    v
                }
            })
            .collect();
        let mut pos = 0.;
        let mut neg = 0.;
        if chart == "likert" {
            check(
                values.iter().all(|&v| v >= 0.),
                "Likert counts must be nonnegative",
            )?;
            pos = -values[..k / 2].iter().sum::<f64>();
            if k % 2 == 1 {
                pos -= values[k / 2] / 2.;
            }
        }
        for (j, v) in values.into_iter().enumerate() {
            let start = if !stacked {
                0.
            } else if chart == "likert" || v >= 0. {
                let a = pos;
                pos += v;
                a
            } else {
                let a = neg;
                neg += v;
                a
            };
            bars.push((i, j, start, start + v));
        }
    }
    let domain = extent(bars.iter().flat_map(|&(_, _, a, b)| [a, b]).chain(Some(0.)));
    let range = if horizontal {
        [0., p.width]
    } else {
        [p.height, 0.]
    };
    let measure = s.scale("value", domain, range);
    let band = if horizontal { p.height } else { p.width } / m.rows.len().max(1) as f64;
    for (i, j, a, b) in bars {
        let step = band * 0.84 / if stacked { 1. } else { k as f64 };
        let lo = band * (i as f64 + 0.08) + if stacked { 0. } else { step * j as f64 };
        let hi = lo + step - step * padding / 2.;
        let lo = lo + step * padding / 2.;
        let (start, end) = if horizontal {
            ([measure.at(a), lo], [measure.at(b), hi])
        } else {
            ([lo, measure.at(a)], [hi, measure.at(b)])
        };
        s.rect("bar", &[&m.rows[i].id, &m.series[j]], start, end)?;
    }
    Ok(())
}
#[derive(Clone, Copy, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Projection {
    #[default]
    Vertical,
    Horizontal,
    Radial,
}

impl Projection {
    // Pack once with the value axis running up. The radial chart uses the
    // outer three quarters of the radius for values. With circumference 4r
    // at the inner radius r, even the chord of a half turn is at least the
    // packed distance. Swarm disks stay separated across the seam as well.
    fn layout(self, plot: Plot) -> Plot {
        match self {
            Self::Vertical => plot,
            Self::Horizontal => Plot {
                width: plot.height,
                height: plot.width,
            },
            Self::Radial => {
                let outer = plot.width.min(plot.height) / 2.;
                Plot {
                    width: outer,
                    height: outer * 0.75,
                }
            }
        }
    }

    fn project(self, marks: &mut [Mark], plot: Plot, band: f64) {
        if self == Self::Vertical {
            return;
        }
        let center = [plot.width / 2., plot.height / 2.];
        let span = self.layout(plot).width;
        let distance = if self == Self::Horizontal {
            plot.width
        } else {
            span
        };
        let angle =
            |x: f64| (x - band / 2.) / span * std::f64::consts::TAU - std::f64::consts::FRAC_PI_2;
        let at = |[x, y]: Point| {
            if self == Self::Horizontal {
                return [distance - y, x];
            }
            let (sin, cos) = angle(x).sin_cos();
            [
                center[0] + (distance - y) * cos,
                center[1] + (distance - y) * sin,
            ]
        };
        for mark in marks {
            match &mut mark.shape {
                Shape::Point { x, y, .. } => [*x, *y] = at([*x, *y]),
                Shape::Rect {
                    x,
                    y,
                    width,
                    height,
                } => {
                    if self == Self::Horizontal {
                        [*x, *y, *width, *height] = [distance - *y - *height, *x, *height, *width];
                    } else {
                        mark.shape = Shape::Sector {
                            center,
                            inner: distance - *y - *height,
                            outer: distance - *y,
                            start: angle(*x),
                            end: angle(*x + *width),
                        }
                    }
                }
                Shape::Path { points, closed } if self == Self::Radial => {
                    // Subdivide before projection, including the closing edge
                    // of a density. A wide violin can span more than half a
                    // turn. Joining its endpoints with a chord cuts off the
                    // category axis and can fill the opposite side instead.
                    let mut projected = Vec::with_capacity(points.len());
                    for (i, &[x, y]) in points.iter().enumerate() {
                        projected.push(at([x, y]));
                        if i + 1 == points.len() && !*closed {
                            break;
                        }
                        let [end_x, end_y] = points[(i + 1) % points.len()];
                        let steps = ((angle(end_x) - angle(x)).abs() * 16.).ceil() as usize;
                        for k in 1..steps {
                            let t = k as f64 / steps as f64;
                            projected.push(at([x + t * (end_x - x), y + t * (end_y - y)]));
                        }
                    }
                    *points = projected;
                }
                Shape::Path { points, .. } => {
                    for p in points {
                        *p = at(*p);
                    }
                }
                _ => unreachable!(),
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Samples {
    #[serde(default)]
    orientation: Projection,
    value_extent: Option<[f64; 2]>,
    show_outliers: Option<bool>,
    outlier_radius: Option<f64>,
    bins: Option<usize>,
    #[serde(rename = "showIQR")]
    show_iqr: Option<bool>,
    /// Bands the tallest density may cover, drawn on one side of its baseline.
    ridge: Option<f64>,
    groups: Vec<Group>,
    radius: Option<f64>,
    bandwidth: Option<f64>,
    inset: Option<f64>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Group {
    id: String,
    samples: Vec<Sample>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Sample {
    id: String,
    value: f64,
}
/// A Gaussian density at `bins` even steps between the observed extremes, and
/// its smoothing. The sums are not normalized. None when every value is equal.
fn density(
    samples: &[Sample],
    bins: usize,
    bandwidth: Option<f64>,
) -> Option<(Vec<(f64, f64)>, f64)> {
    let (min, max) = (samples.first()?.value, samples.last()?.value);
    if min == max {
        return None;
    }
    let h = bandwidth
        .unwrap_or((max - min) / (samples.len() as f64).powf(0.2) / 4.)
        .max(f64::from_bits(1));
    let steps = (0..=bins)
        .map(|step| {
            let v = min + (max - min) * step as f64 / bins as f64;
            let d = samples
                .iter()
                .map(|r| (-0.5 * ((v - r.value) / h).powi(2)).exp())
                .sum::<f64>();
            (v, d)
        })
        .collect();
    Some((steps, h))
}
fn quantile(values: &[Sample], p: f64) -> f64 {
    let at = (values.len() - 1) as f64 * p;
    let lo = at.floor() as usize;
    let a = values[lo].value;
    a + at.fract() * (values[at.ceil() as usize].value - a)
}
pub fn samples(chart: &str, plot: Plot, mut data: Samples, s: &mut Scene) -> Result<()> {
    let p = data.orientation.layout(plot);
    let bins = data.bins.unwrap_or(64);
    check(
        (chart == "violin" || (data.bins.is_none() && data.show_iqr.is_none()))
            && (2..=128).contains(&bins),
        "showIQR and 2 to 128 bins apply only to violins",
    )?;
    if let Some(ridge) = data.ridge {
        check(
            chart == "violin" && data.orientation == Projection::Horizontal,
            "ridge applies only to horizontal violins",
        )?;
        check(
            ridge > 0. && ridge <= 8.,
            "ridge covers more than 0 and at most 8 bands",
        )?;
    }
    check(
        chart == "box" || (data.show_outliers.is_none() && data.outlier_radius.is_none()),
        "outlier controls apply only to boxes",
    )?;
    if let Some(r) = data.outlier_radius {
        check(r > 0. && r <= 256., "invalid outlier radius")?;
    }
    within(
        data.groups.len() <= MAX_ROWS
            && data.groups.iter().map(|g| g.samples.len()).sum::<usize>() <= MAX_ROWS,
        "too many samples",
    )?;
    names(data.groups.iter().map(|g| g.id.as_str()))?;
    if let Some(r) = data.radius {
        check(
            matches!(chart, "dot" | "swarm") && r > 0. && r <= 256.,
            "invalid point radius",
        )?
    }
    if let Some(w) = data.bandwidth {
        number(w)?;
        check(chart == "violin" && w > 0., "invalid violin bandwidth")?
    }
    for g in &mut data.groups {
        names(g.samples.iter().map(|r| r.id.as_str()))?;
        for r in &g.samples {
            number(r.value)?
        }
        g.samples
            .sort_by(|a, b| a.value.total_cmp(&b.value).then(a.id.cmp(&b.id)));
    }
    let domain = if let Some([lo, hi]) = data.value_extent {
        number(lo)?;
        number(hi)?;
        check(lo < hi, "expected increasing valueExtent bounds")?;
        for group in &data.groups {
            if let (Some(a), Some(b)) = (group.samples.first(), group.samples.last()) {
                check(
                    a.value >= lo && b.value <= hi,
                    "valueExtent must include every sample",
                )?;
            }
        }
        [lo, hi]
    } else {
        extent(
            data.groups
                .iter()
                .flat_map(|g| g.samples.iter().map(|r| r.value)),
        )
    };
    // The first ridge needs as much room above its foot as the tallest may take.
    let room = data.ridge.map_or(0.85, |ridge| ridge.max(0.85));
    let band = p.width / (data.groups.len().max(1) as f64 - 0.85 + room);
    let radius = data
        .radius
        .or(data.outlier_radius)
        .unwrap_or(3.)
        .min(p.height / 2.)
        .min(band / 2.);
    let inset = if let Some(pad) = data.inset {
        check(
            chart == "box" && pad >= 0. && pad < p.height / 2.,
            "box inset must be nonnegative and less than half the value span",
        )?;
        pad
    } else if matches!(chart, "dot" | "swarm") {
        radius
    } else {
        0.
    };
    let y = if data.orientation == Projection::Vertical {
        s.scale("value", domain, [p.height - inset, inset])
    } else {
        let start = if data.orientation == Projection::Radial {
            p.width / 4.
        } else {
            0.
        };
        s.scale("value", domain, [start + inset, start + p.height - inset]);
        Scale {
            domain,
            range: [p.height - inset, inset],
        }
    };
    // Ridges share one density scale, so equal areas mean equal shares of a group.
    let mut lift = f64::INFINITY;
    if let Some(ridge) = data.ridge {
        for g in &data.groups {
            if let Some((steps, h)) = density(&g.samples, bins, data.bandwidth) {
                let peak = steps.iter().map(|(_, d)| *d).fold(0., f64::max);
                let peak = peak / (g.samples.len() as f64 * h);
                check(peak.is_finite(), "ridge density is too narrow to scale")?;
                lift = lift.min(band * ridge / peak);
            }
        }
    }
    let mut work = 0usize;
    for (i, g) in data.groups.iter().enumerate() {
        if g.samples.is_empty() {
            continue;
        }
        let cx = band * (i as f64 + room - 0.35);
        let half = band * 0.35;
        let min = g.samples[0].value;
        let max = g.samples.last().unwrap().value;
        match chart {
            "dot" => {
                for row in &g.samples {
                    s.point("sample", &[&g.id, &row.id], [cx, y.at(row.value)], radius)?;
                }
            }
            "swarm" => {
                let mut active = std::collections::VecDeque::<Point>::new();
                for row in &g.samples {
                    let yy = y.at(row.value);
                    let diameter = 2. * radius;
                    while active.front().is_some_and(|q| q[1] - yy >= diameter) {
                        active.pop_front();
                    }
                    let mut candidates = vec![cx];
                    for &[ax, ay] in &active {
                        let dx = (diameter.powi(2) - (ay - yy).powi(2)).max(0.).sqrt();
                        candidates.extend([ax - dx, ax + dx]);
                    }
                    candidates.sort_by(|a, b| {
                        (a - cx)
                            .abs()
                            .total_cmp(&(b - cx).abs())
                            .then(a.total_cmp(b))
                    });
                    let mut placed = None;
                    for x in candidates {
                        if (x - cx).abs() + radius > band / 2. + 1e-8 {
                            continue;
                        }
                        work += active.len();
                        within(work <= 8_000_000, "swarm search budget exceeded")?;
                        if active
                            .iter()
                            .all(|q| (x - q[0]).hypot(yy - q[1]) + 1e-9 >= diameter)
                        {
                            placed = Some([x, yy]);
                            break;
                        }
                    }
                    let point = placed.ok_or_else(|| {
                        SolveError::new(Refusal::DoesNotFit, "swarm does not fit in category band")
                    })?;
                    active.push_back(point);
                    s.point("sample", &[&g.id, &row.id], point, radius)?;
                }
            }
            "box" => {
                let q1 = quantile(&g.samples, 0.25);
                let q3 = quantile(&g.samples, 0.75);
                let med = quantile(&g.samples, 0.5);
                let fence = 1.5 * (q3 - q1);
                let inliers: Vec<_> = g
                    .samples
                    .iter()
                    .filter(|r| r.value >= q1 - fence && r.value <= q3 + fence)
                    .collect();
                // An interpolated hinge can lie beyond the last observed
                // inlier in a small sample. Collapse that whisker at the
                // hinge without changing the observations or outlier test.
                let low = y.at(inliers.first().unwrap().value.min(q1));
                let high = y.at(inliers.last().unwrap().value.max(q3));
                s.path("whisker", &[&g.id], vec![[cx, low], [cx, high]], false)?;
                s.rect(
                    "quartiles",
                    &[&g.id],
                    [cx - half, y.at(q1)],
                    [cx + half, y.at(q3)],
                )?;
                for (part, yy) in [("lower", low), ("upper", high), ("median", y.at(med))] {
                    s.path(
                        part,
                        &[&g.id],
                        vec![[cx - half, yy], [cx + half, yy]],
                        false,
                    )?;
                }
                if !data.show_outliers.unwrap_or(true) {
                    continue;
                }
                for row in &g.samples {
                    if row.value < q1 - fence || row.value > q3 + fence {
                        s.point("outlier", &[&g.id, &row.id], [cx, y.at(row.value)], radius)?;
                    }
                }
            }
            "violin" => {
                if min == max {
                    s.path(
                        "density",
                        &[&g.id],
                        vec![[cx - half, y.at(min)], [cx + half, y.at(min)]],
                        false,
                    )?;
                } else {
                    let (steps, h) = density(&g.samples, bins, data.bandwidth).unwrap();
                    let density: Vec<_> = steps.into_iter().map(|(v, d)| (y.at(v), d)).collect();
                    if data.ridge.is_some() {
                        let foot = cx + half;
                        let scale = lift / (g.samples.len() as f64 * h);
                        let mut path = vec![[foot, y.at(min)]];
                        path.extend(density.iter().map(|&(yy, d)| [foot - d * scale, yy]));
                        path.push([foot, y.at(max)]);
                        s.path("density", &[&g.id], path, true)?;
                    } else {
                        let peak = density.iter().map(|(_, d)| *d).fold(0., f64::max);
                        let mut path: Vec<_> = density
                            .iter()
                            .map(|&(yy, d)| [cx - half * (d / peak), yy])
                            .collect();
                        path.extend(
                            density
                                .iter()
                                .rev()
                                .map(|&(yy, d)| [cx + half * (d / peak), yy]),
                        );
                        s.path("density", &[&g.id], path, true)?;
                    }
                }
                if data.show_iqr.unwrap_or(false) {
                    let q = |rank| y.at(quantile(&g.samples, rank));
                    let w = half.min(10.) / 2.;
                    // On a ridge the ranks stand on its baseline.
                    let cx = if data.ridge.is_some() {
                        cx + half - w
                    } else {
                        cx
                    };
                    s.rect("quartiles", &[&g.id], [cx - w, q(0.25)], [cx + w, q(0.75)])?;
                    s.path(
                        "median",
                        &[&g.id],
                        vec![[cx - w, q(0.5)], [cx + w, q(0.5)]],
                        false,
                    )?;
                }
            }
            _ => unreachable!(),
        }
    }
    data.orientation.project(&mut s.marks, plot, band);
    Ok(())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Parts {
    rows: Vec<Sample>,
    inner_ratio: Option<f64>,
    #[serde(default)]
    orientation: Orientation,
    domain: Option<[f64; 2]>,
}
pub fn parts(chart: &str, p: Plot, data: Parts, s: &mut Scene) -> Result<()> {
    check(
        chart == "funnel" || matches!(data.orientation, Orientation::Unspecified),
        "only a funnel uses orientation",
    )?;
    within(data.rows.len() <= MAX_ROWS, "too many parts")?;
    names(data.rows.iter().map(|r| r.id.as_str()))?;
    for row in &data.rows {
        number(row.value)?;
        check(chart == "gauge" || row.value >= 0., "negative part")?
    }
    check(
        chart == "gauge" || data.domain.is_none(),
        "only a gauge uses domain",
    )?;
    check(
        chart == "donut" || data.inner_ratio.is_none(),
        "only a donut uses innerRatio",
    )?;
    let ratio = data.inner_ratio.unwrap_or(0.5);
    check((0.0..1.).contains(&ratio), "invalid innerRatio")?;
    let center = [p.width / 2., p.height / 2.];
    let outer = center[0].min(center[1]);
    if chart == "gauge" {
        check(data.rows.len() == 1, "gauge expects one reading")?;
        let row = &data.rows[0];
        let [lo, hi] = data.domain.unwrap_or([0., 100.]);
        number(lo)?;
        number(hi)?;
        check(
            lo < hi && (lo..=hi).contains(&row.value),
            "gauge reading outside domain",
        )?;
        let center = [p.width / 2., p.height];
        let outer = center[0].min(p.height);
        let start = std::f64::consts::PI;
        let at = start * (1. + (row.value - lo) / (hi - lo));
        for (role, end) in [("track", 2. * start), ("reading", at)] {
            s.add(
                role,
                &[&row.id],
                Shape::Sector {
                    center,
                    inner: outer * 0.7,
                    outer,
                    start,
                    end,
                },
            )?;
        }
    } else if chart == "funnel" {
        let peak = data.rows.iter().map(|r| r.value).fold(0., f64::max);
        let count = data.rows.len().max(1) as f64;
        let h = p.height / count;
        if !matches!(data.orientation, Orientation::Unspecified) {
            let w = p.width / count;
            let base = (p.height - 24.).max(p.height * 0.75);
            let left = (p.width * 0.25).min(110.);
            for (i, row) in data.rows.iter().enumerate() {
                let t = if peak > 0. { row.value / peak } else { 0. };
                let i = i as f64;
                let (start, end) = if matches!(data.orientation, Orientation::Horizontal) {
                    let inset = (p.width - left) * (1. - t) / 2.;
                    (
                        [left + inset, (i + 0.14) * h],
                        [p.width - inset, (i + 0.86) * h],
                    )
                } else {
                    ([(i + 0.08) * w, base * (1. - t)], [(i + 0.92) * w, base])
                };
                s.rect("stage", &[&row.id], start, end)?;
            }
            return Ok(());
        }
        let width = |v: f64| {
            if peak == 0. {
                0.
            } else {
                v / peak * p.width * 0.5
            }
        };
        for (i, r) in data.rows.iter().enumerate() {
            let top = width(r.value);
            let bottom = width(data.rows.get(i + 1).unwrap_or(r).value);
            let y = i as f64 * h;
            let c = center[0];
            s.path(
                "stage",
                &[&r.id],
                vec![
                    [c - top, y],
                    [c + top, y],
                    [c + bottom, y + h],
                    [c - bottom, y + h],
                ],
                true,
            )?;
        }
    } else {
        let total: f64 = data.rows.iter().map(|r| r.value).sum();
        let mut at = -std::f64::consts::FRAC_PI_2;
        for row in data.rows {
            let next = at
                + if total == 0. {
                    0.
                } else {
                    std::f64::consts::TAU * (row.value / total)
                };
            s.add(
                "slice",
                &[&row.id],
                Shape::Sector {
                    center,
                    inner: if chart == "donut" { ratio * outer } else { 0. },
                    outer,
                    start: at,
                    end: next,
                },
            )?;
            at = next;
        }
    }
    Ok(())
}
