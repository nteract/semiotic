//! Read-only queries over the same scene that the line/bar SVG writer consumes.
use crate::{
    input::{self, Rows},
    scene, svg, Error, MAX_INPUT_BYTES,
};
use semiotic_chart_core::{
    semantic::{self as ir, Descriptor, Observation, Rect, Shape},
    BoundedOutput,
};
use serde_json::json;

pub fn render(input: &[u8], offset: usize, limit: usize, with_svg: bool) -> Result<Vec<u8>, Error> {
    if input.len() > MAX_INPUT_BYTES {
        return Err("inputTooLarge");
    }
    read(input::parse(input)?, offset, limit, with_svg, false)
}

/// An ordered path retains its own component identity even though it uses the line solver.
pub fn connected(input: &[u8], output: rect::Output) -> Result<Vec<u8>, Error> {
    if input.len() > MAX_INPUT_BYTES {
        return Err("inputTooLarge");
    }
    let request = input::connected(input)?;
    match output {
        rect::Output::Semantics { offset, limit } => read(request, offset, limit, false, true),
        rect::Output::Evidence => read(request, 0, 100, true, true),
        rect::Output::Svg => super::render_scene(&scene::prepare(&request)?, super::Mode::Svg),
        rect::Output::Scene => Err("unsupportedMode"),
    }
}

fn read(
    request: input::Request,
    offset: usize,
    limit: usize,
    with_svg: bool,
    connected: bool,
) -> Result<Vec<u8>, Error> {
    ir::validate_page(limit)?;
    let scene = scene::prepare(&request)?;
    let mut semantic = describe(&scene, None, offset..offset.saturating_add(limit), |id| id);
    // Only stateless exports describe intrinsic-size annotations. A mounted
    // feed reports its actual overlay separately after responsive placement.
    if scene.requested_direction {
        use ir::DirectionEvidence;
        semantic.evidence.direction = Some(match &scene.direction {
            None => DirectionEvidence::NoStep,
            Some(step) => {
                let (from, to) = (step.from.clone(), step.to.clone());
                if let Some(site) = step.selected() {
                    semantic.evidence.annotation_count += 1;
                    DirectionEvidence::Shown {
                        from,
                        to,
                        x: site.x,
                        y: site.y,
                    }
                } else {
                    let reason = if step.stroke <= 0.0 {
                        "hidden-stroke"
                    } else if step.stroke > 6.0 {
                        "thick-stroke"
                    } else {
                        "clearance"
                    };
                    DirectionEvidence::Withheld { from, to, reason }
                }
            }
        });
    }
    if connected {
        semantic.evidence.component = "ConnectedScatterplot";
    }
    let mut output = Vec::new();
    if with_svg {
        let mut svg_bytes = Vec::new();
        svg::write(&mut BoundedOutput(&mut svg_bytes), &scene).map_err(|_| "outputTooLarge")?;
        #[derive(serde::Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Frame<'a> {
            svg: &'a str,
            semantic_scene: &'a ir::SemanticScene<&'a str>,
            evidence: &'a ir::Evidence,
        }
        super::json(
            &mut output,
            &Frame {
                svg: std::str::from_utf8(&svg_bytes).expect("SVG emits UTF8"),
                semantic_scene: &semantic,
                evidence: &semantic.evidence,
            },
        )?;
    } else {
        super::json(&mut output, &semantic)?;
    }
    Ok(output)
}

pub(crate) fn index(
    request: &input::Request,
    revision: u32,
) -> Result<ir::ReadingIndex<String>, Error> {
    let scene = scene::prepare(request)?;
    ir::ReadingIndex::from_complete(describe(
        &scene,
        Some(revision),
        0..usize::MAX,
        String::from,
    ))
}

fn describe<'a, I>(
    scene: &'a scene::Scene<'_>,
    revision: Option<u32>,
    range: std::ops::Range<usize>,
    id: impl Fn(&'a str) -> I,
) -> ir::SemanticScene<I> {
    let g = &scene.geometry;
    let mut omissions = g.omissions.iter().peekable();
    let component = match scene.rows.as_ref() {
        Rows::Line(_) => "LineChart",
        Rows::Bar(_) => "BarChart",
    };
    let desc = Descriptor {
        component,
        frame_type: if component == "BarChart" {
            "ordinal"
        } else {
            "xy"
        },
        title: &scene.labels.title,
        labels: if scene.horizontal() {
            [&scene.labels.y_label, &scene.labels.x_label]
        } else {
            [&scene.labels.x_label, &scene.labels.y_label]
        },
        dimensions: [scene.viewport.width, scene.viewport.height],
        plot: Rect {
            x: scene.plot_rect.x,
            y: scene.plot_rect.y,
            width: scene.plot.width,
            height: scene.plot.height,
        },
        revision,
        line_paths: g.segments.iter().filter(|s| s.len() > 1).count(),
        domains: [g.x_domain, g.y_domain],
    };
    let mut missing = |id: &str| {
        if omissions.peek().is_some_and(|o| o.id == id) {
            omissions.next().unwrap().fields.clone()
        } else {
            vec![]
        }
    };
    let mut semantic = match scene.rows.as_ref() {
        Rows::Line(rows) => {
            let mut points = g.segments.iter().flatten().enumerate().peekable();
            ir::inspect_range(
                desc,
                rows.iter().map(|row| {
                    let shape =
                        points
                            .next_if(|(_, p)| p.id == row.id)
                            .map(|(index, p)| Shape::Point {
                                x: p.x,
                                y: p.y,
                                radius: if scene.patches.is_empty() {
                                    scene.point_radius()
                                } else {
                                    scene
                                        .point_paint(index, p)
                                        .radius
                                        .unwrap_or(scene.point_radius())
                                },
                            });
                    Observation {
                        id: id(&row.id),
                        cells: [json!(row.x), json!(row.y)],
                        shape,
                        missing: missing(&row.id),
                    }
                }),
                range,
            )
        }
        Rows::Bar(rows) => {
            let mut bars = g.bars.iter().peekable();
            ir::inspect_range(
                desc,
                rows.iter().map(|row| {
                    let shape = bars.next_if(|b| b.id == row.id).map(|b| {
                        let rect = b.paint_rect(scene.plot, scene.horizontal());
                        Shape::Rect {
                            x: rect.x,
                            y: rect.y,
                            width: rect.width,
                            height: rect.height,
                        }
                    });
                    Observation {
                        id: id(&row.id),
                        cells: [json!(row.category), json!(row.value)],
                        shape,
                        missing: missing(&row.id),
                    }
                }),
                range,
            )
        }
    };
    semantic.evidence.annotation_count = scene.annotations.len();
    if let Rows::Line(rows) = scene.rows.as_ref() {
        for row in &mut semantic.table.rows {
            let observation = &rows[row.row_index];
            row.details = match (&observation.window, &observation.series) {
                (Some(window), Some(series)) => Some(json!({"window":window, "category":series})),
                (Some(window), None) => Some(json!({"window":window})),
                (None, Some(series)) => Some(json!({"category":series})),
                (None, None) => None,
            };
        }
    } else if let Rows::Bar(rows) = scene.rows.as_ref() {
        for row in &mut semantic.table.rows {
            if let Some(trace) = &rows[row.row_index].bar_trace {
                row.details = Some(json!({"barTrace":trace}));
            }
        }
    }
    if !scene.data_states.is_empty() {
        for row in &mut semantic.table.rows {
            let key = match scene.rows.as_ref() {
                Rows::Line(rows) => &rows[row.row_index].id,
                Rows::Bar(rows) => &rows[row.row_index].id,
            };
            if let Some(state) = scene.data_states.get(key) {
                row.details.get_or_insert_with(|| json!({}))["dataState"] = json!(state);
            }
        }
    }
    semantic
}

// Declared last so that every line above keeps its number: panic locations
// are compiled into the chart owners, and this module is not part of them.
pub mod frame;
pub mod rect;
