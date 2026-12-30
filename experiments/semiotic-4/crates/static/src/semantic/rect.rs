//! The retained rect presentation of a histogram, a heatmap or a waterfall.
//!
//! A host opens a view on its owner's snapshot and hands it every receipt.
//! The view answers with keyed patches for the rectangles, the chrome when it
//! changes, and pages of the same marks for a reader. The native writer
//! draws the same scene as one SVG.
use crate::count::CountFeed;
use crate::scene::frame::{place_legend, Key, Metrics};
use crate::scene::rect::{
    fields, intent_receipt, member, read_intent, Fields, Kind, Look, Margin, Mark, Request, Scene,
    Size, Ticks,
};
use crate::svg::rect::{chrome, document, legend_height, title_room, Frame};
use crate::time_plot::TimePlot;
use semiotic_chart_core::semantic::{self as ir, Descriptor, Observation, Rect, Shape};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use serde_json::{json, Value};

pub use crate::scene::rect::Refusal;

/// The version of the packets and operations below.
pub const ABI: u32 = 2;
/// A count owner's snapshot lists every cell of its grid.
pub const MAX_INPUT_BYTES: usize = 16 * 1024 * 1024;

#[derive(Serialize)]
struct Viewport {
    width: f64,
    height: f64,
    /// The plot inside the viewport. Marks use the plot's own coordinates.
    plot: Rect,
}

#[derive(Serialize)]
struct Packet<'a> {
    presentation: &'static str,
    revision: u32,
    /// The upserts name every mark; a host drops any other it holds.
    replace: bool,
    title: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<&'a str>,
    viewport: Viewport,
    columns: &'a [String],
    /// The axis group as SVG, when it differs from the one last sent.
    #[serde(skip_serializing_if = "Option::is_none")]
    chrome: Option<&'a str>,
    /// When present, the browser supplies labels before painting this packet.
    #[serde(rename = "tickValues", skip_serializing_if = "Option::is_none")]
    tick_values: Option<Value>,
    /// The resolved theme, or null without one. It is sent with the first
    /// packet and after a restyle, for what a host paints itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    theme: Option<Value>,
    /// What the view did with the request's intent, sent when the theme is.
    #[serde(skip_serializing_if = "Option::is_none")]
    intent: Option<&'a Value>,
    upsert: Vec<&'a Mark>,
    remove: &'a [String],
    #[serde(skip_serializing_if = "Option::is_none")]
    order: Option<&'a [String]>,
    summary: String,
}

pub struct RectView {
    plot: Size,
    title: String,
    description: Option<String>,
    columns: Vec<String>,
    look: Look,
    scene: Scene,
    ticks: Ticks,
    custom: [bool; 2],
    /// The chrome a host holds.
    chrome: Option<String>,
    restyled: bool,
    /// The host holds the current theme.
    themed: bool,
    /// Which axes are drawn, and the titles the request gave them.
    around: Around,
    /// Whether a histogram with categories lists them above its plot.
    keyed: bool,
    /// The legend's `(label, fill)` entries as the chrome last drew them.
    legend: Vec<(String, String)>,
    placed: Vec<Key>,
    /// What the view did with the request's intent, when it had one.
    intent: Option<Value>,
}

/// The axes a request leaves on. Both are drawn unless it says otherwise.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Axes {
    x: Option<bool>,
    y: Option<bool>,
}

/// The titles a request gives the bottom and the left axis.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Labels {
    x_label: Option<String>,
    y_label: Option<String>,
}

/// What a chart draws around its plot besides the legend.
struct Around {
    x: bool,
    y: bool,
    labels: Labels,
}

/// How many observations a count chart retained, counted and left out.
#[derive(Serialize)]
struct Observations {
    retained: u64,
    counted: u64,
    omitted: u64,
}

/// A chart's evidence with what a rect presentation knows besides.
#[derive(Serialize)]
struct Proof<'a> {
    #[serde(flatten)]
    evidence: &'a ir::Evidence,
    basis: &'static str,
    scope: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    observations: Option<Observations>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Reading<'a> {
    version: u32,
    source_revision: Option<u32>,
    first_mark_row: Option<usize>,
    last_mark_row: Option<usize>,
    table: &'a ir::TablePage<String>,
    evidence: Proof<'a>,
}

/// The members of an input object, when it has only the ones named.
#[inline]
fn object<'a>(input: &'a [u8], known: &[&str]) -> Result<Fields<'a>, Refusal> {
    if input.len() > MAX_INPUT_BYTES {
        return Err("inputTooLarge".into());
    }
    let members = std::str::from_utf8(input)
        .ok()
        .and_then(fields)
        .ok_or("invalidInput")?;
    if members.keys().any(|key| !known.contains(&key.as_str())) {
        return Err("invalidInput".into());
    }
    Ok(members)
}

#[inline]
fn raw<'a>(members: &Fields<'a>, key: &str) -> Result<&'a str, Refusal> {
    Ok(members.get(key).ok_or("invalidInput")?.get())
}

impl RectView {
    /// Open on `{ "view": <presentation request>, "snapshot": <owner snapshot>,
    /// "legend"?: false, "axes"?: { "x"?, "y"? }, "labels"?: { "xLabel"?, "yLabel"? } }`.
    /// A histogram with categories lists them in a row above its plot unless
    /// `legend` is false. A heatmap lists its color scale there when `legend`
    /// is true. An axis set to false is not drawn and takes no
    /// margin, and a label is the title of the axis it names.
    #[inline]
    pub fn open(input: &[u8]) -> Result<Self, Refusal> {
        let members = object(
            input,
            &["view", "snapshot", "legend", "axes", "labels", "format"],
        )?;
        let legend: Option<bool> = member(&members, "legend").map_err(|()| "invalidInput")?;
        let axes: Option<Axes> = member(&members, "axes").map_err(|()| "invalidInput")?;
        let labels: Option<Labels> = member(&members, "labels").map_err(|()| "invalidInput")?;
        let around = Around {
            x: axes.as_ref().and_then(|axes| axes.x).unwrap_or(true),
            y: axes.as_ref().and_then(|axes| axes.y).unwrap_or(true),
            labels: labels.unwrap_or_default(),
        };
        let [x, y] = member(&members, "format")
            .map_err(|()| "invalidInput")?
            .unwrap_or([false; 2]);
        let custom = [x && around.x, y && around.y];
        let view = Request::parse(raw(&members, "view")?)?;
        let snapshot = raw(&members, "snapshot")?;
        let (default_plot, default_title) = match view.chart {
            Kind::Histogram => ((440.0, 200.0), "Histogram"),
            Kind::Heatmap => ((440.0, 200.0), "Heatmap"),
            Kind::Waterfall => ((540.0, 240.0), "Waterfall"),
        };
        let plot = view.plot.unwrap_or(Size {
            width: default_plot.0,
            height: default_plot.1,
        });
        if ![plot.width, plot.height]
            .iter()
            .all(|side| side.is_finite() && *side > 0.0)
        {
            return Err("invalidPlot".into());
        }
        let look = Look::resolve(view.theme, view.style_rules)?;
        let stated = read_intent(view.intent)?;
        let scene = Scene::open(&view, &look, stated.as_ref(), snapshot)?;
        let layout = match &scene {
            Scene::Count(scene) if scene.grouped() => Some(if scene.stacked() {
                "stacked"
            } else {
                "grouped"
            }),
            _ => None,
        };
        let intent = stated
            .as_ref()
            .map(|stated| intent_receipt(stated, view.chart, layout, view.authored_layout()));
        Ok(Self {
            intent,
            plot,
            title: view.title.unwrap_or_else(|| default_title.into()),
            description: view.description,
            columns: scene.columns(),
            look,
            around,
            keyed: (layout.is_some() && legend != Some(false))
                || (legend == Some(true) && matches!(&scene, Scene::Count(scene) if scene.heat())),
            legend: Vec::new(),
            placed: Vec::new(),
            scene,
            ticks: Ticks::default(),
            custom,
            chrome: None,
            restyled: false,
            themed: false,
        })
    }

    /// Take a count owner's receipt, or a waterfall owner's new scene.
    #[inline]
    pub fn apply(&mut self, receipt: &[u8]) -> Result<(), Refusal> {
        if receipt.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge".into());
        }
        let receipt = std::str::from_utf8(receipt).map_err(|_| "invalidReceipt")?;
        Ok(self.scene.apply(receipt)?)
    }

    /// Replace the theme and style rules with `{ "theme"?, "styleRules"? }`.
    /// The next presentation repaints every mark and the chrome.
    #[inline]
    pub fn restyle(&mut self, input: &[u8]) -> Result<(), Refusal> {
        let members = object(input, &["theme", "styleRules"])?;
        let given = |key| {
            members
                .get(key)
                .map(|raw| raw.get())
                .filter(|raw| *raw != "null")
        };
        let look = Look::resolve(given("theme"), given("styleRules"))?;
        self.scene.admits(&look)?;
        self.look = look;
        self.restyled = true;
        self.themed = false;
        Ok(())
    }

    /// `{ "abi", "presentation", "revision", "diagnostics" }`: what a theme
    /// adjusted or could not honor, as its resolution reports it.
    #[inline]
    pub fn report(&self) -> Vec<u8> {
        let diagnostics = self
            .look
            .theme()
            .and_then(|theme| theme.report().get("diagnostics").cloned())
            .unwrap_or_else(|| json!([]));
        json!({
            "abi": ABI,
            "presentation": "rect",
            "revision": self.scene.revision(),
            "diagnostics": diagnostics,
        })
        .to_string()
        .into_bytes()
    }

    /// The margin around the plot. A legend's row is part of it from the
    /// first presentation, so that a category arriving never moves the plot.
    #[inline]
    fn margin(&self) -> Margin {
        let mut margin = self.bands();
        let [bottom, left] = self.titles();
        let room = title_room(&self.look);
        if bottom.is_some() {
            margin.bottom += room;
        }
        if left.is_some() {
            margin.left += room;
        }
        if self.keyed {
            margin.top +=
                legend_height(&self.look) * self.placed.last().map_or(1, |key| key.row + 1) as f64;
        }
        margin
    }

    /// The two independently fitted rows of labels can meet at the origin.
    /// Leave half a line between them, including at fractional SVG scales.
    fn corner_gap(&self) -> f64 {
        if self.custom.contains(&true) && self.around.x && self.around.y {
            (6. * self.look.tick_scale()).ceil()
        } else {
            0.
        }
    }

    /// The room the tick labels of the drawn axes take. With neither axis
    /// the plot is the whole chart.
    #[inline]
    fn bands(&self) -> Margin {
        let margin = self.look.margin();
        let mut bands = match (self.around.x, self.around.y) {
            (true, true) => margin,
            // Half a label still hangs past each end of the axis that is left.
            (true, false) => Margin {
                left: margin.right,
                ..margin
            },
            (false, true) => Margin {
                bottom: margin.top,
                right: 0.0,
                ..margin
            },
            (false, false) => Margin {
                left: 0.0,
                top: 0.0,
                right: 0.0,
                bottom: 0.0,
            },
        };
        let (x, y) = self.scene.unit_axes();
        bands.bottom += self.corner_gap();
        self.ticks.fit_units(
            &mut bands,
            &self.look,
            self.plot.width,
            self.around.x && (x || self.custom[0]),
            self.around.y && (y || self.custom[1]),
        );
        bands
    }

    /// The bottom and the left axis's title, with the room its ticks take.
    #[inline]
    fn titles(&self) -> [Option<(&str, f64)>; 2] {
        fn title(drawn: bool, text: &Option<String>, band: f64) -> Option<(&str, f64)> {
            let text = text.as_deref()?;
            (drawn && !text.is_empty()).then_some((text, band))
        }
        let bands = self.bands();
        let Around { x, y, labels } = &self.around;
        [
            title(*x, &labels.x_label, bands.bottom),
            title(*y, &labels.y_label, bands.left),
        ]
    }

    /// The categories present with the color most of each one's bars wear,
    /// in the order the scene colors them: records without a category first,
    /// then names as a host sorts its own strings.
    #[inline]
    fn keys(&self) -> Vec<(String, String)> {
        if !self.keyed {
            return Vec::new();
        }
        if let Scene::Count(scene) = &self.scene {
            if scene.heat() {
                return scene.value_key(&self.look);
            }
        }
        let mut found: Vec<(Option<&str>, Vec<(&str, usize)>)> = Vec::new();
        for mark in self.scene.marks() {
            let Some(category) = &mark.category else {
                continue;
            };
            let category = category.as_deref();
            let at = found
                .iter()
                .position(|(name, _)| *name == category)
                .unwrap_or_else(|| {
                    found.push((category, Vec::new()));
                    found.len() - 1
                });
            let fills = &mut found[at].1;
            match fills.iter_mut().find(|(fill, _)| *fill == mark.fill) {
                Some((_, count)) => *count += 1,
                None => fills.push((&mark.fill, 1)),
            }
        }
        found.sort_by(|(a, _), (b, _)| match (a, b) {
            (None, None) => std::cmp::Ordering::Equal,
            (None, Some(_)) => std::cmp::Ordering::Less,
            (Some(_), None) => std::cmp::Ordering::Greater,
            (Some(a), Some(b)) => a.encode_utf16().cmp(b.encode_utf16()),
        });
        found
            .into_iter()
            .map(|(name, fills)| {
                // The first of the most common fills, so the answer is the
                // same whatever order the marks come in.
                let most = fills.iter().map(|(_, count)| *count).max().unwrap_or(0);
                let fill = fills
                    .iter()
                    .filter(|(_, count)| *count == most)
                    .map(|(fill, _)| *fill)
                    .min()
                    .unwrap_or("currentColor");
                (name.unwrap_or("Uncategorized").to_owned(), fill.to_owned())
            })
            .collect()
    }

    #[inline]
    fn viewport(&self) -> Viewport {
        let margin = self.margin();
        Viewport {
            width: self.plot.width + margin.left + margin.right,
            height: self.plot.height + margin.top + margin.bottom,
            plot: Rect {
                x: margin.left,
                y: margin.top,
                width: self.plot.width,
                height: self.plot.height,
            },
        }
    }

    #[inline]
    fn chrome(&self) -> String {
        chrome(
            &Frame {
                look: &self.look,
                plot: self.plot,
                margin: self.margin(),
                ticks: &self.ticks,
                grid: !matches!(&self.scene, Scene::Count(scene) if scene.heat()),
                legend: &self.placed,
                axes: (self.around.x, self.around.y),
                titles: self.titles(),
            },
            self.corner_gap(),
        )
    }

    /// What changed since the last presentation, as one packet. The first
    /// packet, and the one after a restyle, name every mark.
    #[inline]
    pub fn present(&mut self) -> Vec<u8> {
        self.present_for_host(true)
    }

    #[inline]
    fn present_for_host(&mut self, packet: bool) -> Vec<u8> {
        let restyled = std::mem::take(&mut self.restyled);
        let delta = self.scene.present(&self.look, self.plot, restyled);
        let mut changed = None;
        let keys = self.keys();
        let rekeyed = keys != self.legend;
        self.legend = keys;
        if rekeyed || restyled {
            // Never hide the upper end of a quantitative scale behind "+N more".
            // Categories keep one reserved row so a new series cannot move the plot.
            let limit = if matches!(&self.scene, Scene::Count(s) if s.heat()) {
                self.legend.len()
            } else {
                1
            };
            let entries: Vec<_> = self
                .legend
                .iter()
                .map(|(label, fill)| (label.as_str(), fill.as_str()))
                .collect();
            self.placed = place_legend(
                &entries,
                &Metrics::of(self.look.theme()),
                self.plot.width,
                limit,
            )
            .0;
        }
        if delta.axes || restyled {
            self.ticks = self.scene.ticks(&self.look, self.plot, self.custom);
        }
        // Native SVG and evidence read the retained marks directly. They need
        // neither incremental DOM patches nor a second copy of the chrome.
        if !packet {
            return Vec::new();
        }
        let mut tick_values = None;
        if (delta.axes || restyled) && self.custom.contains(&true) {
            let mut values = json!({});
            for (key, enabled, ticks) in [
                ("x", self.custom[0], &self.ticks.x),
                ("y", self.custom[1], &self.ticks.y),
            ] {
                if enabled {
                    values[key] = Value::Array(
                        ticks
                            .iter()
                            .map(|t| {
                                t.number
                                    .map_or_else(|| Value::String(t.label.clone()), Value::from)
                            })
                            .collect(),
                    );
                }
            }
            tick_values = Some(values);
        } else if delta.axes || restyled || rekeyed {
            let next = self.chrome();
            if self.chrome.as_ref() != Some(&next) {
                self.chrome = Some(next);
                changed = self.chrome.as_deref();
            }
        }
        let theme = (!std::mem::replace(&mut self.themed, true)).then(|| {
            self.look
                .theme()
                .map_or(Value::Null, |theme| theme.report())
        });
        let packet = Packet {
            presentation: "rect",
            revision: self.scene.revision(),
            replace: delta.replace,
            title: &self.title,
            description: self.description.as_deref(),
            viewport: self.viewport(),
            columns: &self.columns,
            chrome: changed,
            tick_values,
            intent: theme.as_ref().and(self.intent.as_ref()),
            theme,
            upsert: self.scene.upserts(&delta),
            remove: &delta.remove,
            order: delta.order.as_deref(),
            summary: self.scene.summary(),
        };
        serde_json::to_vec(&packet).expect("a packet is JSON")
    }

    /// Complete the host packet without advancing the owner or reapplying its delta.
    pub fn format_ticks(&mut self, input: &[u8]) -> Result<Vec<u8>, Refusal> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Words {
            x: Option<Vec<String>>,
            y: Option<Vec<String>>,
        }
        let words: Option<Words> =
            serde_json::from_slice(input).map_err(|_| "invalidTickLabels")?;
        if let Some(words) = words {
            if self.custom != [words.x.is_some(), words.y.is_some()] {
                return Err("invalidTickLabels".into());
            }
            self.ticks.format(&self.look, words.x, words.y)?;
        } else {
            // The owner already admitted the batch. If the browser cannot
            // name the new ticks, finish this revision with portable labels.
            self.ticks = self.scene.ticks(&self.look, self.plot, [false; 2]);
        }
        self.chrome = Some(self.chrome());
        Ok(
            serde_json::to_vec(&json!({ "viewport": self.viewport(), "chrome": self.chrome }))
                .expect("axis packet"),
        )
    }

    /// One page of the presented marks, with the evidence for the whole chart.
    #[inline]
    pub fn semantics(&self, offset: usize, limit: usize) -> Result<Vec<u8>, Refusal> {
        self.read(offset, limit, false)
    }

    #[inline]
    fn read(&self, offset: usize, limit: usize, with_svg: bool) -> Result<Vec<u8>, Refusal> {
        let viewport = self.viewport();
        let shape = |mark: &Mark| Shape::Rect {
            x: mark.x,
            y: mark.y,
            width: mark.width,
            height: mark.height,
        };
        let descriptor = |component, labels| Descriptor {
            component,
            frame_type: "xy",
            title: &self.title,
            labels,
            dimensions: [viewport.width, viewport.height],
            plot: viewport.plot,
            revision: Some(self.scene.revision()),
            line_paths: 0,
            domains: [None, None],
        };
        let with_state = |mark: &Mark, mut details: Value| {
            if let Some(state) = mark.paint.as_ref().and_then(|paint| paint.state) {
                details["dataState"] = json!(state);
            }
            details
        };
        let (page, basis, scope, observations) = match &self.scene {
            Scene::Count(scene) => {
                let marks = scene.reading();
                // Every column but the count and the measure names a dimension.
                let measures = if scene.aggregation() == "count" { 1 } else { 2 };
                let dimensions = self.columns.len() - measures;
                let component = if scene.heat() { "Heatmap" } else { "Histogram" };
                let measure = self.columns.last().map_or("Count", String::as_str);
                let mut page = ir::inspect(
                    descriptor(component, ["Bin", measure]),
                    marks.iter().map(|mark| Observation {
                        id: mark.id.clone(),
                        cells: [
                            json!(mark.dimensions(dimensions).join(" · ")),
                            json!(mark.value),
                        ],
                        shape: Some(shape(mark)),
                        missing: Vec::new(),
                    }),
                    offset,
                    limit,
                )?;
                for row in &mut page.table.rows {
                    let mark = marks[row.row_index];
                    let named: Vec<Value> = self.columns[..dimensions]
                        .iter()
                        .zip(mark.dimensions(dimensions))
                        .map(|(field, label)| json!({ "field": field, "label": label }))
                        .collect();
                    row.details = Some(with_state(
                        mark,
                        json!({ "bin": {
                            "dimensions": named,
                            "count": mark.count,
                            "aggregation": scene.aggregation(),
                        } }),
                    ));
                }
                let totals = scene.totals;
                let scope = if scene.grouped() {
                    "occupied bin groups"
                } else {
                    "occupied bins"
                };
                let observations = Observations {
                    retained: totals.retained,
                    counted: totals.counted,
                    omitted: totals.omitted,
                };
                (page, "aggregate", scope, Some(observations))
            }
            Scene::Waterfall(scene) => {
                let rows = scene.reading();
                let first = if scene.timed() { "Time" } else { "Step" };
                let mut page = ir::inspect(
                    descriptor("WaterfallChart", [first, "Change"]),
                    rows.iter().map(|row| Observation {
                        id: row.id.to_owned(),
                        cells: [
                            row.time.map_or_else(|| json!(row.step), |time| json!(time)),
                            json!(row.value),
                        ],
                        shape: row.mark.map(|(mark, _, _)| shape(mark)),
                        missing: if row.value.is_none() {
                            vec!["value"]
                        } else {
                            Vec::new()
                        },
                    }),
                    offset,
                    limit,
                )?;
                for row in &mut page.table.rows {
                    row.details = rows[row.row_index].mark.map(|(mark, before, after)| {
                        with_state(
                            mark,
                            json!({ "change": { "before": before, "after": after } }),
                        )
                    });
                }
                (page, "render", "retained changes", None)
            }
        };
        let reading = Reading {
            version: page.version,
            source_revision: page.source_revision,
            first_mark_row: page.first_mark_row,
            last_mark_row: page.last_mark_row,
            table: &page.table,
            evidence: Proof {
                evidence: &page.evidence,
                basis,
                scope,
                observations,
            },
        };
        if !with_svg {
            return Ok(serde_json::to_vec(&reading).map_err(|_| "writeFailed")?);
        }
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Frame<'a> {
            svg: String,
            semantic_scene: &'a Reading<'a>,
            evidence: &'a Proof<'a>,
        }
        let mut out = Vec::new();
        crate::json(
            &mut out,
            &Frame {
                svg: self.svg(),
                semantic_scene: &reading,
                evidence: &reading.evidence,
            },
        )?;
        Ok(out)
    }

    /// The whole chart as a standalone SVG.
    #[inline]
    pub fn svg(&self) -> String {
        let summary = self.scene.summary();
        document(
            &Frame {
                look: &self.look,
                plot: self.plot,
                margin: self.margin(),
                ticks: &self.ticks,
                grid: !matches!(&self.scene, Scene::Count(scene) if scene.heat()),
                legend: &self.placed,
                axes: (self.around.x, self.around.y),
                titles: self.titles(),
            },
            &self.title,
            self.description.as_deref().unwrap_or(&summary),
            &self.columns,
            &self.scene,
        )
    }
}

/// What the native writer prints for a rect chart.
#[derive(Clone, Copy)]
pub enum Output {
    Svg,
    /// One standalone SVG and the first semantic page from the same retained scene.
    Evidence,
    /// The packet a host would receive after the last push.
    Scene,
    Semantics {
        offset: usize,
        limit: usize,
    },
}

/// Run an owner and its view from one job:
/// `{ "source": <owner request>, "view": <presentation request>, "pushes"?: [<rows>…],
/// "legend"?, "axes"?, "labels"? }`, the last three as a view opens on them.
/// The owner retains and counts exactly as it does for a browser host.
#[inline]
pub fn render(input: &[u8], output: Output) -> Result<Vec<u8>, Refusal> {
    enum Owner {
        Count(Box<CountFeed>),
        Time(TimePlot),
    }
    let job = object(
        input,
        &["source", "view", "pushes", "legend", "axes", "labels"],
    )?;
    let view = raw(&job, "view")?;
    let chart = Request::parse(view)?.chart;
    let pushes: Vec<&RawValue> = member(&job, "pushes")
        .map_err(|()| "invalidInput")?
        .unwrap_or_default();
    let source = raw(&job, "source")?.as_bytes();
    let (mut owner, snapshot) = if chart == Kind::Waterfall {
        let owner = TimePlot::open(source)?;
        let snapshot = owner.snapshot().to_vec();
        (Owner::Time(owner), snapshot)
    } else {
        let owner = CountFeed::open(source)?;
        let snapshot = serde_json::to_vec(&owner.snapshot()).map_err(|_| "writeFailed")?;
        (Owner::Count(Box::new(owner)), snapshot)
    };
    let mut opening = br#"{"view":"#.to_vec();
    opening.extend_from_slice(view.as_bytes());
    opening.extend_from_slice(br#","snapshot":"#);
    opening.extend_from_slice(&snapshot);
    for key in ["legend", "axes", "labels"] {
        if let Some(value) = job.get(key) {
            opening.extend_from_slice(format!(r#","{key}":"#).as_bytes());
            opening.extend_from_slice(value.get().as_bytes());
        }
    }
    opening.push(b'}');
    let mut view = RectView::open(&opening)?;
    let send_packet = matches!(output, Output::Scene);
    let mut packet = view.present_for_host(send_packet);
    for rows in pushes {
        let receipt = match &mut owner {
            Owner::Count(owner) => serde_json::to_vec(&owner.push(rows.get().as_bytes())?)
                .map_err(|_| "writeFailed")?,
            Owner::Time(owner) => {
                owner.push(rows.get().as_bytes())?;
                owner.snapshot().to_vec()
            }
        };
        view.apply(&receipt)?;
        packet = view.present_for_host(send_packet);
    }
    match output {
        Output::Svg => Ok(view.svg().into_bytes()),
        Output::Scene => Ok(packet),
        Output::Evidence => view.read(0, 100, true),
        Output::Semantics { offset, limit } => view.semantics(offset, limit),
    }
}
