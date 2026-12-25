use super::*;
use std::f64::consts::PI;
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Region {
    id: String,
    rings: Vec<Vec<Point>>,
    value: f64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Location {
    id: String,
    position: Point,
    value: f64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Route {
    id: String,
    from: Point,
    to: Point,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Cartogram {
    origin: Point,
    rows: Vec<Location>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Tiles {
    center: Point,
    zoom: u8,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Word {
    id: String,
    text: String,
    weight: f64,
    width: f64,
    height: f64,
    font_size: f64,
}
fn location([lon, lat]: Point) -> Result<()> {
    check(
        lon.abs() <= 180. && lat.abs() <= 90.,
        "expected longitude and latitude in degrees",
    )
}
fn world([lon, lat]: Point) -> Point {
    let phi = lat.clamp(-85.0511287798066, 85.0511287798066).to_radians();
    [(lon + 180.) / 360., (1. - phi.tan().asinh() / PI) / 2.]
}
fn screen(p: Plot, [x, y]: Point) -> Point {
    let side = p.width.min(p.height);
    [
        (p.width - side) / 2. + side * x,
        (p.height - side) / 2. + side * y,
    ]
}
fn close_x(x: f64, to: f64) -> f64 {
    x + (to - x).round()
}
fn clipped(ring: &[Point], edge: f64, keep_right: bool) -> Vec<Point> {
    let mut out = Vec::new();
    let Some(mut a) = ring.last().copied() else {
        return out;
    };
    for &b in ring {
        let inside = |x: f64| if keep_right { x >= edge } else { x <= edge };
        if inside(a[0]) != inside(b[0]) {
            let t = (edge - a[0]) / (b[0] - a[0]);
            out.push([edge, a[1] + t * (b[1] - a[1])]);
        }
        if inside(b[0]) {
            out.push(b)
        }
        a = b;
    }
    out
}
fn regions(p: Plot, rows: Vec<Region>, s: &mut Scene) -> Result<()> {
    names(rows.iter().map(|r| r.id.as_str()))?;
    let mut count = 0;
    for row in rows {
        number(row.value)?;
        check(!row.rings.is_empty(), "missing outer ring")?;
        let mut rings = Vec::new();
        for ring in row.rings {
            count += ring.len();
            within(count <= MAX_MARKS, "polygon vertex budget exceeded")?;
            check(
                ring.len() >= 4 && ring.first() == ring.last(),
                "expected closed polygon rings within vertex budget",
            )?;
            let mut points = Vec::with_capacity(ring.len());
            let mut last = None;
            for pos in ring {
                location(pos)?;
                let [x, y] = world(pos);
                let x = last.map_or(x, |prev| close_x(x, prev));
                points.push([x, y]);
                last = Some(x);
            }
            check(
                (points[0][0] - points.last().unwrap()[0]).abs() < 1e-8,
                "polar winding unsupported",
            )?;
            rings.push(points);
        }
        let (outer, holes) = rings.split_first_mut().unwrap();
        let [lo, hi] = extent(outer.iter().map(|q| q[0]));
        check(hi - lo <= 1. + 1e-12, "polygon spans multiple worlds")?;
        for hole in holes {
            let [west, east] = extent(hole.iter().map(|q| q[0]));
            // A valid hole must fit wholly into the exterior's unwrapped
            // longitude interval. For a nonzero-width hole in a single world
            // there is at most one such integer translation.
            let shift = ((lo + hi - west - east) * 0.5).round();
            check(
                west + shift >= lo - 1e-12 && east + shift <= hi + 1e-12,
                "hole outside exterior longitude bounds",
            )?;
            for point in hole {
                point[0] += shift;
            }
        }
        // An east edge that lies on the seam belongs to the world it closes. The
        // next one would get a twin with no width.
        let end = if hi > lo && hi == hi.floor() {
            hi - 1.
        } else {
            hi.floor()
        };
        for tile in (lo.floor() as i32)..=(end as i32) {
            let left = tile as f64;
            let mut parts = Vec::new();
            for ring in &rings {
                let cut = clipped(&clipped(ring, left, true), left + 1., false);
                if cut.len() >= 3 {
                    parts.push(
                        cut.into_iter()
                            .map(|[x, y]| screen(p, [x - left, y]))
                            .collect(),
                    );
                }
            }
            if !parts.is_empty() {
                s.add(
                    "region",
                    &[&row.id, &tile.to_string()],
                    Shape::Polygon { rings: parts },
                )?;
            }
        }
        s.readings.push(json!({"id":row.id,"value":row.value}));
    }
    Ok(())
}
fn unit([lon, lat]: Point) -> [f64; 3] {
    let a = lon.to_radians();
    let b = lat.to_radians();
    [a.cos() * b.cos(), a.sin() * b.cos(), b.sin()]
}
fn routes(p: Plot, rows: Vec<Route>, s: &mut Scene) -> Result<()> {
    within(rows.len() <= 1024, "too many routes")?;
    names(rows.iter().map(|r| r.id.as_str()))?;
    for r in rows {
        location(r.from)?;
        location(r.to)?;
        let a = unit(r.from);
        let b = unit(r.to);
        let angle = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2])
            .clamp(-1., 1.)
            .acos();
        check(
            PI - angle > 1e-7,
            "antipodal route needs an intermediate waypoint",
        )?;
        let steps = (angle.to_degrees() / 3.).ceil().max(1.) as usize;
        let mut line = vec![screen(p, world(r.from))];
        let mut prev = world(r.from);
        let mut part = 0;
        for i in 1..=steps {
            let t = i as f64 / steps as f64;
            let pos = if i == steps {
                r.to
            } else {
                let a_weight = ((1. - t) * angle).sin() / angle.sin();
                let b_weight = (t * angle).sin() / angle.sin();
                let u: [f64; 3] = std::array::from_fn(|j| a_weight * a[j] + b_weight * b[j]);
                [
                    u[1].atan2(u[0]).to_degrees(),
                    u[2].atan2(u[0].hypot(u[1])).to_degrees(),
                ]
            };
            let now = world(pos);
            if (now[0] - prev[0]).abs() > 0.5 {
                let side = if prev[0] > 0.5 { 1. } else { 0. };
                let dx = close_x(now[0], prev[0]) - prev[0];
                let yy = if dx == 0. {
                    prev[1]
                } else {
                    prev[1] + (side - prev[0]) / dx * (now[1] - prev[1])
                };
                line.push(screen(p, [side, yy]));
                s.path("route", &[&r.id, &part.to_string()], line, false)?;
                part += 1;
                line = vec![screen(p, [1. - side, yy])];
            }
            line.push(screen(p, now));
            prev = now;
        }
        s.path("route", &[&r.id, &part.to_string()], line, false)?;
    }
    Ok(())
}
fn symbols(p: Plot, rows: Vec<Location>, origin: Option<Point>, s: &mut Scene) -> Result<()> {
    within(rows.len() <= MAX_ROWS, "too many map symbols")?;
    names(rows.iter().map(|r| r.id.as_str()))?;
    let max = rows.iter().map(|r| r.value).fold(0., f64::max);
    let c = [p.width / 2., p.height / 2.];
    let radius = c[0].min(c[1]);
    if let Some(o) = origin {
        location(o)?;
        s.scale("cost", [0., max], [0., radius]);
        if max > 0. {
            for n in 1..=4 {
                s.point("cost-ring", &[&n.to_string()], c, radius * n as f64 / 4.)?;
            }
        }
    }
    for r in rows {
        location(r.position)?;
        number(r.value)?;
        check(r.value >= 0., "negative map measure")?;
        let share = if max == 0. { 0. } else { r.value / max };
        if let Some(o) = origin {
            let delta = (r.position[0] - o[0]).to_radians();
            let phi = r.position[1].to_radians();
            let base = o[1].to_radians();
            let east = delta.sin() * phi.cos();
            let north = base.cos() * phi.sin() - base.sin() * phi.cos() * delta.cos();
            let norm = east.hypot(north);
            check(
                norm > 1e-12 || r.value == 0.,
                "undefined bearing for nonzero travel cost",
            )?;
            let pos = if share == 0. {
                c
            } else {
                [
                    c[0] + radius * share * east / norm,
                    c[1] - radius * share * north / norm,
                ]
            };
            s.point("place", &[&r.id], pos, 3.)?;
        } else {
            s.point(
                "symbol",
                &[&r.id],
                screen(p, world(r.position)),
                share.sqrt() * radius.min(16.),
            )?;
        }
    }
    Ok(())
}
fn tiles(p: Plot, t: Tiles, s: &mut Scene) -> Result<()> {
    location(t.center)?;
    check(t.zoom <= 22, "zoom exceeds 22")?;
    let n = 1i64 << t.zoom;
    let scale = 256. * n as f64;
    let [cx, cy] = world(t.center);
    let left = cx * scale - p.width / 2.;
    let top = cy * scale - p.height / 2.;
    let xs = (left / 256.).floor() as i64..((left + p.width) / 256.).ceil() as i64;
    let ys = ((top / 256.).floor() as i64).max(0)..(((top + p.height) / 256.).ceil() as i64).min(n);
    for y in ys {
        for x in xs.clone() {
            let a = x as f64 * 256. - left;
            let b = y as f64 * 256. - top;
            s.rect(
                "tile",
                &[
                    &t.zoom.to_string(),
                    &x.rem_euclid(n).to_string(),
                    &y.to_string(),
                    &x.div_euclid(n).to_string(),
                ],
                [a, b],
                [a + 256., b + 256.],
            )?;
        }
    }
    Ok(())
}
fn words(p: Plot, mut rows: Vec<Word>, s: &mut Scene) -> Result<()> {
    within(rows.len() <= 512, "too many measured words")?;
    names(rows.iter().map(|r| r.id.as_str()))?;
    for r in &rows {
        for v in [r.weight, r.width, r.height, r.font_size] {
            number(v)?;
            check(v > 0., "expected positive word measure")?
        }
        check(!r.text.is_empty(), "empty word")?;
    }
    rows.sort_by(|a, b| b.weight.total_cmp(&a.weight).then(a.id.cmp(&b.id)));
    let peak = rows.first().map_or(1., |r| r.weight);
    let mut placed: Vec<[f64; 4]> = Vec::new();
    let mut work = 0;
    for w in rows {
        let scale = (w.weight / peak).sqrt();
        let width = w.width * scale;
        let height = w.height * scale;
        let mut found = None;
        for step in 0..12000 {
            let a = step as f64 * 2.399963229728653;
            let r = (step as f64 / 12000.).sqrt() * p.width.hypot(p.height) / 2.;
            let x = p.width / 2. + a.cos() * r;
            let y = p.height / 2. + a.sin() * r;
            let box_ = [
                x - width / 2.,
                y - height / 2.,
                x + width / 2.,
                y + height / 2.,
            ];
            if box_[0] < 0. || box_[1] < 0. || box_[2] > p.width || box_[3] > p.height {
                continue;
            }
            work += placed.len() + 1;
            within(work <= 8_000_000, "word packing budget exceeded")?;
            if placed
                .iter()
                .all(|b| b[0] >= box_[2] || b[2] <= box_[0] || b[1] >= box_[3] || b[3] <= box_[1])
            {
                placed.push(box_);
                found = Some([x, y]);
                break;
            }
        }
        s.add(
            "word",
            &[&w.id],
            Shape::Text {
                center: found.ok_or_else(|| {
                    SolveError::new(Refusal::DoesNotFit, format!("word {} did not fit", w.id))
                })?,
                text: w.text,
                size: w.font_size * scale,
                width,
                height,
            },
        )?;
    }
    Ok(())
}
pub fn solve(chart: &str, p: Plot, data: &RawValue, s: &mut Scene) -> Result<()> {
    match chart {
        "choropleth" => regions(p, decode(data)?, s),
        "flow-map" => routes(p, decode(data)?, s),
        "proportional-symbol-map" => symbols(p, decode(data)?, None, s),
        "distance-cartogram" => {
            let c: Cartogram = decode(data)?;
            symbols(p, c.rows, Some(c.origin), s)
        }
        "tile-map" => tiles(p, decode(data)?, s),
        "word-cloud" => words(p, decode(data)?, s),
        _ => unreachable!(),
    }
}
