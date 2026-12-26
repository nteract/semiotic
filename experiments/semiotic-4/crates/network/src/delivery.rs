//! Snapshot delivery uses the selected author scene. Never accept caller-supplied
//! paths, transforms, candidates or geometry as evidence of a solved network.
use crate::{author::author_json, MAX_INPUT_BYTES};
use semiotic_chart_core::theme::{
    self, default_theme, Datum, MarkKind, Painted, ResolvedTheme, StyleRules,
};
use semiotic_chart_core::{semantic as ir, theme::sizes, xml, MAX_OUTPUT_BYTES};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fmt::Write;

mod process;

#[derive(Clone, Copy)]
pub enum Output {
    Svg,
    Evidence,
    Page(usize, usize),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Plot {
    width: f64,
    height: f64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Source {
    kind: String,
    #[serde(default, rename = "nodeLabels")]
    node_labels: bool,
    #[serde(default)]
    directed: bool,
    #[serde(default, deserialize_with = "specified")]
    routing: Option<Value>,
    nodes: Vec<Value>,
    edges: Option<Vec<Value>>,
    plot: Option<Plot>,
    #[serde(default, deserialize_with = "specified")]
    tiling: Option<Value>,
    #[serde(default, deserialize_with = "specified")]
    intent: Option<Value>,
    #[serde(default, deserialize_with = "specified")]
    goals: Option<Value>,
    title: Option<String>,
    #[serde(default, deserialize_with = "specified")]
    theme: Option<Value>,
    #[serde(default, rename = "styleRules", deserialize_with = "specified")]
    rules: Option<Value>,
}

fn specified<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Value>, D::Error> {
    theme::Strict::deserialize(d).map(|v| Some(v.0))
}

// Keep the solver independent of presentation. Node palette slots follow
// scene order, while style rule indices follow the semantic table (links first).
struct Appearance {
    theme: Option<ResolvedTheme>,
    rules: Option<StyleRules>,
    places: HashMap<String, usize>,
}
impl Appearance {
    fn new(theme: Option<Value>, rules: Option<Value>, nodes: &[Value]) -> Result<Self, String> {
        let theme = theme
            .map(|t| theme::resolve(&t))
            .transpose()
            .map_err(|_| "invalidTheme")?;
        let base = theme.as_ref().unwrap_or_else(|| default_theme());
        let rules = rules
            .map(|v| StyleRules::compile(&v, base, &["id", "category", "value", "x", "y", "index"]))
            .transpose()
            .map_err(|_| "invalidStyleRules")?;
        let mut places = HashMap::new();
        for (i, node) in nodes.iter().enumerate() {
            places.insert(text(node, "id")?.into(), i);
        }
        Ok(Self {
            theme,
            rules,
            places,
        })
    }
    fn series(&self, id: &str, grouped: bool, default: &str) -> String {
        let Some(t) = &self.theme else {
            return default.into();
        };
        let paint = if grouped && self.places.len() > 1 {
            t.category(*self.places.get(id).unwrap_or(&0))
        } else {
            t.series()
        };
        paint.attr(t.paint)
    }
    fn edge(&self) -> String {
        self.theme
            .as_ref()
            .map(|t| t.colors.border.attr(t.paint))
            .unwrap_or_else(|| "#829da1".into())
    }
    fn rule(&self, datum: Datum, kind: MarkKind, radius: f64) -> Painted {
        let Some(patch) = self.rules.as_ref().and_then(|r| r.style(&datum)) else {
            return Painted::default();
        };
        Painted::resolve(
            kind,
            Some(&patch),
            self.theme.as_ref().unwrap_or_else(|| default_theme()),
            radius,
        )
    }
}

fn text<'a>(item: &'a Value, key: &str) -> Result<&'a str, String> {
    item[key]
        .as_str()
        .ok_or_else(|| format!("layout omitted {key}"))
}
fn number(item: &Value, key: &str) -> Result<f64, String> {
    item[key]
        .as_f64()
        .ok_or_else(|| format!("layout omitted {key}"))
}

// Mirrors the browser's networkFit. Circles use one centered scale, while
// trees, flows and area partitions fill each axis independently.
struct Fit {
    sx: f64,
    sy: f64,
    dx: f64,
    dy: f64,
    short: f64,
}
impl Fit {
    fn new(w: f64, h: f64, plot: &Plot, contain: bool) -> Self {
        let (mut sx, mut sy) = (plot.width / w, plot.height / h);
        let (mut dx, mut dy) = (0., 0.);
        if contain {
            sx = sx.min(sy);
            sy = sx;
            dx = (plot.width - w * sx) / 2.;
            dy = (plot.height - h * sy) / 2.;
        }
        Self {
            sx,
            sy,
            dx,
            dy,
            short: plot.width.min(plot.height),
        }
    }
    fn x(&self, n: f64) -> f64 {
        n * self.sx + self.dx
    }
    fn y(&self, n: f64) -> f64 {
        n * self.sy + self.dy
    }
    fn marker(&self, r: f64) -> f64 {
        (r * self.sx.min(self.sy))
            .max(sizes::POINT.fit(self.short, 3.).size)
            .min(r)
            .min(self.short / 4.)
    }
    fn matrix(&self) -> String {
        format!(
            "matrix({} 0 0 {} {} {})",
            self.sx, self.sy, self.dx, self.dy
        )
    }
    fn rect(&self, node: &Value) -> Result<ir::Shape, String> {
        Ok(ir::Shape::Rect {
            x: self.x(number(node, "left")?),
            y: self.y(number(node, "top")?),
            width: number(node, "width")? * self.sx,
            height: number(node, "height")? * self.sy,
        })
    }
}

fn relation(edge: &Value) -> Value {
    let mut link = json!({"id":edge["id"],"source":edge["source"],"target":edge["target"],"value":edge["value"]});
    for key in ["startTime", "endTime"] {
        if let Some(v) = edge.get(key) {
            link[key] = v.clone();
        }
    }
    link
}

// Index the selected scene once. A bundled or segmented edge can represent
// more than one input record, and a self-loop is incident to its node once.
#[derive(Default)]
struct Index<'a> {
    parent: HashMap<&'a str, &'a str>,
    children: HashMap<&'a str, Vec<&'a str>>,
    links: HashMap<&'a str, Vec<&'a Value>>,
}
impl<'a> Index<'a> {
    fn new(nodes: &'a [Value], edges: &'a [Value]) -> Result<Self, String> {
        let mut index = Self::default();
        for node in nodes {
            if let Some(parent) = node["parent"].as_str() {
                let id = text(node, "id")?;
                index.parent.insert(id, parent);
                index.children.entry(parent).or_default().push(id);
            }
        }
        let mut seen = std::collections::HashSet::new();
        for edge in edges {
            let records = edge["records"]
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or_else(|| std::slice::from_ref(edge));
            for link in records {
                if !seen.insert(text(link, "id")?) {
                    continue;
                }
                let source = text(link, "source")?;
                let target = text(link, "target")?;
                index.links.entry(source).or_default().push(link);
                if target != source {
                    index.links.entry(target).or_default().push(link);
                }
            }
        }
        Ok(index)
    }
    fn node(&self, id: &str, hierarchy: bool) -> Value {
        if hierarchy {
            let mut ancestors = Vec::new();
            let mut here = id;
            while let Some(parent) = self.parent.get(here) {
                ancestors.push(*parent);
                here = parent;
            }
            ancestors.reverse();
            json!({"kind":"hierarchy","ancestors":ancestors,"children":self.children.get(id).map(Vec::as_slice).unwrap_or_default()})
        } else {
            let links = self
                .links
                .get(id)
                .into_iter()
                .flatten()
                .map(|link| relation(link))
                .collect();
            let mut details = json!({"kind":"node","id":id});
            details["links"] = Value::Array(links);
            details
        }
    }
}

struct Drawing {
    svg: Option<String>,
    rows: Vec<ir::Observation<String>>,
    details: Vec<Value>,
}
impl Drawing {
    fn push(
        &mut self,
        id: String,
        cells: [Value; 2],
        shape: ir::Shape,
        relation: Value,
        element: impl FnOnce() -> String,
    ) {
        if let Some(svg) = &mut self.svg {
            let label = cells[0].as_str().unwrap_or(&id);
            let description = match relation["kind"].as_str() {
                Some("hierarchy") => {
                    let path = relation["ancestors"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .filter_map(Value::as_str)
                        .collect::<Vec<_>>();
                    if path.is_empty() {
                        String::from("root")
                    } else {
                        format!("under {}", path.join(" / "))
                    }
                }
                Some("node") => format!(
                    "{} connections",
                    relation["links"].as_array().unwrap().len()
                ),
                _ => String::from("directed flow"),
            };
            let name = if cells[0].is_number() {
                xml(&format!(
                    "{id}, layout X {}, layout Y {}, {description}",
                    cells[0], cells[1]
                ))
            } else {
                let identity = if label != id && relation["kind"] == "hierarchy" {
                    format!("{label} ({id})")
                } else {
                    label.to_owned()
                };
                xml(&format!("{identity}, {}, {description}", cells[1]))
            };
            write!(
                svg,
                r#"<{} data-source-id="{}" tabindex="0" role="img" aria-label="{}"/>"#,
                element(),
                xml(&id),
                name
            )
            .unwrap();
        }
        let mut details = Value::Object(Default::default());
        details["relationships"] = relation;
        self.details.push(details);
        self.rows.push(ir::Observation {
            id,
            cells,
            shape: Some(shape),
            missing: vec![],
        });
    }
}

fn rect_element(shape: ir::Shape, attrs: &str) -> String {
    let ir::Shape::Rect {
        x,
        y,
        width,
        height,
    } = shape
    else {
        unreachable!()
    };
    format!(r##"rect x="{x}" y="{y}" width="{width}" height="{height}"{attrs}"##)
}

fn paint_edges(
    drawing: &mut Drawing,
    kind: &str,
    fit: &Fit,
    edges: &[Value],
    look: &Appearance,
) -> Result<(), String> {
    let mut stubs = HashMap::new();
    for edge in edges.iter().filter(|e| e["part"] == "in") {
        stubs.insert(text(edge, "id")?, text(edge, "path")?);
    }
    for edge in edges {
        let path = text(edge, "path")?;
        let id = text(edge, "id")?;
        if kind == "sankey" {
            if edge["part"] == "in" {
                continue;
            }
            let coords = |path: &str| {
                path.split_whitespace()
                    .filter_map(|s| s.parse::<f64>().ok())
                    .collect::<Vec<_>>()
            };
            let (route, x, y, kind, extra) = match coords(path).as_slice() {
                &[a, b, c, d] => {
                    let (x1, y1, x2, y2) = (fit.x(a), fit.y(b), fit.x(c), fit.y(d));
                    let x = (x1 + x2) / 2.;
                    (
                        format!("M{x1} {y1} C{x} {y1} {x} {y2} {x2} {y2}"),
                        x,
                        (y1 + y2) / 2.,
                        "",
                        "",
                    )
                }
                &[a, b, c, rail, f, g, h] => {
                    let (x1, y1, x2, y2) = (fit.x(a), fit.y(b), fit.x(h), fit.y(g));
                    let (u, v, y) = (fit.x(c), fit.x(f), fit.y(rail));
                    (
                        format!("M{x1} {y1} H{u} V{y} H{v} V{y2} H{x2}"),
                        (x1 + x2) / 2.,
                        y,
                        " (return)",
                        "",
                    )
                }
                &[a, b, _, _, c, d] if edge["part"] == "out" => {
                    let stub = |points: Vec<f64>| -> Result<String, String> {
                        let &[x, y, _, _, u, v] = points.as_slice() else {
                            return Err("invalid stub".into());
                        };
                        Ok(format!(
                            "M{} {} Q{} {} {} {}",
                            fit.x(x),
                            fit.y(y),
                            fit.x(u),
                            fit.y(y),
                            fit.x(u),
                            fit.y(v)
                        ))
                    };
                    let other = stubs.get(id).ok_or("missing return")?;
                    (
                        format!("{} {}", stub(coords(path))?, stub(coords(other))?),
                        fit.x((a + c) / 2.),
                        fit.y((b + d) / 2.),
                        " (overflow)",
                        r#" stroke-dasharray="5 3""#,
                    )
                }
                _ => return Err("invalid flow path".into()),
            };
            let width = number(edge, "width")? * fit.sy;
            let shape = ir::Shape::Rect {
                x: x - width / 2.,
                y: y - width / 2.,
                width,
                height: width,
            };
            let (source, target) = (text(edge, "source")?, text(edge, "target")?);
            // An ID that only repeats the two ends adds nothing to read.
            let endpoints = serde_json::to_string(&[source, target]).map_err(|e| e.to_string())?;
            let named = if id == endpoints {
                String::new()
            } else {
                format!("{id} · ")
            };
            let label = format!("{named}{source} → {target}{kind}");
            let key = format!("link:{id}");
            let rule = look.rule(
                Datum {
                    id: &key,
                    index: drawing.rows.len(),
                    value: edge["value"].as_f64(),
                    x: None,
                    y: None,
                    category: Some("link"),
                },
                MarkKind::Line,
                0.,
            );
            let color = rule
                .stroke
                .unwrap_or(look.series(text(edge, "source")?, true, "#829da1"));
            let opacity = rule.opacity.unwrap_or(1.)
                * rule
                    .stroke_opacity
                    .unwrap_or(if look.theme.is_some() { 0.45 } else { 1. });
            drawing.push(
                key,
                [json!(label),edge["value"].clone()],
                shape,
                json!({"kind":"link","link":relation(edge)}),
                || format!(r##"path d="{route}" stroke-linejoin="round"{extra} fill="none" stroke="{color}" stroke-opacity="{opacity}" stroke-width="{width}""##)
            );
        } else if let Some(svg) = &mut drawing.svg {
            let transform = edge["transform"]
                .as_str()
                .map(str::to_owned)
                .unwrap_or_else(|| fit.matrix());
            let style = if edge["shape"] == "ribbon" {
                let fill = look.series(text(edge, "source")?, true, "#c5d9d6");
                let alpha = if look.theme.is_some() { 0.4 } else { 1. };
                format!(r#"fill="{fill}" fill-opacity="{alpha}""#)
            } else {
                let color = look.edge();
                let stroke = sizes::STROKE.fit(fit.short, 2.).size;
                format!(
                    r##"fill="none" stroke="{color}" stroke-width="{stroke}" vector-effect="non-scaling-stroke""##
                )
            };
            let label = format!(
                "{} → {}, {}",
                text(edge, "source")?,
                text(edge, "target")?,
                edge["value"]
            );
            write!(svg,r#"<path data-edge-id="{}" role="img" aria-label="{}" d="{}" transform="{}" {style}/>"#,xml(id),xml(&label),xml(path),xml(&transform)).unwrap();
        }
    }
    Ok(())
}

pub fn render(input: &[u8], output: Output) -> Result<Vec<u8>, String> {
    if input.len() > MAX_INPUT_BYTES {
        return Err("inputTooLarge".into());
    }
    if let Output::Page(_, limit) = output {
        ir::validate_page(limit)?;
    }
    let semiotic_chart_core::object::Object(req): semiotic_chart_core::object::Object<Source> =
        serde_json::from_slice(input).map_err(|e| e.to_string())?;
    let (component, default_title) = match req.kind.as_str() {
        "tree" | "cluster" => ("tree", "Tree"),
        "circlepack" => ("circlepack", "Circle pack"),
        "orbit" => ("orbit", "Orbit"),
        "treemap" => ("treemap", "Leaf weight"),
        "chord" => ("chord", "Chord"),
        "sankey" => ("sankey", "Sankey"),
        "force" => ("force", "force"),
        "arc" => ("arc", "Arc diagram"),
        "radial" => ("radial", "Radial network"),
        "process" => ("process", "process"),
        _ => return Err("unsupported network snapshot".into()),
    };
    let hierarchy = matches!(component, "tree" | "circlepack" | "orbit" | "treemap");
    let headless = matches!(component, "force" | "arc" | "radial" | "process");
    if req.directed && !matches!(component, "force" | "arc" | "radial") {
        return Err("directed requires a force, radial or arc network".into());
    }
    if req.node_labels && !matches!(component, "force" | "arc" | "radial") {
        return Err("nodeLabels requires a force, radial or arc network".into());
    }
    if component == "force" && req.plot.is_some() {
        return Err("layout coordinates use the solver's own dimensions".into());
    }
    let title = req.title.as_deref().unwrap_or(default_title);
    if title.trim().is_empty()
        || title.len() > 512
        || title
            .chars()
            .any(|c| c.is_control() || matches!(c, '\u{fffe}' | '\u{ffff}'))
    {
        return Err("invalid title".into());
    }
    let mut request = json!({"kind":req.kind});
    let circular = req.routing.is_some();
    if let Some(routing) = req.routing {
        if component != "sankey" {
            return Err("routing requires Sankey".into());
        }
        request["kind"] = json!("circular");
        request["routing"] = routing;
    }
    if let Some(mut tiling) = req.tiling {
        let (width, height) = req
            .plot
            .as_ref()
            .map_or((600., 400.), |p| (p.width, p.height));
        if component != "treemap"
            || !tiling.is_object()
            || tiling.get("viewport").is_some()
            || !(1.0..=4096.).contains(&width)
            || !(1.0..=4096.).contains(&height)
        {
            return Err("adaptive treemap takes its viewport from plot (1..4096)".into());
        }
        tiling["viewport"] = json!({"width":width.round() as u32,"height":height.round() as u32});
        request["tiling"] = tiling;
        if let Some(intent) = req.intent {
            request["intent"] = intent;
        }
        if let Some(goals) = req.goals {
            request["goals"] = goals;
        }
    } else if req.intent.is_some() || req.goals.is_some() {
        return Err("snapshot intent and goals require adaptive treemap tiling".into());
    }
    request["nodes"] = Value::Array(req.nodes);
    if let Some(edges) = req.edges {
        request["edges"] = Value::Array(edges);
    }
    // The solver rejects control characters, but XML 1.0 also excludes
    // the two noncharacters U+FFFE and U+FFFF from text and attributes.
    let source = request.to_string();
    if source.contains(['\u{fffe}', '\u{ffff}']) {
        return Err("invalid XML character".into());
    }
    let report = author_json(source.as_bytes())?;
    let selected = report["ranking"]["selected"]
        .as_u64()
        .ok_or("missing selected layout")? as usize;
    let scene = &report["candidates"][selected]["scene"];
    let nodes = scene["nodes"].as_array().ok_or("missing network nodes")?;
    let edges = scene["edges"].as_array().ok_or("missing network edges")?;
    // A hierarchy's generated connectors are never source transfers.
    let look = Appearance::new(req.theme, req.rules, nodes)?;
    let index = Index::new(nodes, if hierarchy { &[] } else { edges })?;
    let (w, h) = (number(scene, "width")?, number(scene, "height")?);
    let plot = req.plot.unwrap_or(Plot {
        width: w,
        height: h,
    });
    let (width, height) = (plot.width, plot.height);
    if !(1.0..=8192.).contains(&width)
        || !(1.0..=8192.).contains(&height)
        || width * height > 16_777_216.
    {
        return Err("invalid plot size".into());
    }
    let mut fit = Fit::new(
        w,
        h,
        &plot,
        matches!(
            component,
            "circlepack" | "orbit" | "chord" | "arc" | "radial"
        ),
    );
    if req.directed && component == "force" && nodes.len() > 1 {
        let (mut left, mut top, mut right, mut bottom) = (
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        );
        for node in nodes {
            let (x, y) = (number(node, "x")?, number(node, "y")?);
            left = left.min(x);
            right = right.max(x);
            top = top.min(y);
            bottom = bottom.max(y);
        }
        let scale = 0.78 * (width / (right - left).max(1.)).min(height / (bottom - top).max(1.));
        fit.sx = scale;
        fit.sy = scale;
        fit.dx = (width - (left + right) * scale) / 2.;
        fit.dy = (height - (top + bottom) * scale) / 2.;
    }
    let (left, top, outer_width, outer_height) = if component == "process" {
        let label = nodes
            .iter()
            .filter_map(|n| n["label"].as_str())
            .map(|s| s.chars().count())
            .max()
            .unwrap_or(0);
        let left = (label as f64 * 8. + 14.).max(48.);
        (left, 6., width + left + 44., height + 30.)
    } else {
        (0., 0., width, height)
    };
    let x0 = 0. - left;
    let y0 = 0. - top;
    let svg = (!matches!(output, Output::Page(..))).then(|| {
        format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" role="group" aria-label="{}" width="{outer_width}" height="{outer_height}" viewBox="{x0} {y0} {outer_width} {outer_height}">"#,
            xml(title)
        )
    });
    let mut drawing = Drawing {
        svg,
        rows: Vec::with_capacity(nodes.len()),
        details: Vec::with_capacity(nodes.len()),
    };
    if let Some(svg) = &mut drawing.svg {
        if let Some(bg) = look
            .theme
            .as_ref()
            .and_then(|t| t.colors.background.as_ref().map(|bg| bg.attr(t.paint)))
        {
            let position = if component == "process" {
                format!(r#" x="{x0}" y="{y0}""#)
            } else {
                String::new()
            };
            write!(
                svg,
                r#"<rect{position} width="{outer_width}" height="{outer_height}" fill="{}"/>"#,
                bg
            )
            .unwrap()
        }
        let edge = look.edge();
        for guide in scene["guides"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|g| g["kind"] == "ring")
        {
            write!(svg,r##"<circle cx="{}" cy="{}" r="{}" fill="none" stroke="{edge}" stroke-width="{}"/>"##,
            fit.x(number(guide,"x")?),fit.y(number(guide,"y")?),number(guide,"r")?*fit.sx,sizes::STROKE.fit(fit.short,2.).size).unwrap();
        }
    }
    let mut leaf_indices = HashMap::new();
    if let Some(order) = report["tilingReport"]["sourceOrder"].as_array() {
        for id in order.iter().filter_map(Value::as_str) {
            if !index.children.contains_key(id) {
                leaf_indices.insert(id, leaf_indices.len());
            }
        }
    }
    let ordinary = if component == "process" {
        process::draw(&mut drawing, scene, &plot, &look, &index)?;
        &[][..]
    } else {
        if req.directed {
            if let Some(svg) = &mut drawing.svg {
                directed::draw(svg, component, nodes, edges, &fit, height, &look)?;
            }
        } else {
            paint_edges(&mut drawing, component, &fit, edges, &look)?;
        }
        nodes.as_slice()
    };
    let mut labels: Vec<(f64, f64, f64)> = Vec::new();
    for node in ordinary {
        let id = text(node, "id")?;
        let parent = index.children.contains_key(id);
        if component == "treemap" && parent {
            continue;
        }
        let key = if component == "sankey" {
            format!("node:{id}")
        } else {
            id.to_owned()
        };
        let (x, y) = (fit.x(number(node, "x")?), fit.y(number(node, "y")?));
        let cells = if headless {
            [json!(x), json!(y)]
        } else {
            [
                json!(node["label"].as_str().unwrap_or(id)),
                node["value"].clone(),
            ]
        };
        let details = index.node(id, hierarchy);
        let anchor = ir::Shape::Point { x, y, radius: 0. };
        let category = match component {
            "sankey" => Some("node"),
            "chord" => Some(id),
            _ => node["parent"].as_str(),
        };
        let point = matches!(component, "tree" | "orbit" | "force" | "arc" | "radial");
        let mut rule = look.rule(
            Datum {
                id: &key,
                category,
                value: node["value"].as_f64(),
                index: leaf_indices.get(id).copied().unwrap_or(drawing.rows.len()),
                x: None,
                y: None,
            },
            if point {
                MarkKind::Point
            } else {
                MarkKind::Fill
            },
            fit.marker(node["r"].as_f64().unwrap_or(0.)),
        );
        rule.fill.get_or_insert_with(|| {
            if component == "circlepack" && parent {
                look.theme
                    .as_ref()
                    .map(|t| t.colors.grid.attr(t.paint))
                    .unwrap_or_else(|| "#c5d9d6".into())
            } else {
                look.series(id, matches!(component, "sankey" | "chord"), "#267582")
            }
        });
        let mut attrs = String::new();
        rule.attrs(&mut attrs).unwrap();
        match text(node, "shape")? {
            "rect" => {
                let rect = fit.rect(node)?;
                if let (Some(t), ir::Shape::Rect { width, height, .. }) = (&look.theme, rect) {
                    let radius = t.marks.bar.corner_radius.min(width / 2.).min(height / 2.);
                    if radius > 0. {
                        write!(attrs, r#" rx="{radius}""#).unwrap();
                    }
                }
                drawing.push(
                    key,
                    cells,
                    if headless { anchor } else { rect },
                    details,
                    || rect_element(rect, &attrs),
                );
            }
            "arc" => {
                let path = text(node, "path")?;
                drawing.push(
                    key,
                    cells,
                    ir::Shape::Point {
                        x,
                        y,
                        radius: fit.marker(7.5),
                    },
                    details,
                    || {
                        format!(
                            r##"path d="{}" transform="{}"{attrs}"##,
                            xml(path),
                            fit.matrix()
                        )
                    },
                );
            }
            "circle" => {
                let r = number(node, "r")?;
                let radius = if matches!(component, "circlepack" | "chord") {
                    r * fit.sx
                } else {
                    fit.marker(r)
                };
                let drawn = rule.radius.unwrap_or(radius);
                if req.node_labels {
                    if let Some(svg) = &mut drawing.svg {
                        let name = node["label"].as_str().unwrap_or(id);
                        let half = name.chars().count() as f64 * 4.;
                        let baseline = if y >= height / 2. {
                            y + drawn + 15.
                        } else {
                            y - drawn - 5.
                        };
                        if x >= half
                            && x + half <= width
                            && baseline >= 12.
                            && baseline + 3. <= height
                            && !labels.iter().any(|&(u, v, w)| {
                                (x - u).abs() < half + w + 4. && (baseline - v).abs() < 16.
                            })
                        {
                            labels.push((x, baseline, half));
                            let ink = look
                                .theme
                                .as_ref()
                                .map(|t| t.colors.text.attr(t.paint))
                                .unwrap_or_else(|| "#182831".into());
                            write!(svg,r#"<text aria-hidden="true" text-anchor="middle" x="{x}" y="{baseline}" font-family="sans-serif" font-size="12" fill="{ink}">{}</text>"#,xml(name)).unwrap();
                        }
                    }
                }
                drawing.push(
                    key,
                    cells,
                    if headless {
                        anchor
                    } else {
                        ir::Shape::Point { x, y, radius }
                    },
                    details,
                    || format!(r#"circle cx="{x}" cy="{y}" r="{drawn}"{attrs}"#),
                );
            }
            _ => return Err("unrecognized node geometry".into()),
        }
    }
    if let Some(svg) = &mut drawing.svg {
        svg.push_str("</svg>");
    }
    if matches!(output, Output::Svg) {
        return Ok(drawing.svg.unwrap().into_bytes());
    }
    // Keep SVG navigation in the plan's traversal, readings in source order.
    if !leaf_indices.is_empty() {
        let mut pairs = drawing
            .rows
            .into_iter()
            .zip(drawing.details)
            .collect::<Vec<_>>();
        pairs.sort_by_key(|(row, _)| leaf_indices[row.id.as_str()]);
        (drawing.rows, drawing.details) = pairs.into_iter().unzip();
    }
    let (offset, limit) = if let Output::Page(start, len) = output {
        (start, len)
    } else {
        (0, ir::DEFAULT_PAGE)
    };
    let (scope, labels) = match component {
        "treemap" => ("hierarchy leaves", ["Node", "Leaf weight"]),
        "sankey" => (
            if circular {
                "flows and returns"
            } else {
                "forward flows"
            },
            ["Mark", "Value"],
        ),
        "force" | "arc" | "radial" | "process" => ("node anchors", ["Layout X", "Layout Y"]),
        _ => ("node anchors", ["Node", "Value"]),
    };
    let mut page = ir::inspect(
        ir::Descriptor {
            component,
            frame_type: "network",
            title,
            labels,
            dimensions: [width, height],
            plot: ir::Rect {
                x: 0.,
                y: 0.,
                width,
                height,
            },
            revision: Some(0),
            line_paths: 0,
            domains: [None, None],
        },
        drawing.rows,
        offset,
        limit,
    )?;
    for row in &mut page.table.rows {
        row.details = Some(drawing.details[row.row_index].take());
    }
    let mut page = json!(page);
    let evidence = &mut page["evidence"];
    evidence["scope"] = json!(scope);
    evidence["basis"] = json!(if component == "treemap" {
        "projection"
    } else {
        "layout"
    });
    if component == "treemap" {
        evidence["measure"] = json!({"id":"leaf-value","label":"Leaf weight","scope":scope,"origin":"network-report"});
    }
    if component == "tree" {
        evidence["layout"] = json!(req.kind);
    }
    let mut result = if let Some(svg) = drawing.svg {
        let mut frame = json!({"evidence": page["evidence"]});
        frame["semanticScene"] = page;
        frame["svg"] = Value::String(svg);
        frame
    } else {
        page
    };
    if let Some(tiling) = report.get("tilingReport") {
        result["tilingReport"] = tiling.clone();
        result["tilingReport"]["displayPlot"] = json!({"width":width,"height":height});
        if let Some(intent) = report.get("intent") {
            result["intent"] = intent.clone();
        }
    }
    let bytes = serde_json::to_vec(&result).map_err(|e| e.to_string())?;
    if bytes.len() > MAX_OUTPUT_BYTES {
        return Err("outputTooLarge".into());
    }
    Ok(bytes)
}

mod directed {
    //! Terminal arrows on fitted nodes. Keep the same routing in network-placement.mjs.
    use super::*;

    pub(super) fn draw(
        svg: &mut String,
        kind: &str,
        nodes: &[Value],
        edges: &[Value],
        fit: &Fit,
        height: f64,
        look: &Appearance,
    ) -> Result<(), String> {
        let mut positions = HashMap::new();
        for n in nodes {
            let id = text(n, "id")?;
            let radius = fit.marker(number(n, "r")?);
            let rule = look.rule(
                Datum {
                    id,
                    index: look.places[id],
                    value: n["value"].as_f64(),
                    category: Some("node"),
                    x: None,
                    y: None,
                },
                MarkKind::Point,
                radius,
            );
            positions.insert(
                id,
                (
                    fit.x(number(n, "x")?),
                    fit.y(number(n, "y")?),
                    rule.radius.unwrap_or(radius),
                ),
            );
        }
        let mut counts = HashMap::new();
        let mut routes = Vec::with_capacity(edges.len());
        for e in edges {
            let (a, b) = (text(e, "source")?, text(e, "target")?);
            let key = (a.min(b), a.max(b));
            let count = counts.entry(key).or_insert(0);
            routes.push((e, a, b, key, *count));
            *count += 1;
        }
        let color = look.edge();
        for (e, a, b, key, i) in routes {
            let count = counts[&key];
            let (x, y, _) = positions[a];
            let (u, v, radius) = positions[b];
            let (dx, dy) = (u - x, v - y);
            let d = dx.hypot(dy);
            let mut path = format!("M{x},{y}");
            let (ax, ay) = if d == 0. {
                let r = (radius + 6.).max(15.) + 7. * i as f64;
                let sign = if y < height / 2. { 1. } else { -1. };
                let at = |j: f64| {
                    let t = std::f64::consts::PI * j / 16.;
                    (x + r * t.sin(), y + sign * r * (1. - t.cos()))
                };
                for j in 1..=32 {
                    let (p, q) = at(j as f64);
                    write!(path, " L{p},{q}").unwrap();
                }
                at(31.)
            } else if kind == "arc" || count > 1 {
                let bend = (i as f64 - (count - 1) as f64 / 2.)
                    * 32.
                    * if dx < 0. || dx == 0. && dy < 0. {
                        -1.
                    } else {
                        1.
                    };
                let mid = (y + v) / 2.;
                let lift = if kind != "arc" {
                    0.
                } else if dx > 0. {
                    -(d * 0.55).min(1.8 * mid)
                } else {
                    (d * 0.55).min(1.8 * (height - mid))
                };
                let (cx, cy) = ((x + u) / 2. - dy / d * bend, mid + dx / d * bend + lift);
                write!(path, " Q{cx},{cy} {u},{v}").unwrap();
                (cx, cy)
            } else {
                write!(path, " L{u},{v}").unwrap();
                (x, y)
            };
            let value = number(e, "value")?;
            let width = (1.5 * value.abs().sqrt()).clamp(1.5, 10.);
            let size = (width * 3.6).max(10.);
            let (sin, cos) = (v - ay).atan2(u - ax).sin_cos();
            let head = |back: f64, side: f64| {
                format!(
                    "{},{}",
                    u - back * cos - side * sin,
                    v - back * sin + side * cos
                )
            };
            let tip = head(radius, 0.);
            let left = head(radius + size, size * 0.5);
            let right = head(radius + size, -size * 0.5);
            let id = xml(text(e, "id")?);
            let label = xml(&format!("{a} → {b}, {value}"));
            write!(svg,r#"<path data-edge-id="{id}" role="img" aria-label="{label}" d="{path}" fill="none" stroke="{color}" stroke-width="{width}"/><path data-arrow-for="{id}" aria-hidden="true" d="M{tip} L{left} {right} Z" fill="{color}"/>"#).unwrap();
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn frame(source: &Value) -> Value {
        let bytes = source.to_string();
        let evidence = render(bytes.as_bytes(), Output::Evidence).unwrap();
        let frame: Value = serde_json::from_slice(&evidence).unwrap();
        let svg = render(bytes.as_bytes(), Output::Svg).unwrap();
        assert_eq!(frame["svg"], String::from_utf8(svg).unwrap());
        assert_eq!(frame["evidence"], frame["semanticScene"]["evidence"]);
        frame
    }

    #[test]
    fn leaf_identity_and_ancestry_survive_a_different_layout() {
        let mut source = json!({"title":"Parks & <arts>", "kind":"tree", "nodes":[
            {"id":"all"},{"id":"west","parent":"all"},
            {"id":"a&b","parent":"west","value":3,"label":"Store"},
            {"id":"east","parent":"all","label":"Store","value":7}
        ]});
        for kind in ["tree", "cluster", "orbit", "circlepack", "treemap"] {
            source["kind"] = json!(kind);
            let result = frame(&source);
            let rows = result["semanticScene"]["table"]["rows"].as_array().unwrap();
            assert_eq!(rows.len(), if kind == "treemap" { 2 } else { 4 });
            let leaf = rows.iter().find(|row| row["id"] == "a&b").unwrap();
            assert_eq!(
                leaf["details"]["relationships"]["ancestors"],
                json!(["all", "west"])
            );
            assert_eq!(leaf["cells"], json!(["Store", 3]));
            let svg = result["svg"].as_str().unwrap();
            assert!(svg.contains("Parks &amp; &lt;arts&gt;") && svg.contains("Store (a&amp;b)"));
            let slice = render(
                source.to_string().as_bytes(),
                Output::Page(leaf["rowIndex"].as_u64().unwrap() as usize, 1),
            )
            .unwrap();
            assert_eq!(
                serde_json::from_slice::<Value>(&slice).unwrap()["table"]["rows"][0],
                *leaf
            );
        }
    }

    #[test]
    fn a_self_loop_is_counted_once_and_parallel_edges_stay_distinct() {
        let result = frame(
            &json!({"kind":"chord","nodes":[{"id":"a"},{"id":"b"}],"edges":[
            {"id":"aa","source":"a","target":"a","value":2},
            {"id":"ab","source":"a","target":"b","value":4},
            {"id":"again","source":"a","target":"b","value":7}]}),
        );
        let rows = result["semanticScene"]["table"]["rows"].as_array().unwrap();
        for row in rows {
            let links = row["details"]["relationships"]["links"].as_array().unwrap();
            let mut ids = links
                .iter()
                .map(|e| e["id"].as_str().unwrap())
                .collect::<Vec<_>>();
            ids.sort();
            assert_eq!(
                ids,
                if row["id"] == "a" {
                    vec!["aa", "ab", "again"]
                } else {
                    vec!["ab", "again"]
                }
            );
        }
    }

    #[test]
    fn arc_and_radial_labels_and_links_follow_the_fitted_layout() {
        for kind in ["arc", "radial"] {
            let request = json!({"kind":kind, "nodeLabels":true, "plot":{"width":360,"height":320},
              "nodes":[{"id":"A&B"},{"id":"B"},{"id":"C"}],
              "edges":[{"id":"ab","source":"A&B","target":"B","value":7}]});
            let drawn = frame(&request);
            let svg = drawn["svg"].as_str().unwrap();
            assert!(svg.contains(">A&amp;B</text>"));
            assert!(svg.contains(r#"data-edge-id="ab""#));
            assert_eq!(svg.contains(" Q"), kind == "arc");
            assert_eq!(drawn["evidence"]["component"], kind);
            let table = &drawn["semanticScene"]["table"];
            assert_eq!(table["columns"], json!(["Layout X", "Layout Y"]));
            let rows = table["rows"].as_array().unwrap();
            assert_eq!(rows.len(), 3);
            let row = rows.iter().find(|row| row["id"] == "A&B").unwrap();
            assert_eq!(row["details"]["relationships"]["links"], request["edges"]);
            let page = render(request.to_string().as_bytes(), Output::Page(1, 1)).unwrap();
            assert_eq!(
                serde_json::from_slice::<Value>(&page).unwrap()["table"]["rows"][0],
                rows[1]
            );
            for row in rows {
                let x = row["cells"][0].as_f64().unwrap();
                let y = row["cells"][1].as_f64().unwrap();
                assert!((0.0..=360.).contains(&x) && (0.0..=320.).contains(&y));
                if kind == "radial" {
                    // Each source coordinate is rounded to .001, then fitted at 0.6.
                    let tolerance = 0.0005_f64.hypot(0.0005) * 0.6;
                    assert!(((x - 180.).hypot(y - 160.) - 100.8).abs() <= tolerance);
                }
            }
        }
    }

    #[test]
    fn require_authored_data_and_a_bounded_valid_snapshot() {
        for bad in [
            json!({"kind":"rank","nodes":[]}),
            json!({"kind":"tree","nodes":[{"id":"unknown","parent":"none"}]}),
            json!({"kind":"tree","nodes":[{"id":"root","path":"custom"}]}),
            json!({"kind":"tree","nodes":[{"id":"\u{ffff}"}]}),
            json!({"kind":"tree","nodes":[{"id":"root"}],"plot":{"width":8192,"height":8192}}),
        ] {
            assert!(render(bad.to_string().as_bytes(), Output::Evidence).is_err());
        }
        assert!(render(&vec![0; MAX_INPUT_BYTES + 1], Output::Svg).is_err());
        assert!(render(b"{}", Output::Page(0, 513)).is_err());
    }
}
