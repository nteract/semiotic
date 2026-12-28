//! Translate the chart-feeds options into the same requests the WASM frame sees.
use super::*;
use crate::scene::frame::{read_intent, receipt, Chart, Request};
use semiotic_chart_core::theme::Painted;

pub struct Presentation {
    pub look: Look,
    pub rules: bool,
    axes: Value,
    legend: bool,
}

/// One axis of a request: a flag for whether it is drawn, or its `label`,
/// its `ticks`, whether it is drawn and whether a reader can brush along it.
/// A brush is a host's to draw: the engine draws nothing for it.
fn axis(axis: &mut Value) -> bool {
    if axis.is_boolean() {
        return true;
    }
    let Some(map) = axis.as_object_mut() else {
        return false;
    };
    map.iter_mut().all(|(key, value)| match key.as_str() {
        "label" => value.is_string(),
        "draw" => value.is_boolean(),
        "brush" => value.is_boolean() || value.is_object(),
        "ticks" => {
            if let Some(n) = value.as_f64().and_then(whole) {
                *value = n.into();
                return (1..=256).contains(&n);
            }
            value
                .as_array()
                .is_some_and(|v| (1..=256).contains(&v.len()) && v.iter().all(Value::is_number))
        }
        _ => false,
    })
}

impl Presentation {
    pub fn new(source: &mut Source) -> Result<Self> {
        let id = source.chart.as_str();
        let opts = &mut source.options;
        let theme = opts.remove("theme").map(|v| v.to_string());
        let rules = opts.remove("styleRules").map(|v| v.to_string());
        let look = Look::resolve(theme.as_deref(), rules.as_deref()).map_err(|e| e.error)?;
        let ruled = look.has_rules();
        let chart = Chart::named(if id == "geo-custom-chart" {
            "geo-frame"
        } else {
            id
        })
        .ok_or("invalidInput")?;
        look.admits(chart).map_err(|e| e.error)?;
        let intent = opts.remove("intent").map(|v| v.to_string());
        if let Some(intent) = read_intent(intent.as_deref()).map_err(|e| e.error)? {
            let (_, normalize) = receipt(&intent, chart, source.data["normalize"].as_bool());
            if normalize == Some(true) {
                source
                    .data
                    .as_object_mut()
                    .ok_or("invalidInput")?
                    .entry("normalize")
                    .or_insert(true.into());
            }
        }
        if records::owns(id) {
            return Ok(Self {
                look,
                rules: ruled,
                axes: false.into(),
                legend: false,
            });
        }
        let spark = match opts.remove("mode") {
            None => false,
            Some(v) if v == "sparkline" => true,
            _ => return Err("invalidInput"),
        };
        let mut axes = opts.remove("axes").unwrap_or((!spark).into());
        if !axes.is_boolean()
            && !axes.as_object_mut().is_some_and(|m| {
                m.iter_mut()
                    .all(|(k, v)| matches!(k.as_str(), "x" | "y" | "y2") && axis(v))
            })
        {
            return Err("invalidAxes");
        }
        let legend = opts
            .remove("legend")
            .unwrap_or((!spark).into())
            .as_bool()
            .ok_or("invalidInput")?;
        if opts.remove("inline").is_some_and(|v| !v.is_boolean())
            || (!matches!(id, "geo-frame" | "geo-custom-chart") && !opts.is_empty())
        {
            return Err("invalidInput");
        }
        Ok(Self {
            look,
            rules: ruled,
            axes,
            legend,
        })
    }

    pub fn layout(&self, mut frame: Value) -> Result<Layout> {
        let enabled = |key: &str| {
            self.axes != false && self.axes[key] != false && self.axes[key]["draw"] != false
        };
        if let Some(axes) = frame["axes"].as_array_mut() {
            axes.retain_mut(|axis| {
                // The right-hand axis is drawn with the left one, and follows
                // its ticks unless it asks for its own.
                let (key, beside) = match name(&axis["side"]) {
                    "bottom" => ("x", "x"),
                    "right" => ("y2", "y"),
                    _ => ("y", "y"),
                };
                if !enabled(key) || !enabled(beside) {
                    return false;
                }
                if axis["scale"] == "linear" {
                    let own = &self.axes[key]["ticks"];
                    let ticks = if own.is_null() {
                        &self.axes[beside]["ticks"]
                    } else {
                        own
                    };
                    if !ticks.is_null() {
                        axis["ticks"] = ticks.clone()
                    }
                }
                let label = &self.axes[key]["label"];
                if !name(label).is_empty() {
                    axis["title"] = label.clone()
                }
                true
            });
        }
        if !enabled("x") && !enabled("y") {
            frame["notes"] = json!([])
        }
        if !self.legend {
            frame["legend"] = false.into()
        }
        Layout::solve(&Request::parse(&frame)?, &self.look)
    }

    pub fn styles(&self, plot: Size, records: Vec<Value>) -> Result<HashMap<usize, Painted>> {
        if records.is_empty() {
            return Ok(HashMap::new());
        }
        let mut frame = json!({"plot":plot});
        frame["records"] = Value::Array(records);
        let request = Request::parse(&frame)?;
        Ok(self.look.styles(&request.records).into_iter().collect())
    }
}

pub fn ink(look: &Look, role: &str, default: &str) -> String {
    let Some(theme) = look.theme() else {
        return default.into();
    };
    let c = &theme.colors;
    let color = match role {
        "surface" => &c.surface,
        "text" => &c.text,
        "muted" => &c.text_secondary,
        "grid" => &c.grid,
        "neutral" => &c.neutral,
        "edge" => &c.border,
        "rise" => &c.success,
        "fall" => &c.danger,
        "series" => &c.primary,
        _ => return default.into(),
    };
    color.attr(theme.paint)
}

pub fn record(row: &Row, kind: &str, category: Option<&str>, value: Option<f64>) -> Value {
    let mut r = json!({"id":row.id,"mark":kind});
    if let Some(s) = category {
        r["category"] = s.into()
    }
    if let Some(v) = value {
        r["value"] = v.into()
    }
    if let Some(ir::Shape::Point { radius, .. }) = row.shape {
        r["radius"] = radius.into()
    }
    r
}
