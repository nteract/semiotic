//! Source-owned map readings. Solver fragments, repeated worlds, waypoints
//! and authored geometry never introduce additional observations.
use super::*;
use crate::svg::frame::label;
use camera::{position, Ground, Piece, Point, Sheet, Surface, View, World};
use ir::{js_number, Shape as Anchor};
use std::fmt::Write;

fn fields(v: &Value, allowed: &[&str]) -> Result<()> {
    if v.as_object()
        .is_some_and(|obj| obj.keys().all(|k| allowed.contains(&k.as_str())))
    {
        Ok(())
    } else {
        Err("invalidInput")
    }
}
fn decode<T: serde::de::DeserializeOwned>(v: &Value) -> Result<T> {
    T::deserialize(v).map_err(|_| "invalidInput")
}
fn checked(v: &Value) -> Result<&str> {
    let s = name(v);
    if s.trim().is_empty() || s.encode_utf16().count() > 256 {
        return Err("invalidInput");
    }
    Ok(s)
}
fn coordinates(p: Point) -> String {
    format!("{}, {}", js_number(p[0]), js_number(p[1]))
}
fn array<'a>(obj: &'a Value, key: &str) -> Result<&'a [Value]> {
    obj.get(key).map_or(Ok(&[][..]), |v| {
        v.as_array().map(Vec::as_slice).ok_or("invalidInput")
    })
}
fn features(v: &Value) -> Result<Vec<Value>> {
    if v["type"] != "FeatureCollection" {
        return Err("invalidInput");
    }
    v["features"]
        .as_array()
        .ok_or("invalidInput")?
        .iter()
        .map(|f| {
            if f["type"] != "Feature" {
                return Err("invalidInput");
            }
            let g = &f["geometry"];
            let prop = &f["properties"];
            let raw = if f["id"].is_null() {
                &prop["id"]
            } else {
                &f["id"]
            };
            let id = if let Some(n) = raw
                .as_f64()
                .filter(|n| n.fract() == 0. && n.abs() <= 9007199254740991.)
            {
                js_number(n)
            } else {
                checked(raw)?.to_string()
            };
            let mut row = json!({"id":id,"value":prop["value"]});
            if !prop["name"].is_null() {
                row["label"] = prop["name"].clone()
            }
            let field = match name(&g["type"]) {
                "Polygon" => "rings",
                "MultiPolygon" => "polygons",
                _ => return Err("invalidInput"),
            };
            row[field] = g["coordinates"].clone();
            Ok(row)
        })
        .collect()
}

struct Reading {
    row: Row,
    layer: &'static str,
    value: Option<f64>,
    label: String,
    site: Option<Point>,
    link: Option<[usize; 2]>,
    anchor: Option<(bool, f64)>,
    region: Option<usize>,
}

struct Map {
    readings: Vec<Reading>,
    ids: HashMap<String, usize>,
    world: Vec<World>,
    flat: bool,
    surface: Option<Surface>,
    sheets: Vec<Sheet>,
    vertices: usize,
    point: f64,
    symbol: f64,
    edge: f64,
}

fn solve_layer(chart: &str, plot: Size, data: Value) -> Result<Scene> {
    let mut request = json!({"chart":chart,"plot":plot});
    request["data"] = data;
    let bytes = serde_json::to_vec(&request).map_err(|_| "invalidInput")?;
    if bytes.len() > semiotic4_chart_solvers::MAX_INPUT_BYTES {
        return Err("inputTooLarge");
    }
    semiotic4_chart_solvers::solve(&bytes).map_err(super::refused)
}

impl Map {
    fn add(&mut self, r: &Value, layer: &'static str) -> Result<usize> {
        let id = checked(&r["id"])?;
        let index = self.readings.len();
        if self.ids.insert(id.into(), index).is_some() {
            return Err("invalidInput");
        }
        let label = r.get("label").map(checked).transpose()?.unwrap_or(id);
        let value: Option<f64> = decode(&r["value"])?;
        if value.is_some_and(|v| v.abs() > 1e12 || layer != "areas" && v < 0.) {
            return Err("invalidInput");
        }
        let row = Row {
            id: id.into(),
            cells: [label.into(), r["value"].clone()],
            missing: vec![],
            shape: None,
        };
        self.readings.push(Reading {
            row,
            layer,
            value,
            label: label.into(),
            site: None,
            link: None,
            anchor: None,
            region: None,
        });
        Ok(index)
    }
    fn peak(&self) -> f64 {
        self.readings
            .iter()
            .filter(|r| r.layer == "lines")
            .filter_map(|r| r.value)
            .fold(0., f64::max)
    }
    fn stroke(&self, owner: usize, peak: f64) -> f64 {
        self.readings[owner].value.map_or(self.edge, |v| {
            if peak == 0. {
                0.
            } else {
                v / peak * self.edge * 4.
            }
        })
    }
    fn sheet(&mut self, ground: Ground, owner: usize, size: [f64; 2]) -> Result<()> {
        let surface = self.surface.ok_or("invalidInput")?;
        let sheet = Sheet::new(surface, ground, owner, size, &mut self.vertices)?;
        self.sheets.push(sheet);
        Ok(())
    }
    // The solver works on a square that ends before the poles. Maps drawn on
    // a sheet or a globe do not.
    fn routes(&mut self, paths: &[[Point; 2]], owners: &[usize], surface: Surface) -> Result<()> {
        if paths.len() > 1024 {
            return Err("invalidInput");
        }
        let peak = self.peak();
        for (&[from, to], &owner) in paths.iter().zip(owners) {
            let path = camera::great_circle(from, to)?;
            let size = [0., self.stroke(owner, peak)];
            let parts = if surface.globe() {
                vec![path]
            } else {
                camera::split_at(&path, surface.meridian())
            };
            for part in parts {
                self.sheet(Ground::Path(part), owner, size)?
            }
        }
        Ok(())
    }
    fn layer(
        &mut self,
        chart: &str,
        rows: Vec<Value>,
        owners: Vec<usize>,
        mut outlines: Vec<Option<[Vec<Vec<Point>>; 2]>>,
    ) -> Result<()> {
        if rows.is_empty() {
            return Ok(());
        }
        let scene = solve_layer(
            chart,
            Size {
                width: 256.,
                height: 256.,
            },
            Value::Array(rows),
        )?;
        let peak = self.peak();
        for m in scene.marks {
            let index = m.key[0].parse::<usize>().map_err(|_| "invalidInput")?;
            let owner = owners[index];
            let v = self.readings[owner].value;
            let radius = match m.shape {
                Shape::Point { radius, .. } => {
                    if v.is_none() {
                        self.point
                    } else {
                        radius * self.symbol / 16.
                    }
                }
                _ => 0.,
            };
            let stroke = self.stroke(owner, peak);
            if self.surface.is_some() {
                let ground = match m.shape {
                    Shape::Point { .. } => {
                        Ground::Site(self.readings[owner].site.ok_or("invalidInput")?)
                    }
                    // The solver splits a polygon at the date line. A globe
                    // has no such edge, so the first part stands for all.
                    Shape::Polygon { .. } if self.surface.is_some_and(Surface::globe) => {
                        let Some([filled, drawn]) = outlines[index].take() else {
                            continue;
                        };
                        Ground::Outline { filled, drawn }
                    }
                    Shape::Polygon { mut rings } => {
                        for [x, y] in rings.iter_mut().flatten() {
                            *x = *x / 256. * 360. - 180.;
                            *y = (0.5 - *y / 256.) * 360.
                        }
                        Ground::Area(rings)
                    }
                    _ => return Err("invalidInput"),
                };
                self.sheet(ground, owner, [radius, stroke])?;
                continue;
            }
            self.world
                .push(World::new(m, owner, self.flat, radius, stroke)?)
        }
        Ok(())
    }
    fn endpoint(&self, v: &Value) -> Result<(Point, String, Option<usize>)> {
        if let Some(id) = v.as_str() {
            let &i = self.ids.get(id).ok_or("invalidInput")?;
            let site = &self.readings[i];
            Ok((
                site.site.ok_or("invalidInput")?,
                site.label.clone(),
                Some(i),
            ))
        } else {
            let p = position(decode(v)?)?;
            Ok((p, coordinates(p), None))
        }
    }
    fn read(&mut self, data: &Value, distance: bool) -> Result<()> {
        fields(data, &["areas", "lines", "points"])?;
        let collection;
        let areas = if data["areas"].is_object() {
            collection = features(&data["areas"])?;
            &collection[..]
        } else {
            array(data, "areas")?
        };
        let lines = array(data, "lines")?;
        if distance && (!areas.is_empty() || lines.len() > 1024) {
            return Err("invalidInput");
        }
        let flat = self.flat;
        let surface = self.surface;
        let globe = surface.is_some_and(Surface::globe);
        let meridian = surface.map_or(0., Surface::meridian);
        let input = |[x, y]: Point| {
            if flat {
                [
                    if meridian == 0. {
                        x
                    } else {
                        camera::wrap_longitude(x - meridian)
                    },
                    y.to_radians().sinh().atan().to_degrees(),
                ]
            } else {
                [x, y]
            }
        };
        let (mut polygons, mut regions, mut outlines) = (vec![], vec![], vec![]);
        for r in areas {
            fields(r, &["id", "label", "value", "rings", "polygons"])?;
            let owner = self.add(r, "areas")?;
            let parts = match (r.get("rings"), r.get("polygons")) {
                (Some(rings), None) => std::slice::from_ref(rings),
                (None, Some(v)) => v
                    .as_array()
                    .filter(|a| !a.is_empty())
                    .ok_or("invalidInput")?
                    .as_slice(),
                _ => return Err("invalidInput"),
            };
            for part in parts {
                let drawn: Vec<Vec<Point>> = decode(part)?;
                for p in drawn.iter().flatten() {
                    position(*p)?;
                }
                let close =
                    |r: &Vec<Point>, pole| camera::close_over_pole(r.clone(), meridian, pole);
                let around: Vec<bool> = drawn.iter().map(|r| close(r, None) != *r).collect();
                let middle = |r: &Vec<Point>| r.iter().map(|p| p[1]).sum::<f64>() / r.len() as f64;
                let hole = (1..drawn.len()).find(|i| around[0] && around[*i]);
                let pole = hole.map(|i| {
                    if middle(&drawn[i]) > middle(&drawn[0]) {
                        90.
                    } else {
                        -90.
                    }
                });
                let mut rings: Vec<_> = drawn
                    .iter()
                    .zip(&around)
                    .map(|(r, a)| if *a { close(r, pole) } else { r.clone() })
                    .collect();
                outlines.push(globe.then(|| [rings.clone(), drawn]));
                for p in rings.iter_mut().flatten() {
                    *p = input(*p)
                }
                polygons.push(json!({"id":polygons.len().to_string(),"rings":rings,"value":number(&r["value"])}));
                regions.push(owner);
            }
        }
        self.layer("choropleth", polygons, regions, outlines)?;
        let offset = self.readings.len();
        for r in lines {
            fields(
                r,
                &[
                    "id", "label", "value", "from", "to", "source", "target", "via",
                ],
            )?;
            self.add(r, "lines")?;
        }
        let (mut sites, mut symbols) = (vec![], vec![]);
        for r in array(data, "points")? {
            fields(r, &["id", "label", "value", "position", "lon", "lat"])?;
            let i = self.add(r, "points")?;
            let point = if let Some(v) = r.get("position") {
                if r.get("lon").is_some() || r.get("lat").is_some() {
                    return Err("invalidInput");
                }
                position(decode(v)?)?
            } else {
                position([decode(&r["lon"])?, decode(&r["lat"])?])?
            };
            let site = &mut self.readings[i];
            site.site = Some(point);
            if site.value.is_none() {
                if distance {
                    return Err("invalidInput");
                }
                site.row.cells[1] = coordinates(point).into()
            }
            sites.push(json!({"id":sites.len().to_string(),"position":input(point),"value":number(&r["value"])}));
            symbols.push(i)
        }
        let (mut paths, mut routes) = (vec![], vec![]);
        let mut budget = semiotic_chart_core::MAX_OUTPUT_BYTES;
        for (i, r) in lines.iter().enumerate() {
            let owner = i + offset;
            let end = |a: &str, b: &str| match (r.get(a), r.get(b)) {
                (Some(v), None) | (None, Some(v)) => self.endpoint(v),
                _ => Err("invalidInput"),
            };
            let (from, a, left) = end("from", "source")?;
            let (to, b, right) = end("to", "target")?;
            let via = array(r, "via")?;
            let mut stops = vec![from];
            for v in via {
                stops.push(self.endpoint(v)?.0)
            }
            stops.push(to);
            if flat
                && surface.is_none()
                && stops.iter().any(|p| p[1].abs() > camera::MERCATOR_LATITUDE)
            {
                return Err("invalidInput");
            }
            let line = &mut self.readings[owner];
            let route = format!("{a} → {b}");
            budget = budget.checked_sub(route.len()).ok_or("outputTooLarge")?;
            if line.value.is_some() {
                line.row.cells[0] = format!("{} · {route}", line.label).into()
            } else {
                line.row.cells[1] = route.into()
            }
            if distance {
                if !via.is_empty() {
                    return Err("invalidInput");
                }
                line.link = Some([left.ok_or("invalidInput")?, right.ok_or("invalidInput")?]);
            } else {
                for part in stops.windows(2) {
                    paths.push([part[0], part[1]]);
                    routes.push(owner)
                }
            }
        }
        if !distance {
            if let Some(surface) = surface {
                self.routes(&paths, &routes, surface)?
            } else {
                let rows = paths
                    .iter()
                    .enumerate()
                    .map(|(i, [from, to])| json!({"id":i.to_string(),"from":from,"to":to}))
                    .collect();
                self.layer("flow-map", rows, routes, vec![])?
            }
            self.layer("proportional-symbol-map", sites, symbols, vec![])?;
        }
        let mut measured = self
            .readings
            .iter()
            .filter(|r| r.value.is_some())
            .map(|r| r.layer);
        if let Some(first) = measured.next() {
            if measured.any(|layer| layer != first) {
                for r in &mut self.readings {
                    if let Some(value) = r.value {
                        r.row.cells[1] = format!("{} · {}", r.layer, js_number(value)).into()
                    }
                }
            }
        }
        for r in &mut self.readings {
            if r.row.cells[1].is_null() {
                r.row.missing.push("value")
            }
        }
        Ok(())
    }

    fn cartogram(&self, plot: Size, origin: Point) -> Result<Vec<Piece>> {
        let inset = (self.point + 1.).min((plot.width.min(plot.height) - 1.) / 2.);
        let rows: Vec<_> = self
            .readings
            .iter()
            .filter(|r| r.site.is_some())
            .map(|r| json!({"id":r.row.id,"value":r.value,"position":r.site}))
            .collect();
        let inner = Size {
            width: plot.width - 2. * inset,
            height: plot.height - 2. * inset,
        };
        let scene = solve_layer(
            "distance-cartogram",
            inner,
            json!({"origin":position(origin)?,"rows":rows}),
        )?;
        let mut marks = vec![];
        let mut sites = HashMap::new();
        let mut places = vec![];
        for m in scene.marks {
            let Shape::Point { x, y, radius } = m.shape else {
                return Err("invalidInput");
            };
            let (x, y) = (x + inset, y + inset);
            if m.role == "place" {
                let i = self.ids[&m.key[0]];
                sites.insert(i, [x, y]);
                places.push(Piece {
                    owner: Some(i),
                    role: m.role,
                    shape: Shape::Point {
                        x,
                        y,
                        radius: self.point,
                    },
                    stroke: 1.,
                })
            } else {
                marks.push(Piece {
                    owner: None,
                    role: m.role,
                    shape: Shape::Point { x, y, radius },
                    stroke: 1.,
                })
            }
        }
        for (i, r) in self.readings.iter().enumerate() {
            if let Some([a, b]) = r.link {
                if r.value != Some(0.) {
                    marks.push(Piece {
                        owner: Some(i),
                        role: "route",
                        shape: Shape::Path {
                            points: vec![sites[&a], sites[&b]],
                            closed: false,
                        },
                        stroke: self.edge,
                    })
                }
            }
        }
        marks.extend(places);
        Ok(marks)
    }

    fn custom(&self, plot: Size, layout: &Value) -> Result<Vec<Piece>> {
        fields(layout, &["nodes"])?;
        let mut out = camera::Projection::new(plot);
        let mut count = 0;
        let mut validate = |points: &[Point], min: usize| -> Result<()> {
            count += points.len();
            if points.len() < min
                || count > camera::MAX_VERTICES
                || points.iter().flatten().any(|x| x.abs() > 4294967296.)
            {
                return Err("invalidInput");
            }
            Ok(())
        };
        let size = |v: &Value| {
            v.as_f64()
                .filter(|&x| x > 0. && x <= 16384.)
                .ok_or("invalidInput")
        };
        for node in layout["nodes"]
            .as_array()
            .filter(|a| a.len() <= camera::MAX_MARKS)
            .ok_or("invalidInput")?
        {
            let i = *self.ids.get(checked(&node["id"])?).ok_or("invalidInput")?;
            match name(&node["shape"]) {
                "point" => {
                    fields(node, &["shape", "id", "x", "y", "radius"])?;
                    let point = [decode(&node["x"])?, decode(&node["y"])?];
                    validate(&[point], 1)?;
                    out.point(i, point, size(&node["radius"])?)?
                }
                "path" => {
                    fields(node, &["shape", "id", "points", "stroke"])?;
                    let points: Vec<Point> = decode(&node["points"])?;
                    validate(&points, 2)?;
                    out.path(
                        i,
                        if self.readings[i].layer == "lines" {
                            "route"
                        } else {
                            "leader"
                        },
                        points,
                        size(&node["stroke"])?,
                    )?
                }
                "polygon" => {
                    fields(node, &["shape", "id", "rings"])?;
                    let rings: Vec<Vec<Point>> = decode(&node["rings"])?;
                    if rings.is_empty() {
                        return Err("invalidInput");
                    }
                    for ring in &rings {
                        validate(ring, 3)?
                    }
                    out.polygon(i, rings)?
                }
                _ => return Err("invalidInput"),
            }
        }
        Ok(out.marks)
    }
}

mod paint;

fn projection(v: Option<&Value>) -> Result<(bool, Option<Surface>)> {
    let Some(v) = v else {
        return Ok((false, None));
    };
    let mut meridian = None;
    let kind = if v.is_string() {
        name(v)
    } else {
        fields(v, &["type", "meridian"])?;
        meridian = v.get("meridian");
        name(&v["type"])
    };
    let turn = match meridian {
        None => 0.,
        Some(m) if ["equalEarth", "naturalEarth"].contains(&kind) => m
            .as_f64()
            .filter(|m| m.abs() <= 180.)
            .ok_or("invalidInput")?,
        _ => return Err("invalidInput"),
    };
    Ok(match kind {
        "mercator" => (false, None),
        "equirectangular" => (true, None),
        "equalEarth" => (true, Some(Surface::EqualEarth(turn))),
        "naturalEarth" => (true, Some(Surface::NaturalEarth(turn))),
        "albersUsa" => (true, Some(Surface::Albers)),
        "orthographic" => (true, Some(Surface::Globe)),
        _ => return Err("invalidInput"),
    })
}

fn anchors(plot: Size, readings: &mut [Reading], marks: &[Piece]) {
    for m in marks {
        let Some(index) = m.owner else { continue };
        let r = &mut readings[index];
        let (shape, x, y) = match m.shape {
            Shape::Point { x, y, radius } => (Anchor::Point { x, y, radius }, x, y),
            _ => {
                let b = geometry::bounds(&m.shape);
                let pad = if matches!(m.shape, Shape::Path { .. }) {
                    m.stroke / 2.
                } else {
                    0.
                };
                let (x, y) = ((b.x - pad).max(0.), (b.y - pad).max(0.));
                let width = (b.x + b.width + pad).min(plot.width) - x;
                let height = (b.y + b.height + pad).min(plot.height) - y;
                (
                    Anchor::Rect {
                        x,
                        y,
                        width,
                        height,
                    },
                    x + width / 2.,
                    y + height / 2.,
                )
            }
        };
        let distance = (x - plot.width / 2.).hypot(y - plot.height / 2.);
        let leader = m.role == "leader";
        if r.anchor
            .is_none_or(|(prev, d)| if prev == leader { distance < d } else { prev })
        {
            r.row.shape = Some(shape);
            r.anchor = Some((leader, distance))
        }
    }
}

pub fn render(source: &Source, plot: Size, p: &Presentation, output: Output) -> Result<Vec<u8>> {
    let (component, frame_type) = identity(&source.chart)?;
    let custom = source.chart == "geo-custom-chart";
    let title = source.title.as_deref().unwrap_or(component);
    let options = &source.options;
    if options.keys().any(|k| {
        !matches!(
            k.as_str(),
            "projection"
                | "graticule"
                | "fitPadding"
                | "view"
                | "tiles"
                | "pointLabels"
                | "origin"
                | "layout"
        )
    }) || custom != options.contains_key("layout")
        || plot.width < 1.
        || plot.height < 1.
    {
        return Err("invalidInput");
    }
    let (flat, surface) = projection(options.get("projection"))?;
    let graticule = options
        .get("graticule")
        .map(decode)
        .transpose()?
        .unwrap_or(false);
    let tiles = options
        .get("tiles")
        .map(decode)
        .transpose()?
        .unwrap_or(false);
    let labels = options
        .get("pointLabels")
        .map(decode)
        .transpose()?
        .unwrap_or(false);
    let padding = options
        .get("fitPadding")
        .map(decode)
        .transpose()?
        .unwrap_or(0.1);
    let origin = options.get("origin").map(decode).transpose()?;
    if tiles && flat
        || origin.is_some()
            && (flat || tiles || graticule || custom || options.contains_key("view"))
    {
        return Err("invalidInput");
    }
    let sizes = Sizes::solve(plot, &p.look);
    let size = |key| sizes.used.iter().find(|(id, _)| *id == key).unwrap().1;
    let mut map = Map {
        flat,
        surface,
        sheets: vec![],
        vertices: 0,
        readings: vec![],
        ids: HashMap::new(),
        world: vec![],
        point: size("point"),
        symbol: size("symbol"),
        edge: size("edge"),
    };
    map.read(&source.data, origin.is_some())?;
    let mut out = String::new();
    let fit = match surface {
        Some(surface) => camera::fit_sheet(plot, &map.sheets, padding, surface)?,
        None => camera::fit(plot, &map.world, padding, flat, tiles)?,
    };
    let marks = if let Some(origin) = origin {
        map.cartogram(plot, origin)?
    } else {
        if let Some(view) = options.get("view") {
            fields(view, &["center", "zoom"])?
        }
        let view = options.get("view").map(decode).transpose()?.unwrap_or(fit);
        let world = match surface {
            Some(surface) => {
                camera::place_sheet(plot, std::mem::take(&mut map.sheets), view, surface)?
            }
            None => camera::place(plot, std::mem::take(&mut map.world), view, flat, tiles)?,
        };
        if tiles {
            paint::tiles(&mut out, plot, view, &p.look)?
        }
        let mut marks = camera::graticule(plot, view, flat, surface, graticule, tiles)?;
        marks.extend(match options.get("layout") {
            Some(v) if v != "identity" => map.custom(plot, v)?,
            _ => world,
        });
        marks
    };
    let mut readings = map.readings;
    anchors(plot, &mut readings, &marks);
    // Keep the ramp index of each measured area. Multiple islands and
    // repeated worlds all reuse the same fill already resolved by Layout.
    let mut region_values = vec![];
    for r in readings.iter_mut().filter(|r| r.layer == "areas") {
        if let Some(v) = r.value {
            r.region = Some(region_values.len());
            region_values.push(v);
        }
    }
    let mut series = vec![];
    if readings.iter().any(|r| r.layer == "points") {
        series.push(json!({"label":"Places","fill":"#006e6b"}))
    }
    let route = series.len();
    if readings.iter().any(|r| r.layer == "lines") {
        series.push(json!({"label":"Routes","fill":"#b24520"}))
    }
    let mut frame = json!({"plot":plot,"series":series});
    let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
    if !region_values.is_empty() {
        for &v in &region_values {
            lo = lo.min(v);
            hi = hi.max(v)
        }
        let stops: Vec<_> = (0..=8).map(|i| frame::ramp(i as f64 / 8.)).collect();
        frame["legend"] = true.into();
        frame["ramp"] = json!({"domain":[lo,hi],"values":region_values,"stops":stops});
    }
    let layout = p.layout(frame)?;
    if !matches!(output, Output::Semantics { .. }) {
        let rules = if p.rules {
            p.styles(
                plot,
                readings
                    .iter()
                    .map(|r| {
                        style::record(
                            &r.row,
                            match r.layer {
                                "lines" => "line",
                                "points" => "point",
                                _ => "fill",
                            },
                            Some(r.layer),
                            r.value,
                        )
                    })
                    .collect(),
            )?
        } else {
            HashMap::new()
        };
        let mut keyed = std::collections::HashSet::new();
        for m in &marks {
            let row = m.owner.map(|i| &readings[i]);
            let rule = m.owner.and_then(|i| rules.get(&i));
            let color = match m.role {
                "cost-ring" | "graticule" => style::ink(&p.look, "grid", "#afbdc2"),
                "region" => match row.and_then(|r| r.region) {
                    Some(i) => frame::region_color(&layout, i, region_values[i], [lo, hi]),
                    None => style::ink(&p.look, "neutral", "#d8dedb"),
                },
                "route" => layout.series[route].clone(),
                _ => layout
                    .series
                    .first()
                    .cloned()
                    .unwrap_or_else(|| "#006e6b".into()),
            };
            let id = row
                .filter(|r| keyed.insert(r.row.id.as_str()))
                .map(|r| r.row.id.as_str());
            paint::mark(&mut out, m, id, &color, rule, &p.look)?;
        }
        if labels {
            paint::labels(&mut out, plot, &marks, &readings, origin.is_some(), &p.look)?
        }
    }
    let rows = readings.into_iter().map(|r| r.row).collect();
    finish(
        output,
        &layout,
        &p.look,
        Table {
            component,
            frame_type,
            title,
            labels: ["Geographic observation", "Reading"],
            basis: "render",
            bar_traces: &[],
            scope: "geographic records",
            rows,
        },
        &out,
    )
}
