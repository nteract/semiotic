//! Paint the same normalized inventory spans as mountProcess. The native
//! layout table remains keyed by node ID. Its links and SVG expose each run.
use super::*;
use crate::process_inventory::{Inventory, Strip};

fn path(d: &mut String, strip: &Strip, plot: &Plot, unit: f64, taper: f64) {
    let (x, end) = (strip.left * plot.width, strip.right * plot.width);
    let third = (end - x) / 3.;
    let (a, b) = (x + third, end - third);
    let (y, z) = (strip.from * plot.height, strip.to * plot.height);
    let half = strip.amount as f64 * unit * plot.height / 2.;
    let (u, v, w, t) = (
        y - half,
        z - half * (1. - taper),
        z + half * (1. - taper),
        y + half,
    );
    write!(
        d,
        "M{x} {u}C{a} {u} {b} {v} {end} {v}L{end} {w}C{b} {w} {a} {t} {x} {t}Z"
    )
    .unwrap();
}

fn axis(
    svg: &mut String,
    scene: &Value,
    inventory: &Inventory,
    plot: &Plot,
    look: &Appearance,
    vertical: bool,
) {
    let ink = look
        .theme
        .as_ref()
        .map(|t| t.colors.text.attr(t.paint))
        .unwrap_or_else(|| "#16323d".into());
    let (w, h) = (plot.width, plot.height);
    let nodes = scene["nodes"].as_array().unwrap();
    write!(
        svg,
        r#"<g font-family="sans-serif" font-size="11" fill="{ink}" aria-hidden="true">"#
    )
    .unwrap();
    for (node, lane) in nodes.iter().zip(&inventory.lanes) {
        let label = node["label"].as_str().unwrap();
        if vertical {
            write!(
                svg,
                r#"<text data-axis="x" x="{}" y="{}" text-anchor="middle">{}</text>"#,
                lane.center * h,
                w + 16.,
                xml(label)
            )
            .unwrap();
            continue;
        }
        write!(svg,r#"<text data-axis="y" x="-6" y="{}" dominant-baseline="middle" text-anchor="end">{}</text>"#,lane.center*h,xml(label)).unwrap();
    }
    let edges = scene["edges"].as_array().unwrap();
    if !edges.is_empty() {
        let lo = edges
            .iter()
            .filter_map(|e| e["startTime"].as_u64())
            .min()
            .unwrap();
        let hi = edges
            .iter()
            .filter_map(|e| e["endTime"].as_u64())
            .max()
            .unwrap();
        let [start, end] = inventory.range.map(|x| x * w);
        let label_width = 7. * hi.to_string().len() as f64 + 10.;
        let steps = if end - start >= label_width * 2. && hi - lo > 1 {
            2
        } else {
            1
        };
        let (w, h) = if vertical { (h, w) } else { (w, h) };
        write!(
            svg,
            r#"<path fill="none" stroke="{ink}" stroke-opacity=".55" d="M0 0V{h}H{w}"/>"#
        )
        .unwrap();
        for k in 0..=steps {
            let time = lo + (hi - lo) * k / steps;
            let x = start + (end - start) * (time - lo) as f64 / (hi - lo) as f64;
            if vertical {
                write!(svg,r#"<text data-axis="y" x="-6" y="{x}" dominant-baseline="middle" text-anchor="end">{time}</text>"#).unwrap();
                continue;
            }
            write!(
                svg,
                r#"<text data-axis="x" x="{x}" y="{}" text-anchor="middle">{time}</text>"#,
                h + 16.
            )
            .unwrap();
        }
    }
    svg.push_str("</g>");
}

pub(super) fn draw(
    drawing: &mut Drawing,
    scene: &Value,
    plot: &Plot,
    look: &Appearance,
    index: &Index,
    vertical: bool,
    taper: f64,
) -> Result<(), String> {
    let plan: Inventory =
        serde_json::from_value(scene["inventory"].clone()).map_err(|e| e.to_string())?;
    let nodes = scene["nodes"].as_array().unwrap();
    let edges = scene["edges"].as_array().unwrap();
    let mut groups = HashMap::new();
    for label in nodes.iter().filter_map(|n| n["group"].as_str()) {
        let place = groups.len();
        groups.entry(label).or_insert(place);
    }
    let colors = [
        "#267582", "#a65325", "#557640", "#785992", "#3166a1", "#9c4461", "#837029",
    ];
    let attrs = |id: &str, category: &str, key: &str, value: f64, order: usize| {
        let mut rule = look.rule(
            Datum {
                id,
                category: Some(category),
                value: Some(value),
                index: order,
                x: None,
                y: None,
            },
            MarkKind::Fill,
            0.,
        );
        let node = look.places[key];
        let place = if groups.is_empty() {
            node
        } else {
            nodes[node]["group"]
                .as_str()
                .and_then(|g| groups.get(g))
                .copied()
                .unwrap_or(groups.len())
        };
        let link = category == "link";
        rule.fill.get_or_insert_with(|| {
            if let Some(theme) = &look.theme {
                theme.category(place).attr(theme.paint)
            } else if !groups.is_empty() {
                colors[place % colors.len()].into()
            } else if link {
                "#829da1".into()
            } else {
                "#267582".into()
            }
        });
        if link {
            rule.fill_opacity.get_or_insert(0.55);
        }
        let mut result = String::new();
        rule.attrs(&mut result).unwrap();
        result
    };
    if let Some(svg) = &mut drawing.svg {
        axis(svg, scene, &plan, plot, look, vertical);
        if vertical {
            svg.push_str(r#"<g transform="matrix(0 1 1 0 0 0)">"#);
        }
        let mut order = (0..edges.len()).collect::<Vec<_>>();
        order.sort_by_key(|&i| (edges[i]["startTime"].as_u64(), edges[i]["endTime"].as_u64()));
        for (position, i) in order.into_iter().enumerate() {
            let edge = &edges[i];
            let (id, source, target) = (
                text(edge, "id")?,
                text(edge, "source")?,
                text(edge, "target")?,
            );
            let strip = &plan.links[i];
            let style = attrs(
                &format!("link:{id}"),
                "link",
                source,
                strip.amount as f64,
                nodes.len() + position,
            );
            let label = format!(
                "{id} · {source} → {target} · {} · {} to {}",
                strip.amount, edge["startTime"], edge["endTime"]
            );
            let mut d = String::new();
            path(&mut d, strip, plot, plan.unit, taper);
            write!(svg,r#"<path data-transfer-id="{}" d="{d}"{style} tabindex="0" role="img" aria-label="{}"/>"#,xml(id),xml(&label)).unwrap();
        }
    }
    for (i, (node, lane)) in nodes.iter().zip(&plan.lanes).enumerate() {
        let id = text(node, "id")?;
        let x = lane.anchor[0] * plot.width;
        let y = lane.anchor[1] * plot.height;
        let (x, y) = if vertical { (y, x) } else { (x, y) };
        let mut details = json!({"inventory":{"opening":lane.opening,"peak":lane.peak,"closing":lane.closing,"levels":lane.levels}});
        details["relationships"] = index.node(id, false);
        drawing.details.push(details);
        drawing.rows.push(ir::Observation {
            id: id.into(),
            cells: [json!(x), json!(y)],
            shape: (lane.peak > 0).then_some(ir::Shape::Point { x, y, radius: 0. }),
            missing: vec![],
        });
        if let Some(svg) = &mut drawing.svg {
            if lane.peak == 0 {
                continue;
            }
            let mut d = String::new();
            for strip in &lane.spans {
                path(&mut d, strip, plot, plan.unit, 0.);
            }
            for &[at, top, height] in &lane.handoffs {
                write!(
                    d,
                    "M{} {}h1v{}h-1Z",
                    at * plot.width - 0.5,
                    top * plot.height,
                    height * plot.height
                )
                .unwrap();
            }
            // Native rules retain the same IDs and indices as the node table.
            let style = attrs(id, "node", id, number(node, "value")?, i);
            let name = format!(
                "{} · Opening {} · Peak {} · Closing {}",
                text(node, "label")?,
                lane.opening,
                lane.peak,
                lane.closing
            );
            write!(svg,r#"<path data-source-id="{}" d="{d}"{style} tabindex="0" role="img" aria-label="{}"/>"#,xml(id),xml(&name)).unwrap();
        }
    }
    if vertical {
        if let Some(svg) = &mut drawing.svg {
            svg.push_str("</g>");
        }
    }
    Ok(())
}
