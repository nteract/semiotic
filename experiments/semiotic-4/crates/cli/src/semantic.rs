use super::chart;
use semiotic_chart_core::semantic::{self as ir, Descriptor, Observation, Rect, Shape};
use semiotic_scatter::Scene;
use serde::Serialize;
use serde_json::{json, Value};

pub(super) fn query<'a, I: Serialize>(
    scene: &Scene,
    presentation: Option<&chart::Presentation>,
    source: impl Fn(u32) -> I,
    category: impl Fn(u32) -> Option<&'a str>,
    offset: usize,
    limit: usize,
    svg: Option<&str>,
) -> Result<Vec<u8>, Value> {
    let defaults = chart::Labels::default();
    let (title, labels, dimensions, plot, radius) = if let Some(p) = presentation {
        p.semantic_geometry()
    } else {
        (
            defaults.title.as_str(),
            [defaults.x_label.as_str(), defaults.y_label.as_str()],
            [scene.plot.width, scene.plot.height],
            Rect {
                x: 0.,
                y: 0.,
                width: scene.plot.width,
                height: scene.plot.height,
            },
            2.5,
        )
    };
    let desc = Descriptor {
        component: "Scatterplot",
        frame_type: "xy",
        title,
        labels,
        dimensions,
        plot,
        revision: Some(scene.source_revision),
        line_paths: 0,
        domains: [scene.x_domain, scene.y_domain],
    };
    let mut marks = scene.marks.iter().peekable();
    let mut omissions = scene.omissions.iter().peekable();
    let rows = scene.rows.iter().map(|row| {
        let shape = marks
            .next_if(|p| p.0 == row.id)
            .map(|&(id, x, y)| Shape::Point {
                x,
                y,
                radius: presentation
                    .and_then(|p| p.readings.get(&id)?.radius)
                    .unwrap_or(radius),
            });
        let missing = omissions
            .next_if(|p| p.0 == row.id)
            .map(|p| p.1.clone())
            .unwrap_or_default();
        Observation {
            id: source(row.id),
            cells: [json!(row.x), json!(row.y)],
            shape,
            missing,
        }
    });
    let mut page = ir::inspect(desc, rows, offset, limit).map_err(|e| json!({"error":e}))?;
    for row in &mut page.table.rows {
        let id = scene.rows[row.row_index].id;
        row.details = category(id).map(|category| json!({"category":category}));
        if let Some((scale, reading)) =
            presentation.and_then(|p| p.size.as_ref().zip(p.readings.get(&id)))
        {
            let details = row.details.get_or_insert_with(|| json!({}));
            details["size"] = json!(reading.size);
            details["sizeLabel"] = json!(scale.label);
            details["coincident"] = json!(reading.coincident);
        }
    }
    let mut bytes = Vec::new();
    let mut writer = semiotic_chart_core::BoundedOutput(&mut bytes);
    let result = if let Some(svg) = svg {
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Frame<'a, I> {
            svg: &'a str,
            semantic_scene: &'a ir::SemanticScene<I>,
            evidence: &'a ir::Evidence,
        }
        serde_json::to_writer(
            &mut writer,
            &Frame {
                svg,
                semantic_scene: &page,
                evidence: &page.evidence,
            },
        )
    } else {
        serde_json::to_writer(&mut writer, &page)
    };
    result.map_err(|_| json!({"error":"outputTooLarge"}))?;
    Ok(bytes)
}
