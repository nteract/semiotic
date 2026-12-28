//! Declarative style rules: `{ when, style }` pairs evaluated per record.
//!
//! Every rule that matches a record
//! contributes its style in list order, so for any one property the last
//! matching rule wins.
use super::model::{object, unknown, wrong, Dash, DataState, Read, TextureInput};
use super::resolve::{
    join, substitute, Diagnostic, LookSet, LookStroke, Paint, ResolvedTheme, ThemeError,
};
use super::texture::Texture;
use serde_json::Value;
use std::fmt::{self, Write};

const MAX_RULES: usize = 64;
const RULE: &str = "not part of a style rule";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Channel {
    X,
    Y,
    Value,
}

#[derive(Clone, Debug, PartialEq)]
enum Scalar {
    Number(f64),
    Text(String),
}

impl Read for Scalar {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        match value {
            Value::Number(number) => Ok(Self::Number(number.as_f64().unwrap_or(f64::NAN))),
            Value::String(text) => Ok(Self::Text(text.clone())),
            _ => wrong(path, "expected a number or text"),
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
struct Threshold {
    axis: Option<Channel>,
    field: Option<String>,
    gt: Option<f64>,
    gte: Option<f64>,
    lt: Option<f64>,
    lte: Option<f64>,
    eq: Option<Scalar>,
    ne: Option<Scalar>,
    within: Option<[f64; 2]>,
    outside: Option<[f64; 2]>,
    among: Option<Vec<Scalar>>,
}

impl Read for Threshold {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        let mut out = Self::default();
        for (key, value) in object(value, path)? {
            let at = join(path, key);
            match key.as_str() {
                "axis" => {
                    out.axis = Some(match value.as_str() {
                        Some("x") => Channel::X,
                        Some("y") => Channel::Y,
                        Some("value") => Channel::Value,
                        _ => return wrong(&at, "expected \"x\" | \"y\" | \"value\""),
                    })
                }
                "field" => out.field = Some(Read::read(value, &at)?),
                "gt" => out.gt = Some(Read::read(value, &at)?),
                "gte" => out.gte = Some(Read::read(value, &at)?),
                "lt" => out.lt = Some(Read::read(value, &at)?),
                "lte" => out.lte = Some(Read::read(value, &at)?),
                "eq" => out.eq = Some(Read::read(value, &at)?),
                "ne" => out.ne = Some(Read::read(value, &at)?),
                "within" => out.within = Some(Read::read(value, &at)?),
                "outside" => out.outside = Some(Read::read(value, &at)?),
                "in" => {
                    let Value::Array(items) = value else {
                        return wrong(&at, "expected a list");
                    };
                    out.among = Some(
                        items
                            .iter()
                            .enumerate()
                            .map(|(i, item)| Scalar::read(item, &format!("{at}[{i}]")))
                            .collect::<Result<_, _>>()?,
                    );
                }
                _ => return Err(unknown(path, key, RULE)),
            }
        }
        Ok(out)
    }
}

#[derive(Clone, Debug, PartialEq)]
enum When {
    Always(bool),
    Threshold(Box<Threshold>),
}

#[derive(Default)]
struct StyleInput {
    fill: Option<String>,
    fill_opacity: Option<f64>,
    stroke_opacity: Option<f64>,
    pattern: Option<Option<TextureInput>>,
    data_state: Option<DataState>,
    stroke: Option<String>,
    stroke_width: Option<f64>,
    stroke_dasharray: Option<Dash>,
    opacity: Option<f64>,
    radius: Option<f64>,
}

impl Read for StyleInput {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        let mut out = Self::default();
        for (key, value) in object(value, path)? {
            let at = join(path, key);
            match key.as_str() {
                "fill" => out.fill = Some(Read::read(value, &at)?),
                "fillOpacity" => out.fill_opacity = Some(Read::read(value, &at)?),
                "pattern" => {
                    out.pattern = Some(if value.as_str() == Some("none") {
                        None
                    } else {
                        Some(Read::read(value, &at)?)
                    });
                }
                "dataState" => out.data_state = Some(Read::read(value, &at)?),
                "stroke" => out.stroke = Some(Read::read(value, &at)?),
                "strokeOpacity" => out.stroke_opacity = Some(Read::read(value, &at)?),
                "strokeWidth" => out.stroke_width = Some(Read::read(value, &at)?),
                "strokeDasharray" => out.stroke_dasharray = Some(Read::read(value, &at)?),
                "opacity" => out.opacity = Some(Read::read(value, &at)?),
                "radius" => out.radius = Some(Read::read(value, &at)?),
                _ => return Err(unknown(path, key, RULE)),
            }
        }
        Ok(out)
    }
}

struct RuleInput {
    when: When,
    style: StyleInput,
}

impl Read for RuleInput {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        let (mut when, mut style) = (None, None);
        for (key, value) in object(value, path)? {
            let at = join(path, key);
            match (key.as_str(), value) {
                ("when", Value::Bool(always)) => when = Some(When::Always(*always)),
                ("when", _) => when = Some(When::Threshold(Box::new(Read::read(value, &at)?))),
                ("style", _) => style = Some(Read::read(value, &at)?),
                _ => return Err(unknown(path, key, RULE)),
            }
        }
        match (when, style) {
            (Some(when), Some(style)) => Ok(Self { when, style }),
            _ => Err(ThemeError::new(
                "invalidRule",
                path,
                "a rule needs both when and style",
            )),
        }
    }
}

/// What the matching rules ask of one mark. Every field is optional; an
/// inner `None` clears what an earlier rule set.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Patch {
    fill: Option<Paint>,
    fill_opacity: Option<f64>,
    stroke_opacity: Option<f64>,
    texture: Option<Option<Texture>>,
    state: Option<DataState>,
    stroke: Option<Option<Paint>>,
    stroke_width: Option<f64>,
    dash: Option<Dash>,
    opacity: Option<f64>,
    radius: Option<f64>,
}

impl Patch {
    fn overlay(&mut self, over: &Self) {
        macro_rules! take {
            ($($field:ident),*) => {
                $(if over.$field.is_some() { self.$field = over.$field.clone(); })*
            };
        }
        take!(
            fill,
            fill_opacity,
            stroke_opacity,
            texture,
            state,
            stroke,
            stroke_width,
            dash,
            opacity,
            radius
        );
    }

    pub fn state(&self) -> DataState {
        self.state.unwrap_or(DataState::Settled)
    }
}

/// The fields of one record a rule can test.
#[derive(Clone, Copy, Debug, Default)]
pub struct Datum<'a> {
    pub id: &'a str,
    /// The primary value: a bar's value, a point's y.
    pub value: Option<f64>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub category: Option<&'a str>,
    pub index: usize,
}

enum Operand<'a> {
    Number(f64),
    Text(&'a str),
}

impl Threshold {
    fn operand<'a>(&self, datum: &Datum<'a>) -> Option<Operand<'a>> {
        let number = |value: Option<f64>| value.map(Operand::Number);
        if let Some(axis) = self.axis {
            return number(match axis {
                Channel::X => datum.x,
                Channel::Y => datum.y,
                Channel::Value => datum.value,
            });
        }
        match self.field.as_deref() {
            None | Some("value") => number(datum.value),
            Some("x") => number(datum.x),
            Some("y") => number(datum.y),
            Some("index") => Some(Operand::Number(datum.index as f64)),
            Some("id") => Some(Operand::Text(datum.id)),
            Some("category") => datum.category.map(Operand::Text),
            Some(_) => None,
        }
    }

    fn holds(&self, datum: &Datum) -> bool {
        let Some(operand) = self.operand(datum) else {
            return false;
        };
        let same = |scalar: &Scalar| match (&operand, scalar) {
            (Operand::Number(a), Scalar::Number(b)) => a == b,
            (Operand::Text(a), Scalar::Text(b)) => a == b,
            _ => false,
        };
        let ordered = |test: &dyn Fn(f64) -> bool| match operand {
            Operand::Number(value) => test(value),
            Operand::Text(_) => false,
        };
        self.gt.is_none_or(|n| ordered(&|v| v > n))
            && self.gte.is_none_or(|n| ordered(&|v| v >= n))
            && self.lt.is_none_or(|n| ordered(&|v| v < n))
            && self.lte.is_none_or(|n| ordered(&|v| v <= n))
            && self.eq.as_ref().is_none_or(same)
            && self.ne.as_ref().is_none_or(|scalar| !same(scalar))
            && self
                .within
                .is_none_or(|[lo, hi]| ordered(&|v| v >= lo && v <= hi))
            && self
                .outside
                .is_none_or(|[lo, hi]| ordered(&|v| v < lo || v > hi))
            && self.among.as_ref().is_none_or(|set| set.iter().any(same))
    }
}

struct Rule {
    when: When,
    patch: Patch,
}

/// A compiled rule list.
#[derive(Default)]
pub struct StyleRules {
    rules: Vec<Rule>,
    pub diagnostics: Vec<Diagnostic>,
}

fn unit(
    path: &str,
    key: &str,
    value: Option<f64>,
    [lo, hi]: [f64; 2],
) -> Result<Option<f64>, ThemeError> {
    match value {
        Some(value) if !(value >= lo && value <= hi) => Err(ThemeError::new(
            "outOfRange",
            format!("{path}.{key}"),
            format!("expected {lo} to {hi}"),
        )),
        value => Ok(value),
    }
}

impl StyleRules {
    /// A theme may dress the baseline even when no thresholds were supplied.
    pub fn baseline(theme: &ResolvedTheme) -> Option<Self> {
        (theme.data_states.settled != LookSet::default()).then(|| Self {
            rules: vec![Rule {
                when: When::Always(true),
                patch: Patch {
                    state: Some(DataState::Settled),
                    ..Default::default()
                },
            }],
            ..Default::default()
        })
    }

    /// Compile `styleRules` against a resolved theme. `fields` are the record
    /// fields this chart can test; a rule naming any other is refused, so a
    /// typo cannot silently match nothing.
    pub fn compile(
        input: &Value,
        theme: &ResolvedTheme,
        fields: &[&str],
    ) -> Result<Self, ThemeError> {
        let mut input = input.clone();
        substitute(&mut input, theme.tokens(), "styleRules")?;
        let Value::Array(items) = input else {
            return Err(ThemeError::new(
                "invalidRules",
                "styleRules",
                "expected a list of rules",
            ));
        };
        if items.len() > MAX_RULES {
            return Err(ThemeError::new(
                "tooManyRules",
                "styleRules",
                "a chart carries at most 64 style rules",
            ));
        }
        let mut compiled = Self::baseline(theme).unwrap_or_default();
        for (i, item) in items.into_iter().enumerate() {
            let path = format!("styleRules[{i}]");
            let rule = RuleInput::read(&item, &path)?;
            let field = match &rule.when {
                When::Threshold(threshold) if threshold.axis.is_none() => threshold.field.as_ref(),
                _ => None,
            };
            if let Some(field) = field {
                if !fields.contains(&field.as_str()) {
                    return Err(ThemeError::new(
                        "unknownField",
                        format!("{path}.when.field"),
                        format!("this chart's records have {}", fields.join(", ")),
                    ));
                }
            }
            let patch = compiled.patch(rule.style, &format!("{path}.style"), theme)?;
            compiled.rules.push(Rule {
                when: rule.when,
                patch,
            });
        }
        Ok(compiled)
    }

    fn patch(
        &mut self,
        style: StyleInput,
        path: &str,
        theme: &ResolvedTheme,
    ) -> Result<Patch, ThemeError> {
        let paint = |at: &str, text: &str| theme.paint(at, text);
        let mut patch = Patch {
            fill_opacity: unit(path, "fillOpacity", style.fill_opacity, [0.0, 1.0])?,
            stroke_opacity: unit(path, "strokeOpacity", style.stroke_opacity, [0.0, 1.0])?,
            state: style.data_state,
            stroke_width: unit(path, "strokeWidth", style.stroke_width, [0.0, 32.0])?,
            dash: style.stroke_dasharray,
            opacity: unit(path, "opacity", style.opacity, [0.0, 1.0])?,
            radius: unit(path, "radius", style.radius, [0.5, 64.0])?,
            ..Default::default()
        };
        patch.stroke = match style.stroke.as_deref() {
            None => None,
            Some("none") => Some(None),
            Some(text) => Some(Some(paint(&format!("{path}.stroke"), text)?)),
        };
        if let Some(text) = style.fill {
            patch.fill = Some(paint(&format!("{path}.fill"), &text)?);
        }
        if let Some(pattern) = style.pattern {
            patch.texture = Some(
                pattern
                    .as_ref()
                    .map(|input| {
                        Texture::resolve(
                            input,
                            &format!("{path}.pattern"),
                            &mut |at, text| paint(at, text),
                            &mut self.diagnostics,
                        )
                    })
                    .transpose()?,
            );
        }
        Ok(patch)
    }

    pub fn is_empty(&self) -> bool {
        self.rules.is_empty()
    }

    /// The merged style for one record, or `None` when no rule sets anything.
    pub fn style(&self, datum: &Datum) -> Option<Patch> {
        let mut merged: Option<Patch> = None;
        for rule in &self.rules {
            let matched = match &rule.when {
                When::Always(always) => *always,
                When::Threshold(threshold) => threshold.holds(datum),
            };
            if matched {
                merged
                    .get_or_insert_with(Patch::default)
                    .overlay(&rule.patch);
            }
        }
        merged.filter(|patch| *patch != Patch::default())
    }
}

/// How a mark shows a state: as an area, a stroke, or a point.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MarkKind {
    Fill,
    Line,
    Point,
}

/// The attributes one mark is drawn with, beyond what its layer supplies.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Painted {
    pub fill: Option<String>,
    pub fill_opacity: Option<f64>,
    pub stroke: Option<String>,
    /// Some hosts resolve series colors after the engine computes rules.
    pub stroke_from_mark: bool,
    pub stroke_width: Option<f64>,
    pub stroke_opacity: Option<f64>,
    pub dash: Option<String>,
    pub opacity: Option<f64>,
    /// The point's radius in pixels, when it differs from the theme's.
    pub radius: Option<f64>,
    pub texture: Option<Texture>,
    pub state: DataState,
    /// The mark's own color, which a texture or a `mark` outline draws in.
    pub color: String,
}

impl Default for DataState {
    fn default() -> Self {
        Self::Settled
    }
}

impl Painted {
    /// Resolve a mark's paint from its rules and the theme's look for its
    /// state. A key a rule sets wins over what the state implies.
    pub fn resolve(
        kind: MarkKind,
        patch: Option<&Patch>,
        theme: &ResolvedTheme,
        base_radius: f64,
    ) -> Self {
        Self::resolve_with_base(kind, patch, theme, base_radius, None)
    }

    /// Apply an encoded color before resolving state outlines and hollow marks.
    /// A rule can still override either the fill or the outline independently.
    pub fn resolve_with_base(
        kind: MarkKind,
        patch: Option<&Patch>,
        theme: &ResolvedTheme,
        base_radius: f64,
        base: Option<&Paint>,
    ) -> Self {
        let mode = theme.paint;
        let empty = Patch::default();
        let patch = patch.unwrap_or(&empty);
        let state = patch.state();
        let looks = match state {
            DataState::Settled => &theme.data_states.settled,
            DataState::Pending => &theme.data_states.pending,
            DataState::Projected => &theme.data_states.projected,
        };
        let look = match kind {
            MarkKind::Fill => &looks.fill,
            MarkKind::Line => &looks.line,
            MarkKind::Point => &looks.point,
        };
        let own = patch
            .fill
            .as_ref()
            .or(look.fill.as_ref())
            .or(base)
            .map(|paint| paint.attr(mode));
        let color = own.clone().unwrap_or_else(|| theme.series().attr(mode));
        let outline = match (&patch.stroke, &look.stroke) {
            (Some(Some(paint)), _) => Some(paint.attr(mode)),
            (Some(None), _) => Some("none".to_owned()),
            (None, Some(LookStroke::Mark)) => Some(color.clone()),
            (None, Some(LookStroke::Paint(paint))) => Some(paint.attr(mode)),
            (None, None) => None,
        };
        let texture = match &patch.texture {
            Some(texture) => texture.clone(),
            None => look.texture.clone(),
        };
        let hollow = look.hollow && patch.texture.is_none();
        let patterned = kind == MarkKind::Fill || (kind == MarkKind::Point && !hollow);
        let interior = texture
            .as_ref()
            .filter(|_| patterned)
            .map(Texture::interior);
        let mut painted = Self {
            fill_opacity: patch.fill_opacity.or(if patch.texture.is_some() {
                interior
            } else {
                look.fill_opacity.or(interior)
            }),
            stroke_width: patch.stroke_width.or(look.stroke_width),
            stroke_opacity: patch.stroke_opacity.or(look.stroke_opacity),
            stroke_from_mark: own.is_none()
                && patch.stroke.is_none()
                && matches!(look.stroke, Some(LookStroke::Mark)),
            dash: patch.dash.as_ref().or(look.dash.as_ref()).map(Dash::attr),
            opacity: patch.opacity,
            state,
            color,
            ..Default::default()
        };
        match kind {
            // A line has no interior; its color is its stroke.
            MarkKind::Line => {
                painted.stroke = outline.or(own);
                painted.fill_opacity = None;
            }
            MarkKind::Fill | MarkKind::Point => {
                painted.fill = if hollow { Some("none".to_owned()) } else { own };
                painted.stroke = outline;
                painted.radius = patch
                    .radius
                    .or(look.radius.map(|scale| base_radius * scale))
                    .filter(|_| kind == MarkKind::Point);
                painted.texture = texture.filter(|_| patterned);
            }
        }
        painted
    }

    /// Write the presentation attributes, each with a leading space.
    pub fn attrs(&self, out: &mut impl Write) -> fmt::Result {
        if self.state != DataState::Settled {
            let state = if self.state == DataState::Pending {
                "pending"
            } else {
                "projected"
            };
            write!(out, r#" data-state="{state}""#)?;
        }
        let text = [
            ("fill", &self.fill),
            ("stroke", &self.stroke),
            ("stroke-dasharray", &self.dash),
        ];
        for (name, value) in text {
            if let Some(value) = value {
                write!(out, r#" {name}="{value}""#)?;
            }
        }
        let numbers = [
            ("fill-opacity", self.fill_opacity),
            ("stroke-width", self.stroke_width),
            ("stroke-opacity", self.stroke_opacity),
            ("opacity", self.opacity),
        ];
        for (name, value) in numbers {
            if let Some(value) = value {
                write!(out, r#" {name}="{value}""#)?;
            }
        }
        Ok(())
    }
}
