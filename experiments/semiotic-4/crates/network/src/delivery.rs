//! Snapshot delivery uses the selected author scene. Never accept caller-supplied
//! paths, transforms, candidates or geometry as evidence of a solved network.
use crate::{author::author_json, MAX_INPUT_BYTES};
use semiotic_chart_core::theme::{
    self, default_theme, DataState, Datum, MarkKind, Painted, ResolvedTheme, StyleRules,
};
use semiotic_chart_core::{semantic as ir, theme::sizes, xml, MAX_OUTPUT_BYTES};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fmt::Write;

mod labels {
    //! Place direct labels after all marks. Mirror network-labels.mjs so crowded
    //! charts omit the same labels without removing any semantic observations.
    use super::{ir, xml, Appearance, Index, Plot};
    use semiotic_chart_core::theme::Color;
    use std::fmt::Write;

    #[derive(Clone, Copy)]
    struct Bounds {
        x: f64,
        y: f64,
        w: f64,
        h: f64,
    }

    // Same 12px sans-serif envelope as nodeLabelWidth in network-labels.mjs.
    fn label_width(name: &str, leaf: bool) -> f64 {
        name.chars()
            .map(|c| match c {
                'M' | 'W' | '@' | '%' => 12.,
                c if leaf && c.is_ascii() => 7.,
                'A'..='Z' | 'm' | 'w' | '&' => 10.,
                c if c.is_ascii() => 8.,
                _ => 16.,
            })
            .sum()
    }

    pub(super) fn leaf(svg: &mut String, shape: ir::Shape, name: &str, fill: &str) {
        let ir::Shape::Rect {
            x,
            y,
            width,
            height,
        } = shape
        else {
            return;
        };
        if width < label_width(name, true) + 8. || height < 20. {
            return;
        }
        let ink = if Color::parse(fill).is_some_and(|c| !c.is_dark()) {
            "#000000"
        } else {
            "#ffffff"
        };
        write!(svg, r#"<text aria-hidden="true" pointer-events="none" text-anchor="middle" dominant-baseline="middle" x="{}" y="{}" font-family="sans-serif" font-size="12" fill="{ink}">{}</text>"#, x + width / 2., y + height / 2., xml(name)).unwrap();
    }

    pub(super) fn draw(
        svg: &mut String,
        rows: &[ir::Observation<String>],
        component: &str,
        plot: &Plot,
        index: &Index,
        look: &Appearance,
    ) {
        let nodes = rows
            .iter()
            .filter_map(|row| {
                if component == "sankey" && row.id.starts_with("link:") {
                    return None;
                }
                let bounds = match row.shape? {
                    ir::Shape::Rect {
                        x,
                        y,
                        width,
                        height,
                    } => Bounds {
                        x: x + width / 2.,
                        y: y + height / 2.,
                        w: width / 2.,
                        h: height / 2.,
                    },
                    ir::Shape::Point { x, y, radius } => Bounds {
                        x,
                        y,
                        w: radius,
                        h: radius,
                    },
                };
                Some((row, bounds))
            })
            .collect::<Vec<_>>();
        let inside = component == "circlepack";
        let mut occupied: Vec<Bounds> = if inside {
            vec![]
        } else {
            nodes.iter().map(|n| n.1).collect()
        };
        let (ink, halo) = look
            .theme
            .as_ref()
            .map(|t| (t.colors.text.attr(t.paint), t.colors.surface.attr(t.paint)))
            .unwrap_or_else(|| ("#182831".into(), "#ffffff".into()));
        for (row, Bounds { x, y, w, h }) in nodes {
            let name = row.cells[0].as_str().unwrap_or(&row.id);
            let half = label_width(name, false) / 2.;
            if component == "circlepack"
                && (index.children.contains_key(row.id.as_str()) || (half + 3.).hypot(9.) > w)
            {
                continue;
            }
            let dx = (half + w + 5.) * if x > plot.width / 2. { -1. } else { 1. };
            let dy = (h + 12.) * if y < plot.height / 2. { 1. } else { -1. };
            let sides = [(x + dx, y), (x - dx, y)];
            let ends = [(x, y + dy), (x, y - dy)];
            let candidates = if w > h || component == "tree" {
                [ends, sides]
            } else {
                [sides, ends]
            };
            let preferred = match component {
                "circlepack" => Some((x, y)),
                "chord" => {
                    let a = (y - plot.height / 2.).atan2(x - plot.width / 2.);
                    let outer = 165. * (plot.width / 600.).min(plot.height / 400.);
                    Some((
                        plot.width / 2. + (outer + half + 6.) * a.cos(),
                        plot.height / 2. + (outer + 18.) * a.sin(),
                    ))
                }
                _ => None,
            };
            let choices =
                preferred
                    .into_iter()
                    .chain(
                        candidates
                            .into_iter()
                            .flatten()
                            .take(if inside { 0 } else { 4 }),
                    );
            for (u, v) in choices {
                if u < half + 2. || u + half + 2. > plot.width || v < 9. || v + 9. > plot.height {
                    continue;
                }
                if occupied
                    .iter()
                    .any(|b| (u - b.x).abs() < half + b.w + 3. && (v - b.y).abs() < 10. + b.h)
                {
                    continue;
                }
                occupied.push(Bounds {
                    x: u,
                    y: v,
                    w: half,
                    h: 7.,
                });
                write!(svg, r#"<text aria-hidden="true" pointer-events="none" text-anchor="middle" dominant-baseline="middle" x="{u}" y="{v}" font-family="sans-serif" font-size="12" paint-order="stroke" stroke-linejoin="round" stroke-width="3" stroke="{halo}" fill="{ink}">{}</text>"#,xml(name)).unwrap();
                break;
            }
        }
    }
}
mod flow {
    //! A flow may borrow endpoint paint. Its own identity, state and measured
    //! width still belong to the transfer.
    use super::{text, Appearance, DataState, Datum, MarkKind, Painted};
    use serde_json::Value;
    use std::collections::HashMap;
    use std::fmt::Write;

    pub(super) struct Styles {
        pub by_target: bool,
        pub colors: HashMap<String, String>,
        nodes: HashMap<String, (String, Painted)>,
    }

    impl Styles {
        pub fn new(
            component: &str,
            color: &str,
            given: Option<&Value>,
            look: &Appearance,
            nodes: &[Value],
            edges: &[Value],
        ) -> Result<Self, String> {
            let mut styles = Self {
                by_target: color == "target",
                colors: HashMap::new(),
                nodes: HashMap::new(),
            };
            let none = serde_json::json!("none");
            let Some(given) = given.or_else(|| (color == "gradient").then_some(&none)) else {
                return Ok(styles);
            };
            let error = "edgeStyleBy requires Sankey endpoints none, source, target or either";
            if component != "sankey" {
                return Err(error.into());
            }
            let valid =
                |v: &Value| matches!(v.as_str(), Some("none" | "source" | "target" | "either"));
            if !valid(given)
                && !given.as_object().is_some_and(|options| {
                    options.iter().all(|(state, by)| {
                        matches!(state.as_str(), "pending" | "projected") && valid(by)
                    })
                })
            {
                return Err(error.into());
            }
            // The two overflow stubs occupy one row before the node rows.
            let offset = edges.iter().filter(|edge| edge["part"] != "in").count();
            for (i, node) in nodes.iter().enumerate() {
                let id = text(node, "id")?;
                let mut style = look.rule(
                    Datum {
                        id: &format!("node:{id}"),
                        category: Some("node"),
                        index: offset + i,
                        value: node["value"].as_f64(),
                        x: None,
                        y: None,
                    },
                    MarkKind::Fill,
                    0.,
                );
                if color == "gradient" {
                    let fill = style
                        .fill
                        .clone()
                        .unwrap_or_else(|| look.series(id, true, "#267582"));
                    styles.colors.insert(
                        id.into(),
                        if fill == "none" {
                            "transparent".into()
                        } else {
                            fill
                        },
                    );
                }
                if style.state == DataState::Settled {
                    continue;
                }
                let by = given
                    .as_str()
                    .or_else(|| given[style.state.as_str()].as_str());
                if let Some(end @ ("source" | "target" | "either")) = by {
                    style
                        .fill
                        .get_or_insert_with(|| look.series(id, true, "#267582"));
                    styles.nodes.insert(id.into(), (end.into(), style));
                }
            }
            Ok(styles)
        }

        pub fn endpoint(&self, source: &str, target: &str) -> Option<&Painted> {
            [(source, "source"), (target, "target")]
                .into_iter()
                .find_map(|(id, end)| {
                    let (by, paint) = self.nodes.get(id)?;
                    (by == end || by == "either").then_some(paint)
                })
        }
    }

    pub(super) struct Band<'a> {
        pub index: usize,
        pub route: &'a str,
        pub width: f64,
        pub opacity: f64,
        pub color: &'a str,
    }

    impl Band<'_> {
        // Horizontal paths have zero bounding-box height. Use user space for
        // masks so straight bands and curved returns share the same treatment.
        fn mask(&self, svg: &mut String, name: &str, fill: &str, inner: &str) -> String {
            let id = format!("flow-{name}-{}", self.index);
            let route = self.route;
            let width = self.width;
            write!(svg, r#"<defs><mask id="{id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%"><path d="{route}" stroke="{fill}" fill="none" stroke-linejoin="round" stroke-width="{width}"/>{inner}</mask></defs>"#).unwrap();
            format!(r#" mask="url(#{id})""#)
        }

        pub fn fade(&self, svg: &mut String, ink: &str) -> String {
            self.mask(svg, "fade", ink, "")
        }

        pub fn outline(&self, svg: &mut String, style: &Painted, fade: &str) -> String {
            let Some(mut stroke) = style.stroke.as_deref() else {
                return String::new();
            };
            if style.stroke_from_mark {
                stroke = self.color;
            }
            let border = style.stroke_width.unwrap_or(1.);
            if stroke == "none" || border <= 0. {
                return String::new();
            }
            let route = self.route;
            let width = self.width;
            let inner = width - 2. * border;
            let mask = if inner > 0. {
                let cut = format!(
                    r#"<path d="{route}" fill="none" stroke="black" stroke-linejoin="round" stroke-width="{inner}"/>"#
                );
                self.mask(svg, "rim", "white", &cut)
            } else {
                String::new()
            };
            let opacity = self.opacity * style.stroke_opacity.unwrap_or(1.);
            let dash = style
                .dash
                .as_ref()
                .map(|d| format!(r#" stroke-dasharray="{d}""#))
                .unwrap_or_default();
            format!(
                r#"<g aria-hidden="true" pointer-events="none"{fade}><path d="{route}" fill="none" stroke="{stroke}" stroke-linejoin="round" stroke-width="{width}" stroke-opacity="{opacity}"{dash}{mask}/></g>"#
            )
        }
    }
}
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
    #[serde(default, rename = "colorByDepth")]
    color_by_depth: bool,
    #[serde(default, deserialize_with = "specified")]
    orientation: Option<Value>,
    #[serde(default, rename = "branchPlacement", deserialize_with = "specified")]
    branch_placement: Option<Value>,
    #[serde(default, rename = "edgeStyle", deserialize_with = "specified")]
    edge_style: Option<Value>,
    #[serde(default, rename = "edgeColorBy", deserialize_with = "specified")]
    edge_color_by: Option<Value>,
    #[serde(default, rename = "nodeAlign", deserialize_with = "specified")]
    node_align: Option<Value>,
    #[serde(default, deserialize_with = "specified")]
    taper: Option<Value>,
    #[serde(default, rename = "edgeStyleBy", deserialize_with = "specified")]
    edge_style_by: Option<Value>,
    #[serde(default, rename = "padAngle", deserialize_with = "specified")]
    pad_angle: Option<Value>,
    #[serde(default, rename = "groupWidth", deserialize_with = "specified")]
    group_width: Option<Value>,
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
            .map_err(|_| "invalidStyleRules")?
            .or_else(|| StyleRules::baseline(base));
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
        state: DataState,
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
                if state == DataState::Settled {
                    name
                } else {
                    format!("{name}, {}", state.as_str())
                }
            )
            .unwrap();
        }
        let mut details = Value::Object(Default::default());
        details["relationships"] = relation;
        if state != DataState::Settled {
            details["dataState"] = state.as_str().into();
        }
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
    vertical: bool,
    flows: &flow::Styles,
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
            let (source, target) = (text(edge, "source")?, text(edge, "target")?);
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
            let endpoint = flows
                .endpoint(source, target)
                .filter(|_| rule.state == DataState::Settled);
            // Project inherited bands into screen coordinates before painting.
            // An SVG transform would also turn the pattern and mask viewport.
            let transpose = vertical && endpoint.is_some();
            let point = |x: f64, y: f64| {
                if transpose {
                    format!("{y} {x}")
                } else {
                    format!("{x} {y}")
                }
            };
            let coords = |path: &str| {
                path.split_whitespace()
                    .filter_map(|s| s.parse::<f64>().ok())
                    .collect::<Vec<_>>()
            };
            let mut fade = None;
            let points = coords(path);
            let (route, x, y, kind) = match *points.as_slice() {
                [a, b, c, d] => {
                    let (x1, y1, x2, y2) = (fit.x(a), fit.y(b), fit.x(c), fit.y(d));
                    let x = (x1 + x2) / 2.;
                    (
                        format!(
                            "M{} C{} {} {}",
                            point(x1, y1),
                            point(x, y1),
                            point(x, y2),
                            point(x2, y2)
                        ),
                        x,
                        (y1 + y2) / 2.,
                        "",
                    )
                }
                [a, b, c, rail, f, g, h] => {
                    let (x1, y1, x2, y2) = (fit.x(a), fit.y(b), fit.x(h), fit.y(g));
                    let (u, v, y) = (fit.x(c), fit.x(f), fit.y(rail));
                    (
                        if transpose {
                            format!("M{y1} {x1} V{u} H{y} V{v} H{y2} V{x2}")
                        } else {
                            format!("M{x1} {y1} H{u} V{y} H{v} V{y2} H{x2}")
                        },
                        (x1 + x2) / 2.,
                        y,
                        " (return)",
                    )
                }
                [a, b, _, _, c, d] if edge["part"] == "out" => {
                    let stub = |points: Vec<f64>| -> Result<String, String> {
                        let &[x, y, _, _, u, v] = points.as_slice() else {
                            return Err("invalid stub".into());
                        };
                        Ok(format!(
                            "M{} Q{} {}",
                            point(fit.x(x), fit.y(y)),
                            point(fit.x(u), fit.y(y)),
                            point(fit.x(u), fit.y(v))
                        ))
                    };
                    let other = stubs.get(id).ok_or("missing return")?;
                    let incoming = coords(other);
                    let &[port, _, _, _, tip, _] = incoming.as_slice() else {
                        return Err("invalid return".into());
                    };
                    fade = Some((fit.x(tip), fit.x(port), fit.x(a), fit.x(c)));
                    (
                        format!("{} {}", stub(coords(path))?, stub(coords(other))?),
                        fit.x((a + c) / 2.),
                        fit.y((b + d) / 2.),
                        " (overflow)",
                    )
                }
                _ => return Err("invalid flow path".into()),
            };
            let (x, y) = if vertical { (y, x) } else { (x, y) };
            let transform = if vertical && !transpose {
                r#" transform="matrix(0 1 1 0 0 0)""#
            } else {
                ""
            };
            let width = number(edge, "width")? * fit.sy;
            let shape = ir::Shape::Rect {
                x: x - width / 2.,
                y: y - width / 2.,
                width,
                height: width,
            };
            // An ID that only repeats the two ends adds nothing to read.
            let endpoints = serde_json::to_string(&[source, target]).map_err(|e| e.to_string())?;
            let named = if id == endpoints {
                String::new()
            } else {
                format!("{id} · ")
            };
            let label = format!("{named}{source} → {target}{kind}");
            let color = rule.stroke.clone().unwrap_or_else(|| {
                endpoint
                    .and_then(|style| style.fill.clone())
                    .unwrap_or_else(|| {
                        look.series(
                            if flows.by_target { target } else { source },
                            true,
                            "#829da1",
                        )
                    })
            });
            let mut ink = color.to_string();
            let gradient_colors = flows
                .colors
                .get(source)
                .zip(flows.colors.get(target))
                .filter(|_| endpoint.is_none() && rule.stroke.is_none());
            if let (Some((left, start, end, right)), Some(svg)) = (fade, &mut drawing.svg) {
                // Both halves belong to the same path and keyboard stop.
                let gradient = format!("return-{}", drawing.rows.len());
                let fade_in = (start - left) / (right - left);
                let fade_out = (end - left) / (right - left);
                let color = if endpoint.is_some() { "white" } else { &color };
                let (outgoing, incoming) = gradient_colors
                    .map(|(a, b)| (a.as_str(), b.as_str()))
                    .unwrap_or((color, color));
                let (along, across) = if transpose { ("y", "x") } else { ("x", "y") };
                write!(svg, r#"<defs><linearGradient id="{gradient}" gradientUnits="userSpaceOnUse" {along}1="{left}" {along}2="{right}" {across}1="0" {across}2="0"><stop stop-color="{incoming}" stop-opacity="0"/><stop offset="{fade_in}" stop-color="{incoming}"/><stop offset="{fade_out}" stop-color="{outgoing}"/><stop offset="1" stop-color="{outgoing}" stop-opacity="0"/></linearGradient></defs>"#).unwrap();
                ink = format!("url(#{gradient})");
            } else if let (Some((a, b)), Some(svg)) = (gradient_colors, &mut drawing.svg) {
                let x1 = fit.x(points[0]);
                let x2 = fit.x(if points.len() == 7 {
                    points[6]
                } else {
                    points[2]
                });
                let gradient = format!("flow-{}", drawing.rows.len());
                write!(svg,r#"<defs><linearGradient id="{gradient}" gradientUnits="userSpaceOnUse" x1="{x1}" x2="{x2}" y1="0" y2="0"><stop stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient></defs>"#).unwrap();
                ink = format!("url(#{gradient})");
            }
            let mut opacity = rule.opacity.unwrap_or(1.) * rule.stroke_opacity.unwrap_or(1.);
            let mut mask = String::new();
            let mut outline = String::new();
            if let Some((style, svg)) = endpoint.zip(drawing.svg.as_mut()) {
                opacity *= style.opacity.unwrap_or(1.);
                let band = flow::Band {
                    index: drawing.rows.len(),
                    route: &route,
                    width,
                    opacity,
                    color: &color,
                };
                if fade.is_some() {
                    mask = band.fade(svg, &ink);
                }
                outline = band.outline(svg, style, &mask);
                if let Some(texture) = style.texture.as_ref().filter(|_| color != "none") {
                    ink =
                        texture
                            .tile(style.fill_opacity)
                            .svg_in(svg, &color, y - width / 2., width);
                } else {
                    ink = color;
                    opacity *= style.fill_opacity.unwrap_or(1.);
                }
            } else if rule.stroke_opacity.is_none() && look.theme.is_some() {
                opacity *= 0.45;
            }
            drawing.push(
                key,
                [json!(label),edge["value"].clone()],
                shape,
                json!({"kind":"link","link":relation(edge)}),
                rule.state,
                || format!(r##"path d="{route}"{transform}{mask} stroke-linejoin="round" fill="none" stroke="{ink}" stroke-opacity="{opacity}" stroke-width="{width}""##)
            );
            if let Some(svg) = &mut drawing.svg {
                svg.push_str(&outline);
            }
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
    if req.node_labels && component == "process" {
        return Err("process already labels stages".into());
    }
    if req.color_by_depth && !hierarchy {
        return Err("colorByDepth requires a hierarchy".into());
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
    let vertical = matches!(component, "sankey" | "process")
        && req.orientation.as_ref().is_some_and(|v| v == "vertical");
    let radial_tree =
        component == "tree" && req.orientation.as_ref().is_some_and(|v| v == "radial");
    let edge_color_by = match &req.edge_color_by {
        None => "source",
        Some(v) if component == "sankey" && v == "target" => "target",
        Some(v) if component == "sankey" && v == "source" => "source",
        Some(v) if component == "sankey" && v == "gradient" => "gradient",
        _ => return Err("edgeColorBy requires sankey and source, target or gradient".into()),
    };
    let taper = match req.taper {
        None => 0.,
        Some(v) if component == "process" => v
            .as_f64()
            .filter(|n| (0.0..=1.0).contains(n))
            .ok_or("invalid taper")?,
        _ => return Err("taper requires process".into()),
    };
    if let Some(orientation) = req.orientation {
        match component {
            "sankey" | "process" if vertical || orientation == "horizontal" => (),
            "tree" => request["orientation"] = orientation,
            _ => return Err("invalid orientation".into()),
        }
    }
    let group_width = req.group_width.as_ref().and_then(Value::as_f64);
    for (name, kind, value) in [
        ("nodeAlign", "sankey", req.node_align),
        ("branchPlacement", "tree", req.branch_placement),
        ("edgeStyle", "tree", req.edge_style),
        ("padAngle", "chord", req.pad_angle),
        ("groupWidth", "chord", req.group_width),
    ] {
        if let Some(value) = value {
            if component != kind {
                return Err(format!("{name} requires {kind}"));
            }
            request[name] = value;
        }
    }
    let circular = req.routing.is_some();
    if let Some(mut routing) = req.routing {
        if component != "sankey" {
            return Err("routing requires Sankey".into());
        }
        // Match mountSankey. The lower-level solver keeps every eligible return.
        if let Some(options) = routing.as_object_mut() {
            options.entry("maxFullLinks").or_insert(json!(4));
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
    let look = Appearance::new(
        req.theme
            .or_else(|| (edge_color_by == "gradient").then(|| json!("light"))),
        req.rules,
        nodes,
    )?;
    let flows = flow::Styles::new(
        component,
        edge_color_by,
        req.edge_style_by.as_ref(),
        &look,
        nodes,
        edges,
    )?;
    let index = Index::new(nodes, if hierarchy { &[] } else { edges })?;
    let (w, h) = (number(scene, "width")?, number(scene, "height")?);
    let plot = req.plot.unwrap_or(if vertical {
        Plot {
            width: h,
            height: w,
        }
    } else {
        Plot {
            width: w,
            height: h,
        }
    });
    let (width, height) = (plot.width, plot.height);
    if !(1.0..=8192.).contains(&width)
        || !(1.0..=8192.).contains(&height)
        || width * height > 16_777_216.
    {
        return Err("invalid plot size".into());
    }
    let swapped = Plot {
        width: height,
        height: width,
    };
    let mut fit = Fit::new(
        w,
        h,
        if vertical { &swapped } else { &plot },
        radial_tree
            || matches!(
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
        let left = if vertical {
            90.
        } else {
            (label as f64 * 8. + 14.).max(48.)
        };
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
        process::draw(
            &mut drawing,
            scene,
            if vertical { &swapped } else { &plot },
            &look,
            &index,
            vertical,
            taper,
        )?;
        &[][..]
    } else {
        if req.directed {
            if let Some(svg) = &mut drawing.svg {
                directed::draw(svg, component, nodes, edges, &fit, height, &look)?;
            }
        } else {
            paint_edges(
                &mut drawing,
                component,
                &fit,
                edges,
                &look,
                vertical,
                &flows,
            )?;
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
        let (x, y) = if vertical { (y, x) } else { (x, y) };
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
            if req.color_by_depth {
                let depth = details["ancestors"].as_array().map_or(0, Vec::len);
                let fallback = ["#267582", "#c06130", "#7655a6", "#317747"];
                look.theme
                    .as_ref()
                    .map(|t| t.category(depth).attr(t.paint))
                    .unwrap_or_else(|| fallback[depth % fallback.len()].into())
            } else if component == "circlepack" && parent {
                look.theme
                    .as_ref()
                    .map(|t| t.colors.grid.attr(t.paint))
                    .unwrap_or_else(|| "#c5d9d6".into())
            } else {
                look.series(id, matches!(component, "sankey" | "chord"), "#267582")
            }
        });
        let mut attrs = String::new();
        let mut surface = rule.clone();
        if rule.stroke_from_mark {
            surface.stroke = rule.fill.clone();
        }
        if let (Some(texture), Some(svg), Some(color)) =
            (&rule.texture, &mut drawing.svg, &rule.fill)
        {
            let (top, height) = if vertical && node["shape"] == "rect" {
                (
                    fit.x(number(node, "left")?),
                    number(node, "width")? * fit.sx,
                )
            } else if node["shape"] == "rect" {
                (
                    fit.y(number(node, "top")?),
                    number(node, "height")? * fit.sy,
                )
            } else {
                let r = rule
                    .radius
                    .unwrap_or_else(|| fit.marker(node["r"].as_f64().unwrap_or(0.)));
                (y - r, 2. * r)
            };
            surface.fill = Some(
                texture
                    .tile(rule.fill_opacity)
                    .svg_in(svg, color, top, height),
            );
            surface.fill_opacity = None;
        }
        surface.attrs(&mut attrs).unwrap();
        match text(node, "shape")? {
            "rect" => {
                let rect = match fit.rect(node)? {
                    ir::Shape::Rect {
                        x,
                        y,
                        width,
                        height,
                    } if vertical => ir::Shape::Rect {
                        x: y,
                        y: x,
                        width: height,
                        height: width,
                    },
                    shape => shape,
                };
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
                    rule.state,
                    || rect_element(rect, &attrs),
                );
                if component == "treemap" && req.node_labels {
                    if let Some(svg) = &mut drawing.svg {
                        labels::leaf(
                            svg,
                            rect,
                            node["label"].as_str().unwrap_or(id),
                            rule.fill.as_deref().unwrap_or(""),
                        );
                    }
                }
            }
            "arc" => {
                let path = text(node, "path")?;
                drawing.push(
                    key,
                    cells,
                    ir::Shape::Point {
                        x,
                        y,
                        radius: group_width
                            .map_or_else(|| fit.marker(7.5), |width| width / 2. * fit.sx),
                    },
                    details,
                    rule.state,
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
                if req.node_labels && headless {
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
                    rule.state,
                    || format!(r#"circle cx="{x}" cy="{y}" r="{drawn}"{attrs}"#),
                );
            }
            _ => return Err("unrecognized node geometry".into()),
        }
    }
    if let Some(svg) = &mut drawing.svg {
        if req.node_labels && !headless && component != "treemap" {
            labels::draw(svg, &drawing.rows, component, &plot, &index, &look);
        }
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
    fn estimates_retain_both_state_and_lineage() {
        let result = frame(&json!({"kind":"treemap",
            "nodes":[{"id":"root"},{"id":"a","parent":"root","value":3},{"id":"b","parent":"root","value":4}],
            "styleRules":[{"when":{"field":"id","eq":"b"},"style":{"dataState":"projected"}}]}));
        let svg = result["svg"].as_str().unwrap();
        assert!(svg.contains("fill=\"url(#s4-tile-") && svg.contains(", projected\""));
        let row = result["semanticScene"]["table"]["rows"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["id"] == "b")
            .unwrap();
        assert_eq!(row["details"]["dataState"], "projected");
        assert_eq!(
            row["details"]["relationships"]["ancestors"],
            json!(["root"])
        );
    }

    #[test]
    fn labels_preserve_names_and_style_rules_win_over_depth() {
        let mut source = json!({"kind":"tree","nodeLabels":true,"colorByDepth":true,
            "nodes":[{"id":"root"},{"id":"a","parent":"root","label":"A & B"},{"id":"b","parent":"root"}],
            "styleRules":[{"when":{"field":"id","eq":"b"},"style":{"fill":"#e83571"}}]});
        for kind in ["tree", "orbit", "circlepack", "treemap"] {
            source["kind"] = json!(kind);
            let result = frame(&source);
            let svg = result["svg"].as_str().unwrap();
            assert!(svg.contains(">A &amp; B</text>"), "{kind}");
            assert!(svg.contains("#e83571") && svg.contains("#c06130"), "{kind}");
            assert_eq!(
                svg.contains(">root</text>"),
                matches!(kind, "tree" | "orbit")
            );
        }
        source["plot"] = json!({"width":24,"height":20});
        let tiny = frame(&source);
        assert!(!tiny["svg"].as_str().unwrap().contains("<text "));
        assert!(tiny["semanticScene"]["table"]["rows"]
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["cells"][0] == "A & B"));
    }

    #[test]
    fn long_names_survive_in_every_reading_even_when_the_plot_omits_them() {
        let long = "WW界".repeat(8);
        for kind in ["tree", "cluster", "orbit", "circlepack", "treemap", "chord"] {
            let mut request = json!({"kind":kind, "nodeLabels":true, "plot":{"width":240,"height":180},
                "nodes":[{"id":"r"},{"id":"a","parent":"r","label":long,"value":2},{"id":"b","parent":"r","label":"R&D","value":3}]});
            if kind == "chord" {
                request["nodes"] = json!([{"id":"a","label":long},{"id":"b","label":"R&D"}]);
                request["edges"] = json!([{"id":"ab","source":"a","target":"b","value":2},
                    {"id":"ba","source":"b","target":"a","value":3}]);
            }
            let result = frame(&request);
            let svg = result["svg"].as_str().unwrap();
            assert!(!svg.contains(&format!(">{long}</text>")), "{kind}");
            assert!(svg.contains(&long) && svg.contains("R&amp;D"), "{kind}");
            let rows = result["semanticScene"]["table"]["rows"].as_array().unwrap();
            assert!(
                rows.iter().any(|r| r["id"] == "a" && r["cells"][0] == long),
                "{kind}"
            );
        }
    }

    #[test]
    fn sankey_limits_complete_returns_at_the_chart_boundary() {
        let mut request = json!({"kind":"sankey", "routing":{},
            "nodes":[{"id":"a","layer":0},{"id":"b","layer":1}],
            "edges":[{"id":"ab","source":"a","target":"b","value":10},
              {"id":"one","source":"b","target":"a","value":1},
              {"id":"two","source":"b","target":"a","value":2},
              {"id":"three","source":"b","target":"a","value":3},
              {"id":"four","source":"b","target":"a","value":4},
              {"id":"five","source":"b","target":"a","value":5}]});
        for (options, faded) in [
            (json!({}), 1),
            (json!({"maxFullLinks":0}), 5),
            (json!({"maxFullLinks":5}), 0),
        ] {
            request["routing"] = options;
            let result = frame(&request);
            assert_eq!(
                result["svg"]
                    .as_str()
                    .unwrap()
                    .matches("<linearGradient")
                    .count(),
                faded
            );
        }
    }

    #[test]
    fn align_and_shade_flows_without_losing_return_stubs() {
        let mut request = json!({"kind":"sankey","nodeAlign":"justify","edgeColorBy":"gradient",
            "nodes":[{"id":"a"},{"id":"b"},{"id":"c"},{"id":"d"}],
            "edges":[{"id":"ab","source":"a","target":"b","value":10},
              {"id":"bc","source":"b","target":"c","value":8},
              {"id":"ad","source":"a","target":"d","value":3}]});
        let aligned = frame(&request);
        let rows = &aligned["semanticScene"]["table"]["rows"];
        assert_eq!(rows[5]["shape"]["x"], rows[6]["shape"]["x"]);
        assert_ne!(rows[4]["shape"]["x"], rows[6]["shape"]["x"]);
        request["routing"] = json!({"maxFullLinks":0});
        request["edges"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":"ca","source":"c","target":"a","value":2}));
        let vertical = frame(&request);
        let svg = vertical["svg"].as_str().unwrap();
        assert_eq!(svg.matches("<linearGradient").count(), 4);
        assert!(svg.contains("stop-opacity=\"0\""));
        assert!(svg.contains("stop-color=\"#ff7f0e\""));
    }

    #[test]
    fn vertical_process_transposes_stock_anchors_and_only_tapers_transfers() {
        let mut request = json!({"kind":"process","nodes":[{"id":"a"},{"id":"b"}],
            "edges":[{"id":"ab","source":"a","target":"b","startTime":1,"endTime":3,"value":10}]});
        let horizontal = frame(&request);
        request["orientation"] = json!("vertical");
        request["taper"] = json!(0.75);
        let vertical = frame(&request);
        let rows = &vertical["semanticScene"]["table"]["rows"];
        assert_eq!(
            rows[0]["cells"][0],
            horizontal["semanticScene"]["table"]["rows"][0]["cells"][1]
        );
        let svg = vertical["svg"].as_str().unwrap();
        assert!(svg.contains("matrix(0 1 1 0 0 0)"));
        assert!(svg.contains("data-axis=\"y\" x=\"-6\""));
        let paths = |s: &str| {
            s.split(" d=\"")
                .skip(1)
                .map(|s| s.split('"').next().unwrap().to_owned())
                .collect::<Vec<_>>()
        };
        let a = paths(horizontal["svg"].as_str().unwrap());
        let b = paths(svg);
        assert_ne!(a[1], b[1]);
        assert_eq!(a[2..], b[2..]);
    }

    #[test]
    fn vertical_flows_transpose_semantic_boxes_and_both_return_halves() {
        let mut request = json!({"kind":"sankey","nodeLabels":true,"theme":"light",
            "plot":{"width":480,"height":300},"routing":{"maxFullLinks":1},
            "nodes":[{"id":"a","layer":0},{"id":"b","layer":1},{"id":"c","layer":2}],
            "edges":[{"id":"ab","source":"a","target":"b","value":10},
              {"id":"bc","source":"b","target":"c","value":8},
              {"id":"ca","source":"c","target":"a","value":3},
              {"id":"ba","source":"b","target":"a","value":1}]});
        let horizontal = frame(&request);
        request["orientation"] = json!("vertical");
        request["edgeColorBy"] = json!("target");
        request["plot"] = json!({"width":300,"height":480});
        let vertical = frame(&request);
        let svg = vertical["svg"].as_str().unwrap();
        assert_eq!(svg.matches(r#"transform="matrix(0 1 1 0 0 0)""#).count(), 4);
        assert_eq!(svg.matches("<linearGradient").count(), 1);
        assert_eq!(svg.matches(r#"data-source-id="link:ba""#).count(), 1);
        assert!(svg.contains(r##"stroke="#ff7f0e""##));
        let rows = vertical["semanticScene"]["table"]["rows"]
            .as_array()
            .unwrap();
        assert_eq!(rows.len(), 7);
        for (i, after) in rows.iter().enumerate() {
            let before = &horizontal["semanticScene"]["table"]["rows"][i];
            assert_eq!(before["id"], after["id"]);
            for (a, b) in [
                ("x", "y"),
                ("y", "x"),
                ("width", "height"),
                ("height", "width"),
            ] {
                assert!(before["shape"][a].is_number());
                assert_eq!(before["shape"][a], after["shape"][b]);
            }
        }
        request["styleRules"] = json!([{
            "when":{"field":"id","in":["node:b","node:c"]},"style":{"dataState":"projected"}
        }]);
        let projected = frame(&request);
        request["edgeStyleBy"] = json!("source");
        let inherited = frame(&request);
        assert_eq!(inherited["semanticScene"], projected["semanticScene"]);
        let svg = inherited["svg"].as_str().unwrap();
        // Three inherited bands, including the rail and the two-part return.
        assert_eq!(svg.matches(r#"id="flow-rim-"#).count(), 3);
        assert_eq!(svg.matches(r#"id="flow-fade-"#).count(), 1);
        assert_eq!(svg.matches(r#"data-source-id="link:ba""#).count(), 1);
        assert!(svg.contains(r#"gradientUnits="userSpaceOnUse" y1="#));
        assert_eq!(svg.matches(r#"transform="matrix(0 1 1 0 0 0)""#).count(), 1);
    }

    #[test]
    fn transfer_paint_follows_a_node_but_the_value_and_state_stay_independent() {
        let mut request = json!({"kind":"sankey", "theme":"light",
        "nodes":[{"id":"A"},{"id":"B"},{"id":"C"},{"id":"D"}],
        "edges":[{"id":"ab","source":"A","target":"B","value":11},
                 {"id":"bc","source":"B","target":"C","value":11},
                 {"id":"cd","source":"C","target":"D","value":11}],
        "styleRules":[
            {"when":{"field":"id","eq":"node:B"},"style":{"dataState":"pending"}},
            {"when":{"field":"id","eq":"node:C"},"style":{"dataState":"projected"}}
        ]});
        let plain = frame(&request);
        let line = |image: &Value, link: &str| {
            let svg = image["svg"].as_str().unwrap();
            let (before, _) = svg
                .split_once(&format!(r#"data-source-id="link:{link}""#))
                .unwrap();
            before.rsplit_once("<path ").unwrap().1.to_owned()
        };
        request["edgeStyleBy"] = json!("source");
        let styled = frame(&request);
        assert_eq!(styled["semanticScene"], plain["semanticScene"]);
        assert_eq!(line(&styled, "ab"), line(&plain, "ab"));
        for id in ["bc", "cd"] {
            assert!(line(&styled, id).contains(r##"stroke="url(#s4-tile-"##));
        }
        assert!(styled["svg"]
            .as_str()
            .unwrap()
            .contains(r##"stroke-dasharray="4 4""##));
        request["edgeStyleBy"] = json!({"projected":"target"});
        request["theme"] = json!({"version":1, "dataStates":{"projected":{"fill":{"fill":"#b54727","fillOpacity":0.7}}}});
        let changed = frame(&request);
        assert!(line(&changed, "bc").contains(r##"stroke="#b54727""##));
        assert!(line(&changed, "bc").contains(r##"stroke-opacity="0.7""##));
        assert!(!line(&changed, "cd").contains("#b54727"));
        assert!(changed["semanticScene"]["table"]["rows"][1]["details"]["dataState"].is_null());
    }

    #[test]
    fn refuse_unsupported_network_options_before_rendering() {
        for (kind, name, option) in [
            ("tree", "groupWidth", json!(15)),
            ("chord", "edgeStyle", json!("curve")),
            ("tree", "orientation", json!("diagonal")),
            ("orbit", "branchPlacement", json!("centered")),
            ("sankey", "orientation", json!("radial")),
            ("sankey", "edgeColorBy", json!("random")),
            ("sankey", "edgeStyleBy", json!({"projected":"invalid"})),
            ("sankey", "edgeStyleBy", json!({"unknown":"target"})),
            ("tree", "edgeStyleBy", json!("target")),
            ("chord", "colorByDepth", json!(true)),
            ("circlepack", "nodeLabels", json!("yes")),
        ] {
            let mut req = json!({"kind":kind,"nodes":[{"id":"root"}]});
            req[name] = option;
            assert!(
                render(req.to_string().as_bytes(), Output::Svg).is_err(),
                "{kind} {name}"
            );
        }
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
