//! Layers in, one concrete theme out.
//!
//! A theme is resolved once, in the engine, into values every consumer can use
//! without a cascade: six-digit colors, pixel sizes, a font list. The same
//! result names each value's `--semiotic-*` custom property, so a host that
//! does have a cascade can let the page override it.
use super::color::Color;
use super::compat;
use super::model::*;
use super::presets;
use super::texture::Texture;
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::sync::OnceLock;

/// Why a theme or a style rule was refused, and where.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ThemeError {
    pub code: &'static str,
    pub path: String,
    pub detail: String,
}

impl ThemeError {
    pub(super) fn new(
        code: &'static str,
        path: impl Into<String>,
        detail: impl Into<String>,
    ) -> Self {
        Self {
            code,
            path: path.into(),
            detail: detail.into(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Level {
    Info,
    Warning,
}

/// Something the author should know that did not stop the theme resolving.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Diagnostic {
    pub level: Level,
    pub code: &'static str,
    pub path: String,
    pub detail: String,
}

const MAX_DIAGNOSTICS: usize = 64;
const MAX_TOKENS: usize = 2048;
const MAX_MODES: usize = 16;

/// A resolved color: opaque, with the custom property that may override it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Paint {
    pub color: Color,
    /// A design system's own property, authored as `var(--name, <color>)`.
    external: Option<String>,
    /// The `--semiotic-*` property for this role, without the prefix.
    role: Option<String>,
}

impl Paint {
    pub(super) fn plain(color: Color, external: Option<String>) -> Self {
        Self {
            color,
            external,
            role: None,
        }
    }

    /// What the role's custom property is set to: the concrete color, or the
    /// design system's property with that color as its fallback.
    pub fn value(&self) -> String {
        match &self.external {
            Some(name) => format!("var({name}, {})", self.color.hex()),
            None => self.color.hex(),
        }
    }

    /// The SVG or CSS paint for this color under a paint mode.
    pub fn attr(&self, mode: PaintMode) -> String {
        match (mode, &self.role) {
            (PaintMode::Inline, _) => self.color.hex(),
            (PaintMode::Cascade, Some(role)) => format!("var(--semiotic-{role}, {})", self.value()),
            (PaintMode::Cascade, None) => self.value(),
        }
    }
}

/// A resolved font family list.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Family {
    pub list: String,
    external: Option<String>,
    role: &'static str,
}

impl Family {
    pub fn value(&self) -> String {
        match &self.external {
            Some(name) => format!("var({name}, {})", self.list),
            None => self.list.clone(),
        }
    }

    pub fn attr(&self, mode: PaintMode) -> String {
        match mode {
            PaintMode::Inline => self.list.clone(),
            PaintMode::Cascade => format!("var(--semiotic-{}, {})", self.role, self.value()),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum ResolvedRamp {
    Named(String),
    Stops(Vec<Paint>),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Colors {
    /// `None` is transparent: the chart draws no backdrop of its own.
    pub background: Option<Paint>,
    pub surface: Paint,
    pub text: Paint,
    pub text_secondary: Paint,
    pub primary: Paint,
    pub secondary: Paint,
    pub border: Paint,
    pub grid: Paint,
    pub cell_border: Paint,
    pub focus: Paint,
    pub annotation: Paint,
    pub success: Paint,
    pub warning: Paint,
    pub danger: Paint,
    pub error: Paint,
    pub info: Paint,
    pub neutral: Paint,
    pub categorical: Vec<Paint>,
    pub sequential: ResolvedRamp,
    pub diverging: ResolvedRamp,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Typography {
    pub font_family: Family,
    pub title_font_family: Family,
    pub tick_font_family: Family,
    pub legend_font_family: Family,
    pub title_size: f64,
    pub title_weight: u16,
    pub label_size: f64,
    pub tick_size: f64,
    pub legend_size: f64,
    pub legend_weight: u16,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Stroke {
    pub color: Paint,
    pub width: f64,
    pub visible: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TickMarks {
    pub color: Paint,
    pub width: f64,
    pub length: f64,
    pub visible: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct GridLines {
    pub color: Paint,
    pub width: f64,
    pub dash: Option<Dash>,
    pub visible: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Axis {
    pub line: Stroke,
    pub tick: TickMarks,
    pub grid: GridLines,
    pub baseline: Stroke,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Legend {
    pub swatch: Swatch,
    pub swatch_size: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct BarMarks {
    /// The share of each band left empty, split evenly either side of the bar.
    pub band_padding: f64,
    pub max_width: Option<f64>,
    pub corner_radius: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct LineMarks {
    pub width: f64,
    pub point_radius: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PointMarks {
    pub radius: f64,
    pub opacity: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Marks {
    pub bar: BarMarks,
    pub line: LineMarks,
    pub point: PointMarks,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Selection {
    pub color: Paint,
    /// Opacity of the marks outside an active selection.
    pub opacity: f64,
    pub stroke_width: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Tooltip {
    pub background: Paint,
    pub text: Paint,
    pub border: Option<Paint>,
    pub radius: f64,
    pub font_size: Option<f64>,
    pub shadow: Option<String>,
    pub padding: String,
}

#[derive(Clone, Debug, PartialEq)]
pub enum LookStroke {
    /// Outline the mark in its own color.
    Mark,
    Paint(Paint),
}

/// What a data state changes on one kind of mark.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Look {
    /// Empty the interior and leave the outline.
    pub hollow: bool,
    pub fill_opacity: Option<f64>,
    pub stroke_opacity: Option<f64>,
    pub stroke: Option<LookStroke>,
    pub stroke_width: Option<f64>,
    pub dash: Option<Dash>,
    /// Multiplies a point's radius.
    pub radius: Option<f64>,
    pub texture: Option<Texture>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct LookSet {
    pub fill: Look,
    pub line: Look,
    pub point: Look,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct DataStates {
    pub pending: LookSet,
    pub projected: LookSet,
}

pub(super) type Tokens = BTreeMap<String, Value>;

/// A theme reduced to concrete values.
#[derive(Clone, Debug, PartialEq)]
pub struct ResolvedTheme {
    pub scheme: Scheme,
    pub mode: String,
    pub paint: PaintMode,
    pub radius: f64,
    pub colors: Colors,
    pub typography: Typography,
    pub axis: Axis,
    pub legend: Legend,
    pub marks: Marks,
    pub selection: Selection,
    pub tooltip: Tooltip,
    pub data_states: DataStates,
    /// Each role's custom property and the value the theme gives it.
    pub variables: BTreeMap<String, String>,
    pub diagnostics: Vec<Diagnostic>,
    tokens: Tokens,
    backdrop: Color,
}

/// A JSON object written member by member. The report is built by hand so a
/// consumer that only draws does not carry a general serializer for it.
struct Report(Map<String, Value>);

impl Report {
    fn new() -> Self {
        Self(Map::new())
    }

    fn put(mut self, key: &str, value: impl Into<Value>) -> Self {
        self.0.insert(key.to_owned(), value.into());
        self
    }

    fn opt(self, key: &str, value: Option<impl Into<Value>>) -> Self {
        match value {
            Some(value) => self.put(key, value),
            None => self,
        }
    }

    fn done(self) -> Value {
        Value::Object(self.0)
    }
}

fn hex(paint: &Paint) -> Value {
    Value::String(paint.color.hex())
}

impl ResolvedRamp {
    fn report(&self) -> Value {
        match self {
            Self::Named(name) => Value::String(name.clone()),
            Self::Stops(stops) => stops.iter().map(hex).collect(),
        }
    }
}

impl Stroke {
    fn report(&self) -> Value {
        Report::new()
            .put("color", hex(&self.color))
            .put("width", self.width)
            .put("visible", self.visible)
            .done()
    }
}

impl Look {
    fn report(&self) -> Value {
        Report::new()
            .opt("hollow", self.hollow.then_some(true))
            .opt("fillOpacity", self.fill_opacity)
            .opt("strokeOpacity", self.stroke_opacity)
            .opt(
                "stroke",
                self.stroke.as_ref().map(|stroke| match stroke {
                    LookStroke::Mark => Value::String("mark".into()),
                    LookStroke::Paint(paint) => hex(paint),
                }),
            )
            .opt("strokeWidth", self.stroke_width)
            .opt("strokeDasharray", self.dash.as_ref().map(Dash::attr))
            .opt("radius", self.radius)
            .opt("pattern", self.texture.as_ref().map(Texture::report))
            .done()
    }
}

impl LookSet {
    fn report(&self) -> Value {
        Report::new()
            .put("fill", self.fill.report())
            .put("line", self.line.report())
            .put("point", self.point.report())
            .done()
    }
}

impl ResolvedTheme {
    /// The theme as a host reads it: every color six hex digits, every size a
    /// number, each role's custom property, and what the author should know.
    pub fn report(&self) -> Value {
        let colors = &self.colors;
        let roles = [
            ("surface", &colors.surface),
            ("text", &colors.text),
            ("textSecondary", &colors.text_secondary),
            ("primary", &colors.primary),
            ("secondary", &colors.secondary),
            ("border", &colors.border),
            ("grid", &colors.grid),
            ("cellBorder", &colors.cell_border),
            ("focus", &colors.focus),
            ("annotation", &colors.annotation),
            ("success", &colors.success),
            ("warning", &colors.warning),
            ("danger", &colors.danger),
            ("error", &colors.error),
            ("info", &colors.info),
            ("neutral", &colors.neutral),
        ];
        let colors = roles
            .into_iter()
            .fold(Report::new(), |report, (key, paint)| {
                report.put(key, hex(paint))
            })
            .put(
                "background",
                colors
                    .background
                    .as_ref()
                    .map_or_else(|| Value::String("transparent".into()), hex),
            )
            .put(
                "categorical",
                colors.categorical.iter().map(hex).collect::<Value>(),
            )
            .put("sequential", colors.sequential.report())
            .put("diverging", colors.diverging.report())
            .done();
        let type_ = &self.typography;
        let typography = Report::new()
            .put("fontFamily", type_.font_family.list.as_str())
            .put("titleFontFamily", type_.title_font_family.list.as_str())
            .put("tickFontFamily", type_.tick_font_family.list.as_str())
            .put("legendFontFamily", type_.legend_font_family.list.as_str())
            .put("titleSize", type_.title_size)
            .put("titleWeight", type_.title_weight)
            .put("labelSize", type_.label_size)
            .put("tickSize", type_.tick_size)
            .put("legendSize", type_.legend_size)
            .put("legendWeight", type_.legend_weight)
            .done();
        let axis = &self.axis;
        let axis = Report::new()
            .put("line", axis.line.report())
            .put(
                "tick",
                Report::new()
                    .put("color", hex(&axis.tick.color))
                    .put("width", axis.tick.width)
                    .put("length", axis.tick.length)
                    .put("visible", axis.tick.visible)
                    .done(),
            )
            .put(
                "grid",
                Report::new()
                    .put("color", hex(&axis.grid.color))
                    .put("width", axis.grid.width)
                    .opt("dash", axis.grid.dash.as_ref().map(Dash::attr))
                    .put("visible", axis.grid.visible)
                    .done(),
            )
            .put("baseline", axis.baseline.report())
            .done();
        let marks = &self.marks;
        let marks = Report::new()
            .put(
                "bar",
                Report::new()
                    .put("bandPadding", marks.bar.band_padding)
                    .opt("maxWidth", marks.bar.max_width)
                    .put("cornerRadius", marks.bar.corner_radius)
                    .done(),
            )
            .put(
                "line",
                Report::new()
                    .put("width", marks.line.width)
                    .put("pointRadius", marks.line.point_radius)
                    .done(),
            )
            .put(
                "point",
                Report::new()
                    .put("radius", marks.point.radius)
                    .put("opacity", marks.point.opacity)
                    .done(),
            )
            .done();
        let tooltip = &self.tooltip;
        let tooltip = Report::new()
            .put("background", hex(&tooltip.background))
            .put("text", hex(&tooltip.text))
            .opt("border", tooltip.border.as_ref().map(hex))
            .put("radius", tooltip.radius)
            .opt("fontSize", tooltip.font_size)
            .opt("shadow", tooltip.shadow.as_deref())
            .put("padding", tooltip.padding.as_str())
            .done();
        let diagnostics: Value = self
            .diagnostics
            .iter()
            .map(|note| {
                let level = match note.level {
                    Level::Info => "info",
                    Level::Warning => "warning",
                };
                Report::new()
                    .put("level", level)
                    .put("code", note.code)
                    .put("path", note.path.as_str())
                    .put("detail", note.detail.as_str())
                    .done()
            })
            .collect();
        let variables: Map<String, Value> = self
            .variables
            .iter()
            .map(|(name, value)| (name.clone(), Value::String(value.clone())))
            .collect();
        Report::new()
            .put("scheme", self.scheme.as_str())
            .put("mode", self.mode.as_str())
            .put("paint", self.paint.as_str())
            .put("radius", self.radius)
            .put("colors", colors)
            .put("typography", typography)
            .put("axis", axis)
            .put(
                "legend",
                Report::new()
                    .put("swatch", self.legend.swatch.as_str())
                    .put("swatchSize", self.legend.swatch_size)
                    .done(),
            )
            .put("marks", marks)
            .put(
                "selection",
                Report::new()
                    .put("color", hex(&self.selection.color))
                    .put("opacity", self.selection.opacity)
                    .put("strokeWidth", self.selection.stroke_width)
                    .done(),
            )
            .put("tooltip", tooltip)
            .put(
                "dataStates",
                Report::new()
                    .put("pending", self.data_states.pending.report())
                    .put("projected", self.data_states.projected.report())
                    .done(),
            )
            .put("variables", Value::Object(variables))
            .put("diagnostics", diagnostics)
            .done()
    }
}

fn custom_property(name: &str) -> bool {
    name.len() <= 66
        && name.strip_prefix("--").is_some_and(|rest| {
            !rest.is_empty()
                && rest
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        })
}

fn variable(text: &str) -> Option<(&str, Option<&str>)> {
    let body = text.trim().strip_prefix("var(")?.strip_suffix(')')?;
    Some(match body.split_once(',') {
        Some((name, fallback)) => (name.trim(), Some(fallback.trim())),
        None => (body.trim(), None),
    })
}

/// A color as an author writes it: the closed grammar, or a design system's
/// own custom property with the concrete color every other consumer uses.
pub(super) fn authored(text: &str) -> Result<(Color, Option<String>), &'static str> {
    const EXPECTED: &str = "expected a hex, rgb(), hsl() or named color, or var(--name, <color>)";
    match variable(text) {
        Some((name, fallback)) => {
            if !custom_property(name) {
                return Err("expected a custom property name such as --brand-blue");
            }
            let fallback = fallback
                .ok_or("a custom property needs a concrete fallback: var(--name, #rrggbb)")?;
            let color =
                Color::parse(fallback).ok_or("the var() fallback must be a concrete color")?;
            Ok((color, Some(name.to_owned())))
        }
        None => Color::parse(text)
            .map(|color| (color, None))
            .ok_or(EXPECTED),
    }
}

/// A font family list, or `var(--name, <list>)`.
pub(super) fn family(text: &str) -> Result<(String, Option<String>), &'static str> {
    let (list, external) = match variable(text) {
        Some((name, Some(fallback))) if custom_property(name) => (fallback, Some(name.to_owned())),
        Some(_) => return Err("a custom property needs a fallback list: var(--name, sans-serif)"),
        None => (text.trim(), None),
    };
    let plain = !list.is_empty()
        && list.len() <= 200
        && list
            .chars()
            .all(|c| c.is_alphanumeric() || " ,'\"_.-".contains(c));
    if plain {
        Ok((list.to_owned(), external))
    } else {
        Err("expected a font family list")
    }
}

/// Free CSS text a host assigns to one property: a shadow, a padding.
pub(super) fn safe_text(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    !text.trim().is_empty()
        && text.len() <= 160
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || " #(),.%-".contains(c))
        && !["url", "expression", "var"]
            .iter()
            .any(|word| lower.contains(word))
}

fn padding(text: &str) -> Option<String> {
    let parts: Vec<String> = text
        .split_whitespace()
        .map(|part| {
            part.strip_suffix("px")
                .unwrap_or(part)
                .parse::<f64>()
                .ok()
                .filter(|n| (0.0..=64.0).contains(n))
                .map(|n| format!("{n}px"))
        })
        .collect::<Option<_>>()?;
    matches!(parts.len(), 1..=4).then(|| parts.join(" "))
}

pub(super) fn join(prefix: &str, key: &str) -> String {
    if prefix.is_empty() {
        key.to_owned()
    } else {
        format!("{prefix}.{key}")
    }
}

fn reference(text: &str) -> Option<&str> {
    let name = text.strip_prefix('{')?.strip_suffix('}')?;
    (!name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-')))
    .then_some(name)
}

/// Flatten a token tree to dotted names. A group may be nested, and a leaf
/// may be a bare value or a design-token object with `$value`.
fn flatten(
    value: &Value,
    name: &str,
    depth: usize,
    out: &mut Tokens,
    path: &str,
) -> Result<(), ThemeError> {
    let at = || join(path, name);
    match value {
        Value::Object(fields) => match fields.get("$value") {
            Some(leaf @ (Value::String(_) | Value::Number(_))) => {
                out.insert(name.to_owned(), leaf.clone());
            }
            Some(_) => {
                return Err(ThemeError::new(
                    "invalidToken",
                    at(),
                    "expected text or a number",
                ))
            }
            None if depth == 8 => {
                return Err(ThemeError::new(
                    "invalidToken",
                    at(),
                    "tokens nest at most eight deep",
                ))
            }
            None => {
                for (key, child) in fields.iter().filter(|(key, _)| !key.starts_with('$')) {
                    flatten(child, &join(name, key), depth + 1, out, path)?;
                }
            }
        },
        Value::String(_) | Value::Number(_) if !name.is_empty() => {
            out.insert(name.to_owned(), value.clone());
        }
        _ => {
            return Err(ThemeError::new(
                "invalidToken",
                at(),
                "expected text, a number or a group",
            ))
        }
    }
    if out.len() > MAX_TOKENS {
        return Err(ThemeError::new(
            "tooManyTokens",
            path,
            "a theme carries at most 2048 tokens",
        ));
    }
    Ok(())
}

/// Replace every `{token}` in a value with what the token stands for.
pub(super) fn substitute(value: &mut Value, tokens: &Tokens, path: &str) -> Result<(), ThemeError> {
    match value {
        Value::String(text) => {
            let Some(mut name) = reference(text).map(str::to_owned) else {
                return Ok(());
            };
            for _ in 0..8 {
                let target = tokens.get(&name).ok_or_else(|| {
                    ThemeError::new("unknownToken", path, format!("no token named {name}"))
                })?;
                match target.as_str().and_then(reference) {
                    Some(next) => name = next.to_owned(),
                    None => {
                        *value = target.clone();
                        return Ok(());
                    }
                }
            }
            Err(ThemeError::new(
                "tokenCycle",
                path,
                "token aliases chain at most eight deep",
            ))
        }
        Value::Array(items) => items
            .iter_mut()
            .enumerate()
            .try_for_each(|(i, item)| substitute(item, tokens, &format!("{path}[{i}]"))),
        Value::Object(fields) => fields
            .iter_mut()
            .try_for_each(|(key, item)| substitute(item, tokens, &join(path, key))),
        _ => Ok(()),
    }
}

fn parse_layer(
    fields: Map<String, Value>,
    prefix: &str,
    tokens: &Tokens,
) -> Result<Layer, ThemeError> {
    let mut layer = Layer::default();
    for (key, mut value) in fields {
        let path = join(prefix, &key);
        substitute(&mut value, tokens, &path)?;
        match key.as_str() {
            "scheme" => layer.scheme = Some(Read::read(&value, &path)?),
            "radius" => layer.radius = Some(Read::read(&value, &path)?),
            "colors" => layer.colors = Read::read(&value, &path)?,
            "typography" => layer.typography = Read::read(&value, &path)?,
            "axis" => layer.axis = Read::read(&value, &path)?,
            "legend" => layer.legend = Read::read(&value, &path)?,
            "marks" => layer.marks = Read::read(&value, &path)?,
            "selection" => layer.selection = Read::read(&value, &path)?,
            "tooltip" => layer.tooltip = Read::read(&value, &path)?,
            "dataStates" => layer.data_states = Read::read(&value, &path)?,
            "accessibility" => layer.accessibility = Read::read(&value, &path)?,
            _ => {
                return Err(ThemeError::new(
                    "unknownField",
                    path,
                    "not part of the version 1 theme",
                ))
            }
        }
    }
    Ok(layer)
}

/// Whether an authored object has a member at a path such as
/// `colors.categorical[2]`.
fn member(fields: &Map<String, Value>, path: &str) -> bool {
    let mut at: Option<&Value> = None;
    for part in path.split('.') {
        let (key, index) = match part.split_once('[') {
            Some((key, rest)) => (key, rest.strip_suffix(']').and_then(|i| i.parse().ok())),
            None => (part, None::<usize>),
        };
        let found = match at {
            None => fields.get(key),
            Some(value) => value.get(key),
        };
        at = match (found, index) {
            (Some(list), Some(index)) => list.get(index),
            (found, _) => found,
        };
        if at.is_none() {
            return false;
        }
    }
    at.is_some()
}

/// Say which mode a refusal belongs to. A mode is resolved over the shared
/// theme, so the path alone would point at the shared member: it gains the
/// mode's prefix when the mode wrote the value, and the detail names the
/// mode when the shared value is only wrong as that mode reads it.
fn in_mode(mut error: ThemeError, name: &str, authored: Option<&Map<String, Value>>) -> ThemeError {
    match authored {
        Some(fields) if member(fields, &error.path) => {
            error.path = join(&join("modes", name), &error.path);
        }
        Some(_) => error.detail = format!("{} (in mode {name})", error.detail),
        None => {}
    }
    error
}

/// The built-in theme a chart has when it names none.
pub fn default_theme() -> &'static ResolvedTheme {
    static DEFAULT: OnceLock<ResolvedTheme> = OnceLock::new();
    DEFAULT.get_or_init(|| {
        resolve(&Value::String("semiotic".into())).expect("the built-in theme resolves")
    })
}

/// Resolve a preset name, a version 1 theme, or a Semiotic 3 theme object.
pub fn resolve(input: &Value) -> Result<ResolvedTheme, ThemeError> {
    let mut notes = Vec::new();
    let (mut doc, lenient) = match input {
        Value::String(name) => {
            let mut doc = Map::new();
            doc.insert("extends".into(), Value::String(name.clone()));
            (doc, false)
        }
        Value::Object(fields) => match fields.get("version") {
            None => (compat::upgrade(fields, &mut notes), true),
            Some(version) if version.as_u64() == Some(1) => (fields.clone(), false),
            Some(_) => {
                return Err(ThemeError::new(
                    "unsupportedVersion",
                    "version",
                    "this engine reads theme version 1",
                ))
            }
        },
        _ => {
            return Err(ThemeError::new(
                "invalidTheme",
                "",
                "expected a preset name or a theme object",
            ))
        }
    };
    doc.remove("version");
    let mut text = |key: &str| -> Result<Option<String>, ThemeError> {
        doc.remove(key)
            .map(|value| Read::read(&value, key))
            .transpose()
    };
    let extends =
        text("extends")?.unwrap_or_else(|| if lenient { "classic" } else { "semiotic" }.to_owned());
    let mode = text("mode")?;
    let (preset, implied) = presets::family(&extends).ok_or_else(|| {
        ThemeError::new(
            "unknownPreset",
            "extends",
            format!("expected one of {}", presets::NAMES),
        )
    })?;
    let paint = match doc.remove("paint") {
        Some(value) => Read::read(&value, "paint")?,
        None => PaintMode::Inline,
    };
    let mut tokens = Tokens::new();
    if let Some(value) = doc.remove("tokens") {
        flatten(&value, "", 0, &mut tokens, "tokens")?;
    }
    let mut modes = match doc.remove("modes") {
        Some(Value::Object(modes)) => modes,
        Some(_) => {
            return Err(ThemeError::new(
                "invalidField",
                "modes",
                "expected an object",
            ))
        }
        None => Map::new(),
    };
    if modes.len() > MAX_MODES {
        return Err(ThemeError::new(
            "tooManyModes",
            "modes",
            "a theme carries at most 16 modes",
        ));
    }
    if let Some(name) = modes.keys().find(|name| {
        name.is_empty()
            || name.len() > 32
            || !name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    }) {
        return Err(ThemeError::new(
            "invalidField",
            join("modes", name),
            "a mode name is 1 to 32 letters, digits, hyphens or underscores",
        ));
    }
    let dark = |scheme: Option<Scheme>| scheme == Some(Scheme::Dark);
    let mode = mode.unwrap_or_else(|| {
        if dark(implied) || doc.get("scheme").and_then(Value::as_str) == Some("dark") {
            "dark".to_owned()
        } else {
            "light".to_owned()
        }
    });
    if !modes.contains_key(&mode) && !matches!(mode.as_str(), "light" | "dark") {
        return Err(ThemeError::new(
            "unknownMode",
            "mode",
            format!("the theme defines no mode named {mode}"),
        ));
    }
    let build = |name: &str, fields: Option<Value>, notes: Vec<Diagnostic>| {
        let mut tokens = tokens.clone();
        let path = join("modes", name);
        let mut fields = match fields {
            Some(Value::Object(fields)) => Some(fields),
            Some(_) => return Err(ThemeError::new("invalidField", path, "expected an object")),
            None => None,
        };
        let authored = fields.clone();
        if let Some(value) = fields.as_mut().and_then(|fields| fields.remove("tokens")) {
            flatten(&value, "", 0, &mut tokens, &join(&path, "tokens"))?;
        }
        let base = parse_layer(doc.clone(), "", &tokens)?;
        let over = fields
            .map(|fields| parse_layer(fields, &path, &tokens))
            .transpose()?;
        let named = match name {
            "dark" => Some(Scheme::Dark),
            "light" => Some(Scheme::Light),
            _ => None,
        };
        let scheme = over
            .as_ref()
            .and_then(|layer| layer.scheme)
            .or(named)
            .or(base.scheme)
            .or(implied)
            .unwrap_or(Scheme::Light);
        let mut layer = presets::layer(preset, scheme);
        layer.overlay(base);
        if let Some(over) = over {
            layer.overlay(over);
        }
        finish(layer, scheme, name, paint, tokens, lenient, notes)
            .map_err(|error| in_mode(error, name, authored.as_ref()))
    };
    let active = modes.remove(&mode);
    let theme = build(&mode, active, notes)?;
    // A mode that is not in use is still part of the theme: check it now, so
    // switching modes later cannot be the first time it is read.
    for (name, fields) in modes {
        build(&name, Some(fields), Vec::new())?;
    }
    Ok(theme)
}

struct Finisher {
    lenient: bool,
    notes: Vec<Diagnostic>,
    backdrop: Color,
}

fn missing(path: &str) -> ThemeError {
    ThemeError::new("incompleteTheme", path, "the theme gives no value")
}

fn paint_at(path: &str, text: &str, backdrop: Color) -> Result<Paint, ThemeError> {
    let (color, external) =
        authored(text).map_err(|detail| ThemeError::new("invalidColor", path, detail))?;
    // Paint is opaque, so one six-digit value is correct in every consumer
    // and a contrast ratio is well defined.
    Ok(Paint::plain(color.over(backdrop), external))
}

impl Finisher {
    fn note(&mut self, level: Level, code: &'static str, path: &str, detail: String) {
        if self.notes.len() < MAX_DIAGNOSTICS {
            self.notes.push(Diagnostic {
                level,
                code,
                path: path.to_owned(),
                detail,
            });
        }
    }

    fn paint(&mut self, path: &str, text: Option<&str>, role: &str) -> Result<Paint, ThemeError> {
        let mut paint = paint_at(path, text.ok_or_else(|| missing(path))?, self.backdrop)?;
        paint.role = Some(role.to_owned());
        Ok(paint)
    }

    /// A role that follows another unless the theme sets it.
    fn derived(
        &mut self,
        path: &str,
        text: Option<&str>,
        role: &str,
        from: &Paint,
    ) -> Result<Paint, ThemeError> {
        match text {
            Some(_) => self.paint(path, text, role),
            None => Ok(Paint {
                role: Some(role.to_owned()),
                ..from.clone()
            }),
        }
    }

    fn bounded(
        &mut self,
        path: &str,
        value: Option<f64>,
        [lo, hi]: [f64; 2],
    ) -> Result<f64, ThemeError> {
        let value = value.ok_or_else(|| missing(path))?;
        if value >= lo && value <= hi {
            Ok(value)
        } else if self.lenient && value.is_finite() {
            self.note(
                Level::Warning,
                "clamped",
                path,
                format!("{value} is outside {lo} to {hi}"),
            );
            Ok(value.clamp(lo, hi))
        } else {
            Err(ThemeError::new(
                "outOfRange",
                path,
                format!("expected {lo} to {hi}"),
            ))
        }
    }

    fn px(&mut self, path: &str, value: Option<Px>, range: [f64; 2]) -> Result<f64, ThemeError> {
        self.bounded(path, value.map(|px| px.0), range)
    }

    fn family(
        &mut self,
        path: &str,
        text: Option<&str>,
        role: &'static str,
        from: Option<&Family>,
    ) -> Result<Family, ThemeError> {
        match (text, from) {
            (Some(text), _) => {
                let (list, external) =
                    family(text).map_err(|detail| ThemeError::new("invalidFont", path, detail))?;
                Ok(Family {
                    list,
                    external,
                    role,
                })
            }
            (None, Some(from)) => Ok(Family {
                role,
                ..from.clone()
            }),
            (None, None) => Err(missing(path)),
        }
    }

    fn ramp(&mut self, path: &str, ramp: Option<&Ramp>) -> Result<ResolvedRamp, ThemeError> {
        match ramp.ok_or_else(|| missing(path))? {
            Ramp::Named(name)
                if !name.is_empty()
                    && name.len() <= 32
                    && name.chars().all(|c| c.is_ascii_alphanumeric()) =>
            {
                Ok(ResolvedRamp::Named(name.clone()))
            }
            Ramp::Named(_) => Err(ThemeError::new(
                "invalidField",
                path,
                "expected a scheme name",
            )),
            Ramp::Stops(stops) if (2..=32).contains(&stops.len()) => stops
                .iter()
                .enumerate()
                .map(|(i, stop)| paint_at(&format!("{path}[{i}]"), stop, self.backdrop))
                .collect::<Result<_, _>>()
                .map(ResolvedRamp::Stops),
            Ramp::Stops(_) => Err(ThemeError::new(
                "outOfRange",
                path,
                "expected 2 to 32 colors",
            )),
        }
    }

    fn look(&mut self, path: &str, layer: Option<&LookLayer>) -> Result<Look, ThemeError> {
        let Some(layer) = layer else {
            return Ok(Look::default());
        };
        let backdrop = self.backdrop;
        let hollow = match layer.fill.as_deref() {
            None => false,
            Some("none") => true,
            Some(_) => {
                return Err(ThemeError::new(
                    "invalidField",
                    join(path, "fill"),
                    "a state keeps the mark's color; only none is accepted",
                ))
            }
        };
        let stroke = match layer.stroke.as_deref() {
            None => None,
            Some("mark") => Some(LookStroke::Mark),
            Some(text) => Some(LookStroke::Paint(paint_at(
                &join(path, "stroke"),
                text,
                backdrop,
            )?)),
        };
        let texture = layer
            .pattern
            .as_ref()
            .map(|input| {
                Texture::resolve(
                    input,
                    &join(path, "pattern"),
                    &mut |at, text| paint_at(at, text, backdrop),
                    &mut self.notes,
                )
            })
            .transpose()?;
        let unit = |finisher: &mut Self, key: &str, value: Option<f64>| {
            value
                .map(|value| finisher.bounded(&join(path, key), Some(value), [0.0, 1.0]))
                .transpose()
        };
        Ok(Look {
            hollow,
            fill_opacity: unit(self, "fillOpacity", layer.fill_opacity)?,
            stroke_opacity: unit(self, "strokeOpacity", layer.stroke_opacity)?,
            stroke,
            stroke_width: layer
                .stroke_width
                .map(|width| self.px(&join(path, "strokeWidth"), Some(width), [0.0, 16.0]))
                .transpose()?,
            dash: layer.stroke_dasharray.clone(),
            radius: layer
                .radius
                .map(|radius| self.bounded(&join(path, "radius"), Some(radius), [0.25, 4.0]))
                .transpose()?,
            texture,
        })
    }

    fn looks(&mut self, path: &str, layer: &LookSetLayer) -> Result<LookSet, ThemeError> {
        Ok(LookSet {
            fill: self.look(&join(path, "fill"), layer.fill.as_ref())?,
            line: self.look(&join(path, "line"), layer.line.as_ref())?,
            point: self.look(&join(path, "point"), layer.point.as_ref())?,
        })
    }

    /// Report, or repair, a color that is too close to what it is drawn on.
    fn contrast(
        &mut self,
        policy: ContrastPolicy,
        paint: &mut Paint,
        path: &str,
        against: Color,
        goal: u32,
    ) {
        if policy == ContrastPolicy::Off || paint.color.meets(against, goal) {
            return;
        }
        let ratio = paint.color.contrast_hundredths(against);
        let wanted = f64::from(goal) / 100.0;
        let measured = format!(
            "{} is {}.{:02}:1 against {}",
            paint.color.hex(),
            ratio / 100,
            ratio % 100,
            against.hex()
        );
        if policy == ContrastPolicy::Enforce {
            paint.color = paint.color.ensure_contrast(against, goal);
            self.note(
                Level::Info,
                "contrastAdjusted",
                path,
                format!(
                    "{measured}; drawn as {} to reach {wanted}:1",
                    paint.color.hex()
                ),
            );
        } else {
            self.note(
                Level::Warning,
                "lowContrast",
                path,
                format!("{measured}; {wanted}:1 is expected"),
            );
        }
    }
}

fn finish(
    layer: Layer,
    scheme: Scheme,
    mode: &str,
    paint: PaintMode,
    tokens: Tokens,
    lenient: bool,
    notes: Vec<Diagnostic>,
) -> Result<ResolvedTheme, ThemeError> {
    let floor = match scheme {
        Scheme::Light => Color::WHITE,
        Scheme::Dark => Color::rgb(0x12, 0x1d, 0x28),
    };
    let c = &layer.colors;
    let background = match c.background.as_deref() {
        None => None,
        Some(text) => {
            let (color, external) = authored(text)
                .map_err(|detail| ThemeError::new("invalidColor", "colors.background", detail))?;
            (color.a != 0).then(|| Paint {
                color: color.over(floor),
                external,
                role: Some("bg".into()),
            })
        }
    };
    let under = background.as_ref().map_or(floor, |paint| paint.color);
    let mut surface = paint_at(
        "colors.surface",
        c.surface
            .as_deref()
            .ok_or_else(|| missing("colors.surface"))?,
        under,
    )?;
    surface.role = Some("surface".into());
    // Contrast is measured against the chart's own backdrop, or the surface
    // the theme says it sits on when the chart is transparent.
    let backdrop = background
        .as_ref()
        .map_or(surface.color, |paint| paint.color);
    let mut f = Finisher {
        lenient,
        notes,
        backdrop,
    };
    macro_rules! role {
        ($field:ident, $key:literal, $role:literal) => {
            f.paint(concat!("colors.", $key), c.$field.as_deref(), $role)?
        };
        ($field:ident, $key:literal, $role:literal, $from:expr) => {
            f.derived(concat!("colors.", $key), c.$field.as_deref(), $role, $from)?
        };
    }
    let mut text = role!(text, "text", "text");
    let mut text_secondary = role!(text_secondary, "textSecondary", "text-secondary");
    let mut primary = role!(primary, "primary", "primary");
    let secondary = role!(secondary, "secondary", "secondary", &primary);
    let border = role!(border, "border", "border");
    let grid = role!(grid, "grid", "grid");
    let cell_border = role!(cell_border, "cellBorder", "cell-border", &border);
    let annotation = role!(
        annotation,
        "annotation",
        "annotation-color",
        &text_secondary
    );
    let mut success = role!(success, "success", "success");
    let mut warning = role!(warning, "warning", "warning");
    let mut danger = role!(danger, "danger", "danger");
    let mut error = role!(error, "error", "error", &danger);
    let mut info = role!(info, "info", "info", &primary);
    let neutral = role!(neutral, "neutral", "neutral", &text_secondary);

    let access = &layer.accessibility;
    let high = access.high_contrast == Some(true);
    let policy = if high {
        ContrastPolicy::Enforce
    } else {
        access.contrast.unwrap_or(ContrastPolicy::Report)
    };
    let (text_goal, ink_goal) = if high { (700, 450) } else { (450, 300) };

    let authored_palette;
    let palette: &[String] = if access.color_blind_safe == Some(true) {
        authored_palette = presets::COLOR_BLIND_SAFE
            .iter()
            .enumerate()
            .map(|(i, color)| {
                // The last entry is black, which a dark backdrop would hide.
                if i == 7 && scheme == Scheme::Dark {
                    "#ffffff"
                } else {
                    *color
                }
                .to_owned()
            })
            .collect::<Vec<_>>();
        &authored_palette
    } else {
        c.categorical
            .as_deref()
            .ok_or_else(|| missing("colors.categorical"))?
    };
    if !(1..=64).contains(&palette.len()) {
        return Err(ThemeError::new(
            "outOfRange",
            "colors.categorical",
            "expected 1 to 64 colors",
        ));
    }
    let mut categorical = palette
        .iter()
        .enumerate()
        .map(|(i, color)| {
            f.paint(
                &format!("colors.categorical[{i}]"),
                Some(color.as_str()),
                &format!("category-{}", i + 1),
            )
        })
        .collect::<Result<Vec<_>, _>>()?;
    let sequential = f.ramp("colors.sequential", c.sequential.as_ref())?;
    let diverging = f.ramp("colors.diverging", c.diverging.as_ref())?;

    let t = &layer.typography;
    let font_family = f.family(
        "typography.fontFamily",
        t.font_family.as_deref(),
        "font-family",
        None,
    )?;
    let typography = Typography {
        title_font_family: f.family(
            "typography.titleFontFamily",
            t.title_font_family.as_deref(),
            "title-font-family",
            Some(&font_family),
        )?,
        tick_font_family: f.family(
            "typography.tickFontFamily",
            t.tick_font_family.as_deref(),
            "tick-font-family",
            Some(&font_family),
        )?,
        legend_font_family: f.family(
            "typography.legendFontFamily",
            t.legend_font_family.as_deref(),
            "legend-font-family",
            Some(&font_family),
        )?,
        font_family,
        title_size: f.px("typography.titleSize", t.title_size, [6.0, 96.0])?,
        title_weight: t.title_weight.map_or(600, |weight| weight.0),
        label_size: f.px("typography.labelSize", t.label_size, [6.0, 96.0])?,
        tick_size: f.px("typography.tickSize", t.tick_size, [6.0, 96.0])?,
        legend_size: f.px(
            "typography.legendSize",
            t.legend_size.or(t.label_size),
            [6.0, 96.0],
        )?,
        legend_weight: t.legend_weight.map_or(400, |weight| weight.0),
    };

    let a = &layer.axis;
    let mut line_color = f.derived(
        "axis.line.color",
        a.line.color.as_deref(),
        "axis-line",
        &border,
    )?;
    let mut tick_color = f.derived(
        "axis.tick.color",
        a.tick.color.as_deref(),
        "axis-tick",
        &line_color,
    )?;
    let mut baseline_color = f.derived(
        "axis.baseline.color",
        a.baseline.color.as_deref(),
        "axis-baseline",
        &line_color,
    )?;
    let grid_color = f.derived("axis.grid.color", a.grid.color.as_deref(), "grid", &grid)?;
    let width = [0.0, 16.0];
    let line_visible = a.line.visible.unwrap_or(true);
    let tick_visible = a.tick.visible.unwrap_or(true);
    let baseline_visible = a.baseline.visible.unwrap_or(true);
    let line_width = f.px("axis.line.width", a.line.width, width)?;
    let tick_width = f.px("axis.tick.width", a.tick.width, width)?;
    let tick_length = f.px("axis.tick.length", a.tick.length, [0.0, 32.0])?;
    let grid_width = f.px("axis.grid.width", a.grid.width, width)?;
    let baseline_width = f.px("axis.baseline.width", a.baseline.width, width)?;

    let m = &layer.marks;
    let marks = Marks {
        bar: BarMarks {
            band_padding: f.bounded("marks.bar.bandPadding", m.bar.band_padding, [0.0, 0.9])?,
            max_width: m
                .bar
                .max_width
                .map(|px| f.px("marks.bar.maxWidth", Some(px), [1.0, 4096.0]))
                .transpose()?,
            corner_radius: f.px("marks.bar.cornerRadius", m.bar.corner_radius, [0.0, 64.0])?,
        },
        line: LineMarks {
            width: f.px("marks.line.width", m.line.width, [0.25, 32.0])?,
            point_radius: f.px("marks.line.pointRadius", m.line.point_radius, [0.5, 32.0])?,
        },
        point: PointMarks {
            radius: f.px("marks.point.radius", m.point.radius, [0.5, 64.0])?,
            opacity: f.bounded("marks.point.opacity", m.point.opacity, [0.0, 1.0])?,
        },
    };

    let mut focus = role!(focus, "focus", "focus", &primary);
    let s = &layer.selection;
    let mut selection_color = f.derived(
        "selection.color",
        s.color.as_deref(),
        "selection-color",
        &primary,
    )?;
    let selection_opacity = f.bounded("selection.opacity", s.opacity, [0.0, 1.0])?;
    let selection_width = f.px("selection.strokeWidth", s.stroke_width, [0.0, 16.0])?;

    let tip = &layer.tooltip;
    let tooltip_background = f.paint(
        "tooltip.background",
        tip.background.as_deref(),
        "tooltip-bg",
    )?;
    let mut tooltip_text = paint_at(
        "tooltip.text",
        tip.text.as_deref().ok_or_else(|| missing("tooltip.text"))?,
        tooltip_background.color,
    )?;
    tooltip_text.role = Some("tooltip-text".into());
    let tooltip_border = tip
        .border
        .as_deref()
        .map(|text| f.paint("tooltip.border", Some(text), "tooltip-border"))
        .transpose()?;
    let radius = f.px("radius", layer.radius, [0.0, 64.0])?;
    let tooltip_radius = f.px("tooltip.radius", tip.radius.or(layer.radius), [0.0, 64.0])?;
    let tooltip_font_size = tip
        .font_size
        .map(|px| f.px("tooltip.fontSize", Some(px), [6.0, 48.0]))
        .transpose()?;
    let shadow = match tip.shadow.as_deref() {
        Some(text) if safe_text(text) => Some(text.to_owned()),
        Some(_) => {
            return Err(ThemeError::new(
                "invalidField",
                "tooltip.shadow",
                "expected a CSS shadow",
            ))
        }
        None => None,
    };
    let tooltip_padding = tip
        .padding
        .as_deref()
        .map_or(Some("4px 8px".to_owned()), padding)
        .ok_or_else(|| {
            ThemeError::new(
                "invalidField",
                "tooltip.padding",
                "expected one to four pixel lengths",
            )
        })?;

    let data_states = DataStates {
        pending: f.looks("dataStates.pending", &layer.data_states.pending)?,
        projected: f.looks("dataStates.projected", &layer.data_states.projected)?,
    };

    f.contrast(policy, &mut text, "colors.text", backdrop, text_goal);
    f.contrast(
        policy,
        &mut text_secondary,
        "colors.textSecondary",
        backdrop,
        text_goal,
    );
    f.contrast(policy, &mut primary, "colors.primary", backdrop, ink_goal);
    for (i, color) in categorical.iter_mut().enumerate() {
        f.contrast(
            policy,
            color,
            &format!("colors.categorical[{i}]"),
            backdrop,
            ink_goal,
        );
    }
    f.contrast(policy, &mut success, "colors.success", backdrop, ink_goal);
    f.contrast(policy, &mut warning, "colors.warning", backdrop, ink_goal);
    f.contrast(policy, &mut danger, "colors.danger", backdrop, ink_goal);
    f.contrast(policy, &mut error, "colors.error", backdrop, ink_goal);
    f.contrast(policy, &mut info, "colors.info", backdrop, ink_goal);
    if line_visible {
        f.contrast(
            policy,
            &mut line_color,
            "axis.line.color",
            backdrop,
            ink_goal,
        );
    }
    if tick_visible {
        f.contrast(
            policy,
            &mut tick_color,
            "axis.tick.color",
            backdrop,
            ink_goal,
        );
    }
    if baseline_visible {
        f.contrast(
            policy,
            &mut baseline_color,
            "axis.baseline.color",
            backdrop,
            ink_goal,
        );
    }
    f.contrast(policy, &mut focus, "colors.focus", backdrop, ink_goal);
    f.contrast(
        policy,
        &mut selection_color,
        "selection.color",
        backdrop,
        ink_goal,
    );
    f.contrast(
        policy,
        &mut tooltip_text,
        "tooltip.text",
        tooltip_background.color,
        text_goal,
    );

    let colors = Colors {
        background,
        surface,
        text,
        text_secondary,
        primary,
        secondary,
        border,
        grid,
        cell_border,
        focus,
        annotation,
        success,
        warning,
        danger,
        error,
        info,
        neutral,
        categorical,
        sequential,
        diverging,
    };
    let axis = Axis {
        line: Stroke {
            color: line_color,
            width: line_width,
            visible: line_visible,
        },
        tick: TickMarks {
            color: tick_color,
            width: tick_width,
            length: tick_length,
            visible: tick_visible,
        },
        grid: GridLines {
            color: grid_color,
            width: grid_width,
            dash: a.grid.dash.clone().filter(|dash| !dash.0.is_empty()),
            visible: a.grid.visible.unwrap_or(false),
        },
        baseline: Stroke {
            color: baseline_color,
            width: baseline_width,
            visible: baseline_visible,
        },
    };
    let legend = Legend {
        swatch: layer.legend.swatch.unwrap_or(Swatch::Mark),
        swatch_size: f.px("legend.swatchSize", layer.legend.swatch_size, [2.0, 48.0])?,
    };
    let selection = Selection {
        color: selection_color,
        opacity: selection_opacity,
        stroke_width: selection_width,
    };
    let tooltip = Tooltip {
        background: tooltip_background,
        text: tooltip_text,
        border: tooltip_border,
        radius: tooltip_radius,
        font_size: tooltip_font_size,
        shadow,
        padding: tooltip_padding,
    };

    let mut theme = ResolvedTheme {
        scheme,
        mode: mode.to_owned(),
        paint,
        radius,
        colors,
        typography,
        axis,
        legend,
        marks,
        selection,
        tooltip,
        data_states,
        variables: BTreeMap::new(),
        diagnostics: f.notes,
        tokens,
        backdrop,
    };
    theme.variables = theme.custom_properties();
    Ok(theme)
}

impl ResolvedTheme {
    /// The color a series is drawn in when nothing assigns it one.
    pub fn series(&self) -> &Paint {
        &self.colors.primary
    }

    /// The color for a category's position in the chart's category order.
    pub fn category(&self, index: usize) -> &Paint {
        &self.colors.categorical[index % self.colors.categorical.len()]
    }

    pub(super) fn tokens(&self) -> &Tokens {
        &self.tokens
    }

    fn paints(&self) -> Vec<&Paint> {
        let c = &self.colors;
        let mut paints = vec![
            &c.surface,
            &c.text,
            &c.text_secondary,
            &c.primary,
            &c.secondary,
            &c.border,
            &c.grid,
            &c.cell_border,
            &c.focus,
            &c.annotation,
            &c.success,
            &c.warning,
            &c.danger,
            &c.error,
            &c.info,
            &c.neutral,
            &self.axis.line.color,
            &self.axis.tick.color,
            &self.axis.baseline.color,
            &self.selection.color,
            &self.tooltip.background,
            &self.tooltip.text,
        ];
        paints.extend(&c.background);
        paints.extend(&self.tooltip.border);
        paints.extend(&c.categorical);
        paints
    }

    /// Resolve one authored color in this theme's scope: a `{token}`, a role
    /// named by its custom property (`var(--semiotic-danger)`), or any color
    /// the theme grammar accepts.
    pub fn paint(&self, path: &str, text: &str) -> Result<Paint, ThemeError> {
        let mut value = Value::String(text.to_owned());
        substitute(&mut value, &self.tokens, path)?;
        let text = value
            .as_str()
            .ok_or_else(|| ThemeError::new("invalidColor", path, "expected a color"))?;
        if let Some(role) = variable(text).and_then(|(name, _)| self.role(name)) {
            return Ok(role.clone());
        }
        paint_at(path, text, self.backdrop)
    }

    /// The paint a `--semiotic-*` custom property stands for in this theme.
    pub fn role(&self, property: &str) -> Option<&Paint> {
        let role = property.strip_prefix("--semiotic-")?;
        self.paints()
            .into_iter()
            .find(|paint| paint.role.as_deref() == Some(role))
    }

    fn custom_properties(&self) -> BTreeMap<String, String> {
        let mut out = BTreeMap::new();
        let mut set = |role: &str, value: String| {
            out.insert(format!("--semiotic-{role}"), value);
        };
        for paint in self.paints() {
            if let Some(role) = &paint.role {
                set(role, paint.value());
            }
        }
        if self.colors.background.is_none() {
            set("bg", "transparent".into());
        }
        let t = &self.typography;
        for family in [
            &t.font_family,
            &t.title_font_family,
            &t.tick_font_family,
            &t.legend_font_family,
        ] {
            set(family.role, family.value());
        }
        let px = |value: f64| format!("{value}px");
        set("title-font-size", px(t.title_size));
        set("title-font-weight", t.title_weight.to_string());
        set("axis-label-font-size", px(t.label_size));
        set("tick-font-size", px(t.tick_size));
        set("legend-font-size", px(t.legend_size));
        set("legend-font-weight", t.legend_weight.to_string());
        set("selection-opacity", self.selection.opacity.to_string());
        set("border-radius", px(self.radius));
        set("tooltip-radius", px(self.tooltip.radius));
        set("tooltip-padding", self.tooltip.padding.clone());
        if let Some(size) = self.tooltip.font_size {
            set("tooltip-font-size", px(size));
        }
        if let Some(shadow) = &self.tooltip.shadow {
            set("tooltip-shadow", shadow.clone());
        }
        out
    }
}
