//! Translate solver scales into the same frame descriptors used by chart-feeds.
//! Tick choice, label thinning, axis margins and legend wrapping stay in Layout.
use super::*;

// Matrix coordinates fall back to the row index independently for each row.
// Keep tick positions and the stacked-area reading join on the solver's scale.
pub(super) fn row_x(scale: &Value, row: &Value, index: usize) -> f64 {
    project(scale, row["x"].as_f64().unwrap_or(index as f64))
}

fn project(scale: &Value, value: f64) -> f64 {
    let pair = |key: &str| (number(&scale[key][0]), number(&scale[key][1]));
    let ((lo, hi), (a, b)) = (pair("domain"), pair("range"));
    if lo == hi {
        (a + b) / 2.
    } else {
        a + (value - lo) / (hi - lo) * (b - a)
    }
}

fn linear(s: &Value, side: &str, grid: bool) -> Value {
    json!({"side":side,"scale":"linear","domain":s["domain"],"range":s["range"],"grid":grid})
}
fn band(side: &str, ticks: Vec<Value>) -> Value {
    json!({"side":side,"scale":"band","ticks":ticks})
}
pub fn palette(chart: &str, index: usize, count: usize) -> &'static str {
    if chart == "likert" {
        let d = (2 * index + 1) as isize - count as isize;
        if d == 0 {
            return "#b6babe";
        }
        let colors = if d < 0 {
            ["#fdd0a2", "#fdae6b", "#e6550d", "#a63603"]
        } else {
            ["#bdd7e7", "#6baed6", "#3182bd", "#08519c"]
        };
        let level = if count < 4 {
            2
        } else {
            ((d.unsigned_abs() - 1) / 2) * 3
        };
        return colors[if count < 4 {
            level
        } else {
            (level as f64 / (count / 2 - 1) as f64).round().min(3.) as usize
        }];
    }
    let colors: &[&str] = if chart == "radar" {
        &["#267582", "#1f7a4d", "#a33b3b", "#8a6a2f"]
    } else {
        &[
            "#267582", "#a65325", "#557640", "#785992", "#3166a1", "#9c4461", "#837029",
        ]
    };
    colors[index % colors.len()]
}

// The map's default HSL(190, 55%, 82% .. 29%) ramp, expressed as sRGB for SVG rasterizers.
pub fn ramp(t: f64) -> String {
    let l = (82. - t * 53.) / 100.;
    let channel = |n: f64| {
        let k = (n + 190. / 30.) % 12.;
        let a = 0.55 * l.min(1. - l);
        ((l - a * (k - 3.).min(9. - k).clamp(-1., 1.)) * 255.).round() as u8
    };
    format!("#{:02x}{:02x}{:02x}", channel(0.), channel(8.), channel(4.))
}

pub(super) fn region_color(
    layout: &Layout,
    index: usize,
    value: f64,
    [lo, hi]: [f64; 2],
) -> String {
    if let Some(colors) = &layout.heat {
        return colors[index].clone();
    }
    ramp(if lo == hi {
        0.5
    } else {
        (value - lo) / (hi - lo)
    })
}

impl Drawing<'_> {
    fn bands(&self, horizontal: bool) -> Value {
        // Center ticks on the occupied span, including asymmetric swarms.
        // An empty sample group keeps the midpoint of its reserved band.
        let groups = self.data["groups"].as_array();
        let length = if horizontal {
            self.plot.height
        } else {
            self.plot.width
        };
        let mut spans: HashMap<&str, (f64, f64)> = HashMap::new();
        for mark in &self.scene.marks {
            let b = geometry::bounds(&mark.shape);
            let (lo, hi) = if horizontal {
                (b.y, b.y + b.height)
            } else {
                (b.x, b.x + b.width)
            };
            let span = spans.entry(&mark.key[0]).or_insert((lo, hi));
            span.0 = span.0.min(lo);
            span.1 = span.1.max(hi);
        }
        let rows = self.data.get("rows").unwrap_or(&self.data["groups"]);
        band(
            if horizontal { "left" } else { "bottom" },
            list(rows)
                .iter()
                .enumerate()
                .filter_map(|(i, row)| {
                    let label = name(&row["id"]);
                    let at = match spans.get(label) {
                        // Ridges overlap upward. Each name stands level with its own foot.
                        Some((_, foot)) if !self.data["ridge"].is_null() => *foot,
                        Some((lo, hi)) => (lo + hi) / 2.,
                        None => {
                            let count = groups?.len() as f64;
                            match self.data["ridge"].as_f64() {
                                Some(ridge) => {
                                    let room = ridge.max(0.85);
                                    length * (i as f64 + room) / (count - 0.85 + room)
                                }
                                None => length * (i as f64 + 0.5) / count,
                            }
                        }
                    };
                    Some(json!({"label": label, "at": at}))
                })
                .collect(),
        )
    }

    fn axes(&self) -> Vec<Value> {
        let mut axes = Vec::new();
        if self.data["orientation"] == "radial" {
            return axes;
        }
        let rows = list(&self.data["rows"]);
        let series = list(&self.data["series"]);
        let mut scales = self
            .scene
            .scales
            .iter()
            .filter(|s| name(&s["id"]).starts_with("series:"));
        match self.chart {
            "scatterplot-matrix" if !rows.is_empty() => {
                for (side, size) in [("bottom", self.plot.width), ("left", self.plot.height)] {
                    axes.push(band(side,series.iter().enumerate().map(|(i,label)|
                        json!({"at":(i as f64+0.5)*size/series.len() as f64,"label":label})).collect()))
                }
            }
            "grouped-bar" | "stacked-bar" | "dot" | "swarm" | "box" | "violin" | "likert"
            | "swimlane" => {
                let horizontal = matches!(self.chart, "likert" | "swimlane")
                    || self.data["orientation"] == "horizontal";
                if let Some(value) = self.scale("value") {
                    axes.push(linear(
                        value,
                        if horizontal { "bottom" } else { "left" },
                        true,
                    ));
                }
                axes.push(self.bands(horizontal));
            }
            "bubble" | "quadrant" | "candlestick" | "bump" | "area" | "stacked-area"
            | "difference" | "multi-axis-line" => {
                if let Some(x) = self.scale("x") {
                    if rows.iter().all(|r| r["x"].is_number()) {
                        axes.push(linear(x, "bottom", false));
                    } else {
                        axes.push(band(
                            "bottom",
                            rows.iter()
                                .enumerate()
                                .map(|(i, r)| json!({"at":row_x(x,r,i),"label":r["id"]}))
                                .collect(),
                        ));
                    }
                }
                if self.chart == "bump" {
                    if let Some(rank) = scales.next() {
                        let last = number(&rank["domain"][1]) as usize;
                        axes.push(band(
                            "left",
                            (1..=last)
                                .map(|i| json!({"at":project(rank,i as f64),"label":i.to_string()}))
                                .collect(),
                        ));
                    }
                } else if self.chart == "multi-axis-line" {
                    for (s, side) in scales.zip(["left", "right"]) {
                        axes.push(linear(s, side, side == "left"));
                    }
                } else if let Some(y) = self.scale("y") {
                    axes.push(linear(y, "left", true));
                }
            }
            _ => {}
        }
        if self.chart == "quadrant" && self.data["centerLines"].as_bool().unwrap_or(self.grouped) {
            if let Some(Mark {
                shape: Shape::Rect { width, height, .. },
                ..
            }) = self.scene.marks.first()
            {
                for axis in &mut axes {
                    axis["offset"] = if axis["side"] == "bottom" {
                        (*height).into()
                    } else {
                        (*width).into()
                    };
                }
            }
        }
        axes
    }

    pub fn layout(&self, groups: &[String], presentation: &Presentation) -> Result<Layout> {
        let mut f = json!({"plot":self.plot,"axes":self.axes()});
        if matches!(
            self.chart,
            "bump"
                | "multi-axis-line"
                | "area"
                | "difference"
                | "stacked-area"
                | "grouped-bar"
                | "stacked-bar"
                | "likert"
                | "swimlane"
                | "pie"
                | "donut"
                | "funnel"
                | "radar"
        ) || self.data["orientation"] == "radial"
            || self.grouped
        {
            let entries = groups
                .iter()
                .filter(|g| !g.is_empty())
                .enumerate()
                .map(|(i, g)| {
                    let label = if self.chart == "difference" {
                        format!("{g} higher")
                    } else {
                        g.clone()
                    };
                    json!({"label":label,"fill":palette(self.chart,i,groups.len())})
                })
                .collect();
            f["series"] = Value::Array(entries);
            f["legend"] = true.into();
            if matches!(self.chart, "bump" | "multi-axis-line") {
                f["swatch"] = "line".into()
            } else if self.grouped {
                f["swatch"] = "circle".into()
            }
        }
        if self.chart == "radar" {
            f["notes"] = Value::Array(
                self.scene
                    .marks
                    .iter()
                    .filter(|m| m.role == "axis")
                    .filter_map(|m| {
                        let Shape::Path { points, .. } = &m.shape else {
                            return None;
                        };
                        let [cx, cy] = points[0];
                        let &[x, y] = points.last()?;
                        let len = (x - cx).hypot(y - cy);
                        let (dx, dy) = if len == 0. {
                            (0., 0.)
                        } else {
                            ((x - cx) / len, (y - cy) / len)
                        };
                        Some(json!({"x":x+5.*dx,"y":y+5.*dy,"text":m.key[0],
                    "anchor":if dx>0.3{"start"}else if dx< -0.3{"end"}else{"middle"},
                    "baseline":if dy>0.3{"hanging"}else if dy< -0.3{"auto"}else{"middle"}}))
                    })
                    .collect(),
            );
        }
        if let Some([low, high]) = self.region_domain {
            let stops: Vec<_> = (0..=8).map(|i| ramp(i as f64 / 8.)).collect();
            let values: Vec<_> = list(self.data).iter().map(|r| &r["value"]).collect();
            f["ramp"] = json!({"domain":[low,high],"values":values,"stops":stops});
            f["legend"] = true.into();
        }
        if f["series"].is_null()
            && self.region_domain.is_none()
            && presentation.look.theme().is_some()
        {
            let labels: Vec<&str> = match self.chart {
                "bubble" | "scatterplot-matrix" => vec!["Points"],
                "quadrant" => vec!["upper left", "upper right", "lower left", "lower right"],
                "candlestick" if self.ranges => vec!["range"],
                "candlestick" => vec!["rise", "fall"],
                _ => groups.iter().map(String::as_str).collect(),
            };
            f["series"] = Value::Array(labels.iter().map(|label| json!({"label":label})).collect());
        }
        presentation.layout(f)
    }
}
