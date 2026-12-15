//! Native delivery for the same bounded solver requests as the Canvas mounts.
//! Only source data crosses the boundary. SVG and table share one accepted solve.
mod frame;
mod geometry;
mod readings;

use crate::scene::{
    frame::{read_plot, Layout, Look, Sizes},
    rect::Size,
};
use crate::{service::Output, Error};
use semiotic4_chart_solvers::{Mark, Scene, Shape};
use semiotic_chart_core::semantic as ir;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;

type Row = ir::Observation<String>;
type Result<T> = std::result::Result<T, Error>;

fn identity(chart: &str) -> Result<(&'static str, &'static str)> {
    Ok(match chart {
        "bubble" => ("BubbleChart", "xy"),
        "quadrant" => ("QuadrantChart", "xy"),
        "candlestick" => ("CandlestickChart", "xy"),
        "scatterplot-matrix" => ("ScatterplotMatrix", "xy"),
        "bump" => ("BumpChart", "xy"),
        "area" => ("AreaChart", "xy"),
        "difference" => ("DifferenceChart", "xy"),
        "stacked-area" => ("StackedAreaChart", "xy"),
        "multi-axis-line" => ("MultiAxisLineChart", "xy"),
        "grouped-bar" => ("GroupedBarChart", "ordinal"),
        "stacked-bar" => ("StackedBarChart", "ordinal"),
        "likert" => ("LikertChart", "ordinal"),
        "swimlane" => ("SwimlaneChart", "ordinal"),
        "dot" => ("DotPlot", "ordinal"),
        "swarm" => ("SwarmPlot", "ordinal"),
        "box" => ("BoxPlot", "ordinal"),
        "violin" => ("ViolinPlot", "ordinal"),
        "pie" => ("PieChart", "ordinal"),
        "donut" => ("DonutChart", "ordinal"),
        "gauge" => ("GaugeChart", "ordinal"),
        "funnel" => ("FunnelChart", "ordinal"),
        "choropleth" => ("ChoroplethMap", "geo"),
        "proportional-symbol-map" => ("ProportionalSymbolMap", "geo"),
        "flow-map" => ("FlowMap", "geo"),
        "tile-map" => ("TileMap", "geo"),
        "distance-cartogram" => ("DistanceCartogram", "geo"),
        "word-cloud" => ("WordCloud", "ordinal"),
        "motif-braid" => ("MotifBraidChart", "network"),
        "dependency-forest" => ("DependencyForestChart", "network"),
        "resolution-atlas" => ("ResolutionAtlasChart", "network"),
        "boundary-loom" => ("BoundaryLoomChart", "network"),
        "radar" => ("RadarChart", "xy"),
        _ => return Err("invalidInput"),
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Source {
    version: u8,
    chart: String,
    plot: Value,
    data: Value,
    #[serde(default, deserialize_with = "read_title")]
    title: Option<String>,
}

fn read_title<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<String>, D::Error> {
    String::deserialize(d).map(Some)
}

struct Drawing<'a> {
    chart: &'a str,
    data: &'a Value,
    scene: &'a Scene,
    plot: Size,
    sizes: Sizes,
    candle_width: f64,
    region_domain: Option<[f64; 2]>,
}

impl Drawing<'_> {
    fn size(&self, role: &str) -> f64 {
        self.sizes
            .used
            .iter()
            .find(|(id, _)| *id == role)
            .expect("canvas size")
            .1
    }
    fn scale(&self, id: &str) -> Option<&Value> {
        self.scene.scales.iter().find(|v| v["id"] == id)
    }
}

fn list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}
fn name(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}
fn number(value: &Value) -> f64 {
    value.as_f64().unwrap_or_default()
}

fn solve(source: &mut Source, sizes: &Sizes) -> Result<Scene> {
    let data = &mut source.data;
    // Fit the same defaults as chart-frame.mjs before solving. Explicit
    // dimensions always win, including the author's measured word boxes.
    let size = |role| sizes.used.iter().find(|(id, _)| *id == role).unwrap().1;
    let default = match source.chart.as_str() {
        "dot" | "swarm" => Some(("radius", size("point"), 3.)),
        "donut" => Some(("innerRatio", sizes.inner_ratio, 0.5)),
        "bubble" => Some(("maxRadius", size("mark"), 12.)),
        _ => None,
    };
    if let (Some((key, value, usual)), Some(object)) = (default, data.as_object_mut()) {
        if value != usual {
            object.entry(key).or_insert(value.into());
        }
    }
    // Borrow the data rather than cloning large matrices for the solver envelope.
    let data = if source.chart == "candlestick" {
        let wrapper = data
            .as_object()
            .filter(|obj| obj.len() == 1)
            .ok_or("invalidInput")?;
        wrapper.get("rows").ok_or("invalidInput")?
    } else {
        &*data
    };
    #[derive(Serialize)]
    struct Request<'a> {
        chart: &'a str,
        plot: &'a Value,
        data: &'a Value,
    }
    let bytes = serde_json::to_vec(&Request {
        chart: &source.chart,
        plot: &source.plot,
        data,
    })
    .map_err(|_| "invalidInput")?;
    if bytes.len() > semiotic4_chart_solvers::MAX_INPUT_BYTES {
        return Err("inputTooLarge");
    }
    semiotic4_chart_solvers::solve(&bytes).map_err(|_| "invalidInput")
}

pub(super) fn render(chart: &str, input: &[u8], output: Output) -> Result<Vec<u8>> {
    let (component, frame_type) = identity(chart)?;
    if input.len() > semiotic4_chart_solvers::MAX_INPUT_BYTES {
        return Err("inputTooLarge");
    }
    let mut source: Source = serde_json::from_slice(input).map_err(|_| "invalidInput")?;
    if source.version != 1
        || source
            .title
            .as_ref()
            .is_some_and(|t| t.trim().is_empty() || t.len() > 4096)
    {
        return Err("invalidInput");
    }
    let plot = read_plot(&json!({"plot":source.plot}))?;
    if plot.width > 8192. || plot.height > 8192. || plot.width * plot.height > 16_777_216. {
        return Err("invalidPlot");
    }
    if let Output::Semantics { limit, .. } = output {
        ir::validate_page(limit)?;
    }
    let look = Look::resolve(None, None).map_err(|e| e.error)?;
    let sizes = Sizes::solve(plot, &look);
    let scene = solve(&mut source, &sizes)?;
    let region_domain = (chart == "choropleth" && !list(&source.data).is_empty()).then(|| {
        list(&source.data)
            .iter()
            .fold([f64::INFINITY, f64::NEG_INFINITY], |[lo, hi], r| {
                let v = number(&r["value"]);
                [lo.min(v), hi.max(v)]
            })
    });
    // The candle solver emits a wick followed by its body and uses a common width.
    let candle_width = match scene.marks.get(1).map(|m| &m.shape) {
        Some(Shape::Rect { width, .. }) if chart == "candlestick" => *width,
        _ => 0.,
    };
    let drawing = Drawing {
        candle_width,
        chart,
        scene: &scene,
        data: &source.data,
        plot,
        sizes,
        region_domain,
    };
    let (default_title, labels, scope) = match chart {
        "bubble" => ("Bubble chart", ["Point", "Size"], "source rows"),
        "quadrant" => ("Quadrant chart", ["X", "Y"], "source rows"),
        "candlestick" => ("Candlestick chart", ["Open", "Close"], "source rows"),
        "scatterplot-matrix" => ("Scatterplot matrix", ["X", "Y"], "panel observations"),
        "radar" => (
            "Radar chart",
            [
                name(&source.data["series"][0]),
                name(&source.data["series"][1]),
            ],
            "source rows",
        ),
        _ => (
            component,
            ["Observation", "Reading"],
            "solver mark readings",
        ),
    };
    let title = source.title.as_deref().unwrap_or(default_title);
    let mut rows = Vec::new();
    let mut groups = Vec::new();
    let mut indices = HashMap::new();
    let joins = readings::Sources::new(&drawing);
    let mut ink = String::new();
    let paint = !matches!(output, Output::Semantics { .. });
    let mut budget = semiotic_chart_core::MAX_OUTPUT_BYTES;
    for mark in &scene.marks {
        let first = rows.len();
        let shape = drawing.shape(mark);
        let group = joins.read(&drawing, mark, shape, &mut rows)?;
        let series = if group.is_empty() {
            0
        } else {
            *indices.entry(group.clone()).or_insert_with(|| {
                groups.push(group);
                groups.len() - 1
            })
        };
        for row in &rows[first..] {
            let bytes = row.id.len() + row.cells.iter().map(|c| name(c).len()).sum::<usize>();
            budget = budget.checked_sub(bytes).ok_or("outputTooLarge")?;
        }
        if paint {
            drawing.paint(&mut ink, mark, shape, series, &rows[first..])?;
        }
    }
    let layout = drawing.layout(&groups, &look)?;
    let m = layout.margin;
    let width = plot.width + m.left + m.right;
    let height = plot.height + m.top + m.bottom;
    if width > 8192. || height > 8192. || width * height > 16_777_216. {
        return Err("invalidPlot");
    }
    let svg = if paint {
        geometry::document(&layout, title, &ink)?
    } else {
        String::new()
    };
    let (offset, limit) = match output {
        Output::Svg => return Ok(svg.into_bytes()),
        Output::Scene => return Err("unsupportedMode"),
        Output::Semantics { offset, limit } => (offset, limit),
        Output::Evidence => (0, 100),
    };
    let scene = ir::inspect(
        ir::Descriptor {
            component,
            frame_type,
            title,
            labels,
            dimensions: [width, height],
            plot: ir::Rect {
                x: m.left,
                y: m.top,
                width: plot.width,
                height: plot.height,
            },
            revision: None,
            line_paths: 0,
            domains: [None, None],
        },
        rows,
        offset,
        limit,
    )?;
    let mut page = serde_json::to_value(scene).map_err(|_| "invalidInput")?;
    page["evidence"]["basis"] = "render".into();
    page["evidence"]["scope"] = scope.into();
    let mut out = Vec::new();
    if paint {
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Frame<'a> {
            evidence: &'a Value,
            semantic_scene: &'a Value,
            svg: &'a str,
        }
        crate::json(
            &mut out,
            &Frame {
                evidence: &page["evidence"],
                semantic_scene: &page,
                svg: &svg,
            },
        )?;
    } else {
        crate::json(&mut out, &page)?
    }
    Ok(out)
}
