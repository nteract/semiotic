//! The furniture view of a chart whose marks a host draws on Canvas.
//!
//! A host opens it with the chart's name and its theme, style rules and
//! intent. For each frame it draws, it says which scales are axes and which
//! names are series, and reads back the plot's place in the viewport, the
//! chrome, each series' color and what the style rules ask of each record.
//!
//! Like the scene it presents, this is compiled into the view module and
//! into no other: every function is `#[inline]` and nothing derives a
//! deserializer.
use crate::scene::frame::{
    read_intent, read_plot, receipt, style_json, Chart, Layout, Look, Request, Sizes,
};
use crate::svg::frame::chrome;
use semiotic_chart_core::semantic::Rect;
use serde_json::{json, Map, Value};

pub use crate::scene::frame::{MAX_AXES, MAX_BAND_LABELS, MAX_NOTES, MAX_RECORDS, MAX_SERIES};
pub use crate::scene::rect::Refusal;
pub use crate::scene::ticks::MAX_TICKS;

use super::rect::{ABI, MAX_INPUT_BYTES};

pub struct FrameView {
    chart: &'static Chart,
    look: Look,
    /// What the view did with the request's intent, when it had one.
    intent: Option<Value>,
    /// The settings intent chose, for the mount to solve with.
    settings: Map<String, Value>,
}

#[inline]
fn object(input: &[u8]) -> Result<Value, Refusal> {
    if input.len() > MAX_INPUT_BYTES {
        return Err("inputTooLarge".into());
    }
    let value: Value = serde_json::from_slice(input).map_err(|_| "invalidInput")?;
    if !value.is_object() {
        return Err("invalidInput".into());
    }
    Ok(value)
}

/// A member's JSON text, when it is present and not null.
#[inline]
fn raw(members: &Value, key: &str) -> Option<String> {
    members
        .get(key)
        .filter(|value| !value.is_null())
        .map(Value::to_string)
}

#[inline]
fn only(members: &Value, known: &[&str]) -> Result<(), Refusal> {
    let object = members.as_object().ok_or("invalidInput")?;
    if object.keys().any(|key| !known.contains(&key.as_str())) {
        return Err("invalidInput".into());
    }
    Ok(())
}

impl FrameView {
    /// Open on `{ "chart", "theme"?, "styleRules"?, "intent"?, "normalize"? }`.
    /// `normalize` is the value the request set itself, for a stack.
    #[inline]
    pub fn open(input: &[u8]) -> Result<Self, Refusal> {
        let members = object(input)?;
        only(
            &members,
            &["chart", "theme", "styleRules", "intent", "normalize"],
        )?;
        let chart = members
            .get("chart")
            .and_then(Value::as_str)
            .and_then(Chart::named)
            .ok_or("unknownChart")?;
        let authored = match members.get("normalize") {
            None | Some(Value::Null) => None,
            Some(Value::Bool(flag)) => Some(*flag),
            Some(_) => return Err("invalidInput".into()),
        };
        let look = Look::resolve(
            raw(&members, "theme").as_deref(),
            raw(&members, "styleRules").as_deref(),
        )?;
        look.admits(chart)?;
        let stated = read_intent(raw(&members, "intent").as_deref())?;
        let mut settings = Map::new();
        let intent = stated.as_ref().map(|stated| {
            let (receipt, normalize) = receipt(stated, chart, authored);
            if let Some(normalize) = normalize {
                settings.insert("normalize".into(), normalize.into());
            }
            receipt
        });
        Ok(Self {
            chart,
            look,
            intent,
            settings,
        })
    }

    /// Replace the theme and style rules with `{ "theme"?, "styleRules"? }`.
    /// A refused look leaves the one in force as it was.
    #[inline]
    pub fn restyle(&mut self, input: &[u8]) -> Result<(), Refusal> {
        let members = object(input)?;
        only(&members, &["theme", "styleRules"])?;
        let look = Look::resolve(
            raw(&members, "theme").as_deref(),
            raw(&members, "styleRules").as_deref(),
        )?;
        look.admits(self.chart)?;
        self.look = look;
        Ok(())
    }

    /// `{ "abi", "presentation", "chart", "diagnostics", "theme", "intent"?,
    /// "settings" }`: the resolved theme or null, what a theme adjusted or
    /// could not honor, and what the view did with the intent.
    #[inline]
    pub fn report(&self) -> Vec<u8> {
        let theme = self
            .look
            .theme()
            .map_or(Value::Null, |theme| theme.report());
        let diagnostics = theme
            .get("diagnostics")
            .cloned()
            .unwrap_or_else(|| json!([]));
        let mut report = Map::new();
        report.insert("abi".into(), ABI.into());
        report.insert("presentation".into(), "frame".into());
        report.insert("chart".into(), self.chart.id.into());
        report.insert("diagnostics".into(), diagnostics);
        report.insert("theme".into(), theme);
        if let Some(intent) = &self.intent {
            report.insert("intent".into(), intent.clone());
        }
        report.insert("settings".into(), Value::Object(self.settings.clone()));
        Value::Object(report).to_string().into_bytes()
    }

    /// The sizes a Canvas view draws with in `{ "plot": { "width", "height" } }`:
    /// `{ "box", "settles", "used", "crowded" }`. `used` names each radius
    /// and stroke and the hole of a ring that states none; `crowded` names
    /// the ones the plot was too small to give their floor; `settles` is the
    /// short side from which a plot is drawn as it always was.
    #[inline]
    pub fn sizes(&self, input: &[u8]) -> Result<Vec<u8>, Refusal> {
        let fitted = Sizes::solve(read_plot(&object(input)?)?, &self.look);
        let mut used = Map::new();
        for (name, size) in &fitted.used {
            used.insert((*name).into(), (*size).into());
        }
        used.insert("innerRatio".into(), fitted.inner_ratio.into());
        Ok(json!({
            "box": [fitted.plot.width, fitted.plot.height],
            "settles": fitted.settles,
            "used": used,
            "crowded": fitted.crowded,
        })
        .to_string()
        .into_bytes())
    }

    /// Place the furniture one frame asks for:
    /// `{ "viewport", "chrome", "axes", "series", "ramp"?, "styles" }`.
    #[inline]
    pub fn present(&self, input: &[u8]) -> Result<Vec<u8>, Refusal> {
        let request = Request::parse(&object(input)?)?;
        let layout = Layout::solve(&request, &self.look)?;
        let drawn = self.look.theme().filter(|_| !request.forced);
        let margin = layout.margin;
        let mut packet = Map::new();
        packet.insert(
            "viewport".into(),
            json!({
                "width": layout.plot.width + margin.left + margin.right,
                "height": layout.plot.height + margin.top + margin.bottom,
                "plot": Rect {
                    x: margin.left,
                    y: margin.top,
                    width: layout.plot.width,
                    height: layout.plot.height,
                },
            }),
        );
        packet.insert("chrome".into(), chrome(&layout, drawn).into());
        let axes: Vec<Value> = layout
            .axes
            .iter()
            .map(|axis| {
                let ticks: Vec<Value> = axis
                    .ticks
                    .iter()
                    .map(|tick| match tick.value {
                        Some(value) => {
                            json!({ "at": tick.at, "label": tick.label, "value": value })
                        }
                        None => json!({ "at": tick.at, "label": tick.label }),
                    })
                    .collect();
                json!({ "side": axis.side.name(), "values": axis.values, "ticks": ticks })
            })
            .collect();
        packet.insert("axes".into(), axes.into());
        packet.insert("series".into(), layout.series.clone().into());
        if let Some(ramp) = &layout.ramp {
            packet.insert(
                "ramp".into(),
                json!({ "stops": ramp.stops, "fills": layout.heat }),
            );
        } else if let Some(fills) = &layout.heat {
            packet.insert("ramp".into(), json!({ "stops": [], "fills": fills }));
        }
        let styles: Vec<Value> = self
            .look
            .styles(&request.records)
            .iter()
            .map(|(index, painted)| style_json(*index, request.records[*index].id(), painted))
            .collect();
        packet.insert("styles".into(), styles.into());
        Ok(Value::Object(packet).to_string().into_bytes())
    }
}
