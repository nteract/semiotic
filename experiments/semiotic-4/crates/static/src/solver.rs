//! Native delivery for the same bounded solver requests as the Canvas mounts.
//! Only source data crosses the boundary. SVG and table share one accepted solve.
mod camera;
mod frame;
mod geo;
mod geometry;
mod readings;

mod records;
mod style;

use style::Presentation;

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

/// A band owns the interval leading up to each reading. Keep sign
/// crossings in both boundaries without inventing source observations.
fn paint_bands(
    drawing: &Drawing,
    ink: &mut String,
    mark: &Mark,
    shape: Option<ir::Shape>,
    color: &str,
    rows: &[Row],
    styles: &HashMap<usize, semiotic_chart_core::theme::Painted>,
    start: usize,
    look: &Look,
) -> Result<()> {
    let Shape::Path { points, .. } = &mark.shape else {
        return Err("missingSource");
    };
    let count = points.len() / 2;
    let mut cursor = rows.len();
    let mut next = cursor - 1;
    let mut runs = Vec::new();
    for i in (1..count).rev() {
        if cursor > 0
            && matches!(rows[cursor-1].shape, Some(ir::Shape::Point{x,..}) if x == points[i][0])
        {
            cursor -= 1;
            next = cursor;
        }
        let rule = styles.get(&(start + next));
        if runs.last().is_some_and(|(_, _, prior)| *prior == rule) {
            runs.last_mut().unwrap().0 = i - 1;
        } else {
            runs.push((i - 1, i, rule));
        }
    }
    let mut first = 0;
    for (lo, hi, rule) in runs.into_iter().rev() {
        let mut band = points[lo..=hi].to_vec();
        band.extend_from_slice(&points[points.len() - 1 - hi..points.len() - lo]);
        let end = rows.partition_point(
            |row| matches!(row.shape,Some(ir::Shape::Point{x,..}) if x<=points[hi][0]),
        );
        drawing.paint(
            ink,
            &Mark {
                role: mark.role,
                key: mark.key.clone(),
                shape: Shape::Path {
                    points: band,
                    closed: true,
                },
            },
            shape,
            geometry::Paint {
                color,
                rule,
                bar_trace: None,
            },
            &rows[first..end],
            |i| styles.get(&(start + first + i)).map(|s| s.state),
            look,
        )?;
        first = end;
    }
    Ok(())
}

fn identity(chart: &str) -> Result<(&'static str, &'static str)> {
    Ok(match chart {
        "big-number" => ("BigNumber", "ordinal"),
        "calendar-heatmap" => ("CalendarHeatmapRecipe", "ordinal"),
        "unit-pile" => ("UnitPileChart", "ordinal"),
        "plot" => ("Plot", "xy"),
        "geo-frame" => ("GeoFrame", "geo"),
        "geo-custom-chart" => ("GeoCustomChart", "geo"),
        "intersections" => ("IntersectionChart", "ordinal"),
        "parallel-coordinates" => ("ParallelCoordinates", "xy"),
        "trajectories" => ("TrajectoryChart", "ordinal"),
        "weighted-matrix" => ("WeightedMatrix", "network"),
        "weighted-network" => ("WeightedNetwork", "network"),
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
struct Source {
    #[serde(deserialize_with = "read_positive")]
    version: u64,
    chart: String,
    #[serde(default, deserialize_with = "read_object")]
    plot: Value,
    #[serde(flatten, deserialize_with = "read_options")]
    options: serde_json::Map<String, Value>,
    data: Value,
    #[serde(default, deserialize_with = "read_title")]
    title: Option<String>,
}

// JSON Schema and JavaScript treat 1, 1.0 and 1e0 as the same integer.
// Validate before narrowing so fractions and unsafe counts cannot saturate.
const SAFE: u64 = 9_007_199_254_740_991;

fn whole(n: f64) -> Option<u64> {
    if n.fract() == 0. && (0.0..=SAFE as f64).contains(&n) {
        Some(n as u64)
    } else {
        None
    }
}

fn read_positive<'de, D: serde::Deserializer<'de>>(d: D) -> std::result::Result<u64, D::Error> {
    whole(f64::deserialize(d)?)
        .filter(|&n| n > 0)
        .ok_or_else(|| serde::de::Error::custom("expected a positive safe integer"))
}

// A repeated key in a theme or style rule must not silently choose a
// different color when the same request reaches another consumer.
fn read_options<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<serde_json::Map<String, Value>, D::Error> {
    let semiotic_chart_core::theme::Strict(value) = Deserialize::deserialize(d)?;
    match value {
        Value::Object(map) => Ok(map),
        _ => Err(serde::de::Error::custom("expected chart options")),
    }
}

fn read_object<'de, D: serde::Deserializer<'de>>(d: D) -> std::result::Result<Value, D::Error> {
    serde_json::Map::deserialize(d).map(Value::Object)
}

// A title is its words, or `{ text, draw }`. The drawing is named with the
// words and writes none above its plot, so `draw` changes nothing here.
fn read_title<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<String>, D::Error> {
    match Value::deserialize(d)? {
        Value::String(text) => Ok(Some(text)),
        Value::Object(map)
            if map.iter().all(|(key, value)| match key.as_str() {
                "text" => value.is_string(),
                "draw" => value.is_boolean(),
                _ => false,
            }) =>
        {
            Ok(map.get("text").and_then(Value::as_str).map(str::to_owned))
        }
        _ => Err(serde::de::Error::custom("expected text or { text, draw }")),
    }
}

struct Drawing<'a> {
    chart: &'a str,
    data: &'a Value,
    scene: &'a Scene,
    plot: Size,
    sizes: Sizes,
    candle_width: f64,
    region_domain: Option<[f64; 2]>,
    /// Points are colored by their category, so nothing else on the chart may carry a hue.
    grouped: bool,
    /// Candlestick rows have no open and close.
    ranges: bool,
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
    if source.chart == "tile-map" {
        if let Some(zoom) = data["zoom"].as_f64().and_then(whole) {
            data["zoom"] = zoom.into();
        }
    }
    if source.chart == "gauge" && data.is_object() && data["showNeedle"].is_null() {
        data["showNeedle"] = true.into();
    }
    // Fit the same defaults as chart-frame.mjs before solving. Explicit
    // dimensions always win, including the author's measured word boxes.
    let size = |role| sizes.used.iter().find(|(id, _)| *id == role).unwrap().1;
    let default = match source.chart.as_str() {
        "dot" | "swarm" => Some(("radius", size("point"), 3.)),
        "donut" => Some(("innerRatio", sizes.inner_ratio, 0.5)),
        "bubble" => Some(("maxRadius", size("mark"), 12.)),
        "quadrant" => Some((
            "pointRadius",
            size("point")
                .min(number(&source.plot["width"]) / 4.)
                .min(number(&source.plot["height"]) / 4.),
            0.,
        )),
        _ => None,
    };
    if let (Some((key, value, usual)), Some(object)) = (default, data.as_object_mut()) {
        if value != usual {
            object.entry(key).or_insert(value.into());
        }
    }
    // Borrow the data rather than cloning large matrices for the solver envelope.
    if source.chart == "candlestick" && !data.is_object() {
        return Err("invalidInput");
    }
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
    semiotic4_chart_solvers::solve(&bytes).map_err(refused)
}

/// The code for a refusal by the chart solver. The solver's own sentence stays
/// with the browser mount. A native caller branches on the kind of refusal,
/// so a bound that was passed is not reported as a malformed request.
fn refused(error: semiotic4_chart_solvers::SolveError) -> Error {
    use semiotic4_chart_solvers::Refusal;
    match error.refusal() {
        Refusal::InputTooLarge => "inputTooLarge",
        Refusal::UnknownChart => "unknownChart",
        Refusal::Limit => "solverLimit",
        Refusal::DoesNotFit => "doesNotFit",
        Refusal::Malformed | Refusal::Invalid => "invalidInput",
    }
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
    if let Output::Semantics { limit, .. } = output {
        ir::validate_page(limit)?;
    }
    if matches!(
        chart,
        "plot" | "big-number" | "calendar-heatmap" | "unit-pile"
    ) {
        return recipes::render(&source, output);
    }
    let map = if matches!(chart, "choropleth" | "proportional-symbol-map" | "flow-map") {
        source.options.remove("geo")
    } else {
        None
    };
    let presentation = Presentation::new(&mut source)?;
    let look = &presentation.look;
    if records::owns(chart) {
        return records::render(&source, &presentation, output);
    }
    let plot = read_plot(&json!({"plot":source.plot}))?;
    check_size(plot.width, plot.height)?;
    if let Some(map) = map {
        let layer = match chart {
            "choropleth" => "areas",
            "proportional-symbol-map" => "points",
            "flow-map" => "lines",
            _ => return Err("invalidInput"),
        };
        source.options = map.as_object().ok_or("invalidInput")?.clone();
        let mut data = source
            .options
            .remove("context")
            .unwrap_or_else(|| json!({}));
        let layers = data.as_object_mut().ok_or("invalidInput")?;
        if layers.insert(layer.to_string(), source.data).is_some() {
            return Err("invalidInput");
        }
        source.data = data;
        return geo::render(&source, plot, &presentation, output);
    }
    if matches!(chart, "geo-frame" | "geo-custom-chart") {
        return geo::render(&source, plot, &presentation, output);
    }
    let sizes = Sizes::solve(plot, look);
    let scene = solve(&mut source, &sizes)?;
    // The solver validated one trace per cell in the same row-major order as the marks.
    let bar_traces = if matches!(chart, "grouped-bar" | "stacked-bar") {
        list(&source.data["barTraces"])
    } else {
        &[]
    };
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
    let grouped = matches!(chart, "bubble" | "quadrant" | "scatterplot-matrix")
        && source.data["rows"][0]["category"].is_string();
    let ranges = scene.marks.first().is_some_and(|m| m.role == "range");
    let drawing = Drawing {
        grouped,
        ranges,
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
        "candlestick" if ranges => ("Candlestick chart", ["Low", "High"], "source rows"),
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
    for group in list(&drawing.data["groups"]) {
        let id = name(&group["id"]).to_owned();
        indices.insert(id.clone(), groups.len());
        groups.push(id);
    }
    let joins = readings::Sources::new(&drawing);
    let mut marks = Vec::with_capacity(scene.marks.len());
    let mut records = vec![];
    let paint = !matches!(output, Output::Semantics { .. });
    let mut budget = semiotic_chart_core::MAX_OUTPUT_BYTES;
    for mark in &scene.marks {
        let first = rows.len();
        let shape = drawing.shape(mark);
        let (group, source) = joins.read(&drawing, mark, shape, &mut rows)?;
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
        if presentation.rules {
            for (offset, row) in rows[first..].iter().enumerate() {
                records.push(joins.record(
                    &drawing,
                    mark,
                    row,
                    groups.get(series),
                    source.map(|first| first + offset),
                ));
            }
        }
        if paint {
            let slot = if mark.role == "region" {
                joins.index(&mark.key[0])?
            } else {
                series
            };
            marks.push((shape, slot, first..rows.len()));
        }
    }
    let layout = drawing.layout(&groups, &presentation)?;
    let mut ink = String::new();
    let styles = presentation.styles(plot, records)?;
    if paint {
        let mut dots = String::new();
        for (at, (mark, (shape, index, range))) in scene.marks.iter().zip(marks).enumerate() {
            let slice = &rows[range.clone()];
            let knots = matches!(mark.role, "rank" | "area" | "series") && chart != "radar";
            let rule = if knots {
                None
            } else {
                styles.get(&range.start).filter(|_| !slice.is_empty())
            };
            let color = drawing.color(mark, index, slice, look, &layout);
            if mark.role == "area"
                && !slice.is_empty()
                && range.clone().any(|i| {
                    styles.get(&i).is_some_and(|s| {
                        s.texture.is_some()
                            || s.state != semiotic_chart_core::theme::DataState::Settled
                            || look
                                .theme()
                                .is_some_and(|t| t.data_states.settled.fill != Default::default())
                    })
                })
            {
                paint_bands(
                    &drawing,
                    &mut ink,
                    mark,
                    shape,
                    &color,
                    slice,
                    &styles,
                    range.start,
                    look,
                )?;
            } else {
                drawing.paint(
                    &mut ink,
                    mark,
                    shape,
                    geometry::Paint {
                        color: &color,
                        rule,
                        bar_trace: bar_traces.get(range.start),
                    },
                    slice,
                    |i| styles.get(&(range.start + i)).map(|s| s.state),
                    look,
                )?;
            }
            // The four regions come first. What divides and names them sits under the points.
            if chart == "quadrant" && at == 3 {
                drawing.divide(&mut ink, look, &layout);
            }
            if knots {
                for (i, row) in range.zip(slice) {
                    if let Some(rule) = styles.get(&i) {
                        geometry::dot(&mut dots, row, rule, &color, drawing.size("point"))?;
                    }
                }
            }
        }
        drawing.guides(&mut ink, look);
        ink.push_str(&dots);
    }
    finish(
        output,
        &layout,
        look,
        Table {
            component,
            frame_type,
            title,
            labels,
            scope,
            rows,
            basis: "render",
            bar_traces,
            styles: &styles,
        },
        &ink,
    )
}

fn check_size(width: f64, height: f64) -> Result<()> {
    if width > 8192. || height > 8192. || width * height > 16_777_216. {
        return Err("invalidPlot");
    }
    Ok(())
}

struct Table<'a> {
    component: &'static str,
    frame_type: &'static str,
    title: &'a str,
    labels: [&'a str; 2],
    scope: &'a str,
    basis: &'a str,
    bar_traces: &'a [Value],
    styles: &'a HashMap<usize, semiotic_chart_core::theme::Painted>,
    rows: Vec<Row>,
}

fn finish(
    output: Output,
    layout: &Layout,
    look: &Look,
    table: Table,
    ink: &str,
) -> Result<Vec<u8>> {
    let Table {
        component,
        frame_type,
        title,
        labels,
        scope,
        basis,
        bar_traces,
        styles,
        rows,
    } = table;
    let plot = layout.plot;
    let paint = !matches!(output, Output::Semantics { .. });
    let m = layout.margin;
    let width = plot.width + m.left + m.right;
    let height = plot.height + m.top + m.bottom;
    check_size(width, height)?;
    let svg = if paint {
        geometry::document(layout, title, ink, look)?
    } else {
        String::new()
    };
    let (offset, limit) = match output {
        Output::Svg => return Ok(svg.into_bytes()),
        Output::Scene => return Err("unsupportedMode"),
        Output::Semantics { offset, limit } => (offset, limit),
        Output::Evidence => (0, 100),
    };
    let mut scene = ir::inspect(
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
    for row in &mut scene.table.rows {
        if let Some(trace) = bar_traces.get(row.row_index) {
            row.details = Some(json!({"barTrace": trace}));
        }
        if let Some(paint) = styles.get(&row.row_index) {
            if paint.state != semiotic_chart_core::theme::DataState::Settled {
                row.details.get_or_insert_with(|| json!({}))["dataState"] =
                    paint.state.as_str().into();
            }
        }
    }
    let mut page = serde_json::to_value(scene).map_err(|_| "invalidInput")?;
    page["evidence"]["basis"] = basis.into();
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

mod recipes {
    //! Small, data-only counterparts to the browser Plot recipes. No callback,
    //! markup or coordinates supplied as evidence cross this boundary.
    use super::*;
    use crate::scene::frame::Request;
    use crate::svg::frame::label;
    use std::{collections::HashSet, fmt::Write};

    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Amount {
        id: String,
        value: f64,
    }
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Day {
        day: String,
        orders: Option<f64>,
    }
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields, rename_all = "camelCase")]
    struct Units {
        unit_value: u32,
        rows: Vec<Amount>,
    }
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Point {
        id: String,
        x: f64,
        y: f64,
    }

    fn decode<T: serde::de::DeserializeOwned>(data: &Value) -> Result<T> {
        T::deserialize(data).map_err(|_| "invalidInput")
    }
    fn valid(id: &str) -> bool {
        !id.trim().is_empty()
            && id.len() <= 256
            && !id
                .chars()
                .any(|c| c.is_control() || matches!(c, '\u{fffe}' | '\u{ffff}'))
    }
    // Count days from Monday 0001-01-01. A calendar request uses civil dates,
    // so local time zone and daylight saving changes cannot move a cell.
    fn day_index(day: &str) -> Result<usize> {
        if day.len() != 10
            || !day.is_ascii()
            || !day.bytes().enumerate().all(|(i, b)| {
                if i == 4 || i == 7 {
                    b == b'-'
                } else {
                    b.is_ascii_digit()
                }
            })
        {
            return Err("invalidInput");
        }
        let read = |s: &str| s.parse::<usize>().map_err(|_| "invalidInput");
        let (y, m, d) = (read(&day[..4])?, read(&day[5..7])?, read(&day[8..])?);
        let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
        let lengths = [
            31,
            if leap { 29 } else { 28 },
            31,
            30,
            31,
            30,
            31,
            31,
            30,
            31,
            30,
            31,
        ];
        if y == 0 || m == 0 || m > 12 || d == 0 || d > lengths[m - 1] {
            return Err("invalidInput");
        }
        let n = y - 1;
        Ok(n * 365 + n / 4 - n / 100 + n / 400 + lengths[..m - 1].iter().sum::<usize>() + d - 1)
    }
    pub(super) fn render(source: &Source, output: Output) -> Result<Vec<u8>> {
        if !source.options.is_empty() {
            return Err("invalidInput");
        }
        let look = Look::resolve(None, None).map_err(|e| e.error)?;
        let layout = Layout::solve(&Request::parse(&json!({"plot":source.plot}))?, &look)?;
        let (w, h) = (layout.plot.width, layout.plot.height);
        check_size(w, h)?;
        if w < 160. || h < 100. {
            return Err("doesNotFit");
        }
        let mut ink = String::new();
        let mut rows = Vec::new();
        let mut seen = HashSet::new();
        let mut add = |id: String, cells: [Value; 2], shape: ir::Shape| -> Result<()> {
            if !valid(&id) || !seen.insert(id.clone()) || rows.len() >= 4096 {
                return Err("invalidInput");
            }
            rows.push(Row {
                id,
                cells,
                shape: Some(shape),
                missing: vec![],
            });
            Ok(())
        };
        let rect = |x, y, width, height| ir::Shape::Rect {
            x,
            y,
            width,
            height,
        };
        let text = |x: f64, y: f64, size: f64, s: &str| {
            format!(
                r##"<text text-anchor="middle" fill="#173747" x="{x}" y="{y}" font-size="{size}" textLength="{}" lengthAdjust="spacingAndGlyphs">{}</text>"##,
                (size * 0.56 * s.chars().count() as f64).min(w - 20.),
                label(s)
            )
        };
        let labels = match source.chart.as_str() {
            "big-number" => {
                let values: Vec<Amount> = decode(&source.data)?;
                let [now, previous, target] = values.as_slice() else {
                    return Err("invalidInput");
                };
                if target.value <= 0.
                    || values
                        .iter()
                        .any(|v| !valid(&v.id) || !(0.0..=1e12).contains(&v.value))
                {
                    return Err("invalidInput");
                }
                let ratio = now.value / target.value;
                if !ratio.is_finite() || ratio > 1e12 {
                    return Err("invalidInput");
                }
                let mid = w / 2.;
                let font = (h / 11.).min(16.);
                ink += &text(mid, h * 0.15, font, &now.id);
                ink += &text(mid, h * 0.48, font * 3., &ir::js_number(now.value));
                ink += &text(
                    mid,
                    h * 0.67,
                    font,
                    &format!(
                        "{:+} from {} ({})",
                        now.value - previous.value,
                        previous.id,
                        previous.value
                    ),
                );
                ink += &text(
                    mid,
                    h * 0.84,
                    font,
                    &format!(
                        "{}% of {} ({})",
                        (ratio * 100.).round(),
                        target.id,
                        target.value
                    ),
                );
                write!(ink,r##"<rect x="10" y="{}" width="{}" height="4" fill="#dce6eb"/><rect x="10" y="{}" width="{}" height="4" fill="#24724b"/>"##,h-10.,w-20.,h-10.,(w-20.)*ratio.min(1.)).unwrap();
                for (i, id) in ["value", "comparison", "target"].iter().enumerate() {
                    add(
                        id.to_string(),
                        [json!(values[i].id), json!(values[i].value)],
                        rect(0., h * [0.2, 0.54, 0.72][i], w, h * [0.34, 0.18, 0.22][i]),
                    )?;
                }
                ["Measure", "Value"]
            }
            "calendar-heatmap" => {
                let days: Vec<Day> = decode(&source.data)?;
                if days.is_empty() || days.len() > 1096 {
                    return Err("invalidInput");
                }
                let start = day_index(&days[0].day)?;
                let peak = days.iter().filter_map(|d| d.orders).fold(1., f64::max);
                let weeks = (days.len() + start % 7).div_ceil(7);
                let step = ((w - 35.) / weeks as f64).min((h - 20.) / 7.);
                if step < 3. {
                    return Err("doesNotFit");
                }
                let cell = step - 2.;
                for (i, name) in ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
                    .iter()
                    .enumerate()
                {
                    ink += &text(
                        17.,
                        14. + (i as f64 + 0.5) * step,
                        10f64.min(step * 0.8),
                        name,
                    );
                }
                for (i, d) in days.into_iter().enumerate() {
                    if day_index(&d.day)? != start + i {
                        return Err("invalidInput");
                    }
                    let x = 34. + ((start % 7 + i) / 7) as f64 * step;
                    let y = 10. + ((start + i) % 7) as f64 * step;
                    if let Some(n) = d.orders {
                        if !(0.0..=1e12).contains(&n) {
                            return Err("invalidInput");
                        }
                        write!(ink,r##"<rect data-source-id="{}" x="{x}" y="{y}" width="{cell}" height="{cell}" fill="#26649a" opacity="{}"/>"##,d.day,0.15+0.85*n/peak).unwrap();
                        add(
                            d.day.clone(),
                            [json!(d.day), json!(n)],
                            rect(x, y, cell, cell),
                        )?;
                    } else {
                        write!(ink,r##"<rect x="{x}" y="{y}" width="{cell}" height="{cell}" fill="none" stroke="#617381" stroke-dasharray="2 2"><title>{} · no report</title></rect>"##,d.day).unwrap();
                    }
                }
                ["Day", "Orders"]
            }
            "unit-pile" => {
                let Units {
                    unit_value,
                    rows: items,
                } = decode(&source.data)?;
                if unit_value == 0
                    || items.is_empty()
                    || items.len() > 64
                    || items.iter().any(|r| {
                        !valid(&r.id) || r.value.fract() != 0. || !(1.0..=1e9).contains(&r.value)
                    })
                {
                    return Err("invalidInput");
                }
                let count = |a: &Amount| (a.value as u32).div_ceil(unit_value);
                let band = w / items.len() as f64;
                let step =
                    ((h - 28.) / items.iter().map(count).max().unwrap() as f64).min(band * 0.8);
                if step < 4. || band < 20. {
                    return Err("doesNotFit");
                }
                for (i, a) in items.iter().enumerate() {
                    let cx = band * (i as f64 + 0.5);
                    ink += &text(
                        cx,
                        h - 6.,
                        12f64.min(band / (a.id.chars().count() as f64)),
                        &a.id,
                    );
                    for j in 0..count(a) {
                        let n = (a.value as u32 - j * unit_value).min(unit_value);
                        let half = step * 0.41;
                        let height = 2. * half * n as f64 / unit_value as f64;
                        let (x, y) = (cx - half, h - 24. - step * j as f64 - height);
                        let width = half * 2.;
                        write!(ink,r##"<rect x="{x}" y="{y}" width="{width}" height="{height}" rx="2" fill="#267582"/><path d="M{cx} {y} v{}" stroke="white" stroke-width="{}"/>"##,height*0.42,half*0.42).unwrap();
                        add(
                            format!("{}-{j}", a.id),
                            [json!(a.id), json!(n)],
                            rect(x, y, width, height),
                        )?;
                    }
                }
                ["Category", "Amount"]
            }
            "plot" => {
                let points: Vec<Point> = decode(&source.data)?;
                write!(
                    ink,
                    r##"<path d="M28 10V{}H{}" fill="none" stroke="#557176"/>"##,
                    h - 26.,
                    w - 10.
                )
                .unwrap();
                for t in [0., 0.5, 1.] {
                    let tick = ir::js_number(100. * t);
                    ink += &text(28. + (w - 40.) * t, h - 8., 11., &tick);
                    ink += &text(12., h - 22. - (h - 36.) * t, 11., &tick);
                }
                for p in points {
                    if !(0.0..=100.).contains(&p.x) || !(0.0..=100.).contains(&p.y) {
                        return Err("invalidInput");
                    }
                    let (x, y) = (
                        28. + (w - 40.) * p.x / 100.,
                        h - 26. - (h - 36.) * p.y / 100.,
                    );
                    write!(ink,r##"<circle data-source-id="{}" cx="{x}" cy="{y}" r="6" fill="#267582"><title>{}</title></circle>"##,label(&p.id),label(&p.id)).unwrap();
                    add(
                        p.id,
                        [json!(p.x), json!(p.y)],
                        ir::Shape::Point { x, y, radius: 6. },
                    )?;
                }
                ["X", "Y"]
            }
            _ => return Err("invalidInput"),
        };
        if rows.is_empty() {
            return Err("invalidInput");
        }
        let (component, frame_type) = identity(&source.chart)?;
        finish(
            output,
            &layout,
            &look,
            Table {
                component,
                frame_type,
                title: source.title.as_deref().unwrap_or(component),
                labels,
                scope: "recipe readings",
                basis: "render",
                bar_traces: &[],
                styles: &HashMap::new(),
                rows,
            },
            &ink,
        )
    }
}
