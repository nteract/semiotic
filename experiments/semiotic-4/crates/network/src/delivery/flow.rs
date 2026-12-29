//! A flow may borrow endpoint paint. Its own identity, state and measured
//! width still belong to the transfer.
use super::{text, Appearance, DataState, Datum, MarkKind, Painted};
use serde_json::Value;
use std::collections::HashMap;
use std::fmt::Write;

pub(super) struct Styles {
    pub by_target: bool,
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
            nodes: HashMap::new(),
        };
        let Some(given) = given else {
            return Ok(styles);
        };
        let error = "edgeStyleBy requires Sankey endpoints none, source, target or either";
        if component != "sankey" {
            return Err(error.into());
        }
        let valid = |v: &Value| matches!(v.as_str(), Some("none" | "source" | "target" | "either"));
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
