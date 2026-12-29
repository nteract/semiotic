//! Authored theme layers. Every field is optional, so a preset, a theme and a
//! mode can be laid over one another field by field without a second schema.
//!
//! A layer is read from parsed JSON by the small readers in this file rather
//! than by generated deserializers. One reader per kind of value keeps the
//! engine small, and a refusal names the exact member that was wrong.
use super::resolve::{join, ThemeError};
use serde::de::{self, Deserializer, MapAccess, SeqAccess, Visitor};
use serde::Deserialize;
use serde_json::{Map, Number, Value};
use std::fmt;

/// A value read from an authored theme or style rule at a path.
pub(super) trait Read: Sized {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError>;
}

pub(super) fn wrong<T>(path: &str, expected: &'static str) -> Result<T, ThemeError> {
    Err(ThemeError::new("invalidField", path, expected))
}

pub(super) fn object<'a>(
    value: &'a Value,
    path: &str,
) -> Result<&'a Map<String, Value>, ThemeError> {
    match value {
        Value::Object(fields) => Ok(fields),
        _ => wrong(path, "expected an object"),
    }
}

pub(super) fn unknown(path: &str, key: &str, what: &'static str) -> ThemeError {
    ThemeError::new("unknownField", join(path, key), what)
}

const THEME: &str = "not part of the version 1 theme";

impl Read for String {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        match value {
            Value::String(text) => Ok(text.clone()),
            _ => wrong(path, "expected text"),
        }
    }
}

impl Read for bool {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        match value {
            Value::Bool(flag) => Ok(*flag),
            _ => wrong(path, "expected true or false"),
        }
    }
}

impl Read for f64 {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        match value.as_f64() {
            Some(number) => Ok(number),
            None => wrong(path, "expected a number"),
        }
    }
}

impl Read for [f64; 2] {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        match value.as_array().map(Vec::as_slice) {
            Some([low, high]) => Ok([
                f64::read(low, &format!("{path}[0]"))?,
                f64::read(high, &format!("{path}[1]"))?,
            ]),
            _ => wrong(path, "expected two numbers"),
        }
    }
}

impl Read for Vec<String> {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        match value {
            Value::Array(items) => items
                .iter()
                .enumerate()
                .map(|(i, item)| String::read(item, &format!("{path}[{i}]")))
                .collect(),
            _ => wrong(path, "expected a list"),
        }
    }
}

/// Declares a closed set of words an author may write.
macro_rules! choice {
    ($(#[$meta:meta])* $name:ident { $($(#[$note:meta])* $variant:ident = $text:literal),* $(,)? }) => {
        $(#[$meta])*
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        pub enum $name {
            $($(#[$note])* $variant,)*
        }
        impl $name {
            pub fn as_str(self) -> &'static str {
                match self {
                    $(Self::$variant => $text,)*
                }
            }
        }
        impl Read for $name {
            fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
                match value.as_str() {
                    $(Some($text) => Ok(Self::$variant),)*
                    _ => wrong(path, concat!("expected ", stringify!($($text)|*))),
                }
            }
        }
    };
}

choice!(Scheme {
    Light = "light",
    Dark = "dark",
});

choice!(
    /// How resolved colors and font families reach SVG attributes.
    PaintMode {
        /// Concrete values. Correct in every SVG consumer, with no cascade.
        Inline = "inline",
        /// `var(--semiotic-…, <concrete>)`, so the embedding page can restyle
        /// a mounted chart from CSS alone.
        Cascade = "cascade",
    }
);

impl Default for PaintMode {
    fn default() -> Self {
        Self::Inline
    }
}

choice!(ContrastPolicy {
    Off = "off",
    Report = "report",
    Enforce = "enforce",
});

choice!(Swatch {
    /// The chart's own mark shape: a square for bars and lines, a disc for points.
    Mark = "mark",
    Square = "square",
    Circle = "circle",
    Line = "line",
});

choice!(Cell {
    Square = "square",
    Dot = "dot",
    Triangle = "triangle",
    Diamond = "diamond",
    Cross = "cross",
});

/// Unit-square vertices let a designer author a cell in any host without
/// embedding code, SVG attributes, or a renderer-specific callback.
#[derive(Clone, Debug, PartialEq)]
pub enum CellShape {
    Named(Cell),
    Polygon(Vec<[f64; 2]>),
}

impl Read for CellShape {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        if value.is_string() {
            return Cell::read(value, path).map(Self::Named);
        }
        let fields = object(value, path)?;
        let Some(points) = value["polygon"].as_array() else {
            return wrong(path, "expected a named cell or {polygon: [[x,y], ...]}");
        };
        if fields.len() != 1 || !(3..=16).contains(&points.len()) {
            return wrong(path, "expected just polygon with 3 to 16 vertices");
        }
        let mut vertices = Vec::with_capacity(points.len());
        for (i, point) in points.iter().enumerate() {
            let at = format!("{path}.polygon[{i}]");
            if point.as_array().is_none_or(|p| p.len() != 2) {
                return wrong(&at, "expected a coordinate pair");
            }
            let xy = [f64::read(&point[0], &at)?, f64::read(&point[1], &at)?];
            if xy.iter().any(|n| !(0.0..=1.0).contains(n)) {
                return wrong(&at, "expected unit-square coordinates");
            }
            vertices.push(xy);
        }
        Ok(Self::Polygon(vertices))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
pub struct Shade {
    pub top: f64,
    pub bottom: f64,
}

impl Read for Shade {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        if object(value, path)?.len() != 2 {
            return wrong(path, "expected top and bottom opacities");
        }
        let parse = |key: &str| {
            let at = join(path, key);
            let n = f64::read(&value[key], &at)?;
            if !(0.0..=1.0).contains(&n) {
                return wrong(&at, "expected an opacity between 0 and 1");
            }
            Ok(n)
        };
        Ok(Self {
            top: parse("top")?,
            bottom: parse("bottom")?,
        })
    }
}

choice!(DataState {
    Settled = "settled",
    Pending = "pending",
    Projected = "projected",
});

/// A length in CSS pixels, authored as a number or as `"12px"`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Px(pub f64);

impl Read for Px {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        let parsed = match value {
            Value::Number(number) => number.as_f64(),
            Value::String(text) => {
                let text = text.trim();
                text.strip_suffix("px").unwrap_or(text).trim().parse().ok()
            }
            _ => None,
        };
        match parsed {
            Some(number) => Ok(Self(number)),
            None => wrong(path, "expected a number of pixels"),
        }
    }
}

/// A CSS font weight: 1 to 1000, `"normal"` or `"bold"`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Weight(pub u16);

impl Read for Weight {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        let number = match value {
            Value::Number(number) => number.as_f64(),
            Value::String(text) => match text.trim() {
                "normal" => Some(400.0),
                "bold" => Some(700.0),
                other => other.parse().ok(),
            },
            _ => None,
        };
        match number {
            Some(n) if n.fract() == 0.0 && (1.0..=1000.0).contains(&n) => Ok(Self(n as u16)),
            _ => wrong(path, "expected a font weight from 1 to 1000"),
        }
    }
}

/// A stroke dash pattern, authored as `"4 2"`, `"4,2"` or `[4, 2]`.
#[derive(Clone, Debug, PartialEq)]
pub struct Dash(pub Vec<f64>);

impl Read for Dash {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        let lengths: Option<Vec<f64>> = match value {
            Value::Array(items) => items.iter().map(Value::as_f64).collect(),
            Value::String(text) => text
                .split(|c: char| c == ',' || c.is_ascii_whitespace())
                .filter(|part| !part.is_empty())
                .map(|part| part.parse().ok())
                .collect(),
            _ => None,
        };
        match lengths {
            Some(lengths)
                if lengths.len() <= 8
                    && lengths
                        .iter()
                        .all(|n| n.is_finite() && (0.0..=1000.0).contains(n)) =>
            {
                Ok(Self(lengths))
            }
            _ => wrong(path, "expected up to eight dash lengths from 0 to 1000"),
        }
    }
}

impl Dash {
    pub fn attr(&self) -> String {
        self.0
            .iter()
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join(" ")
    }
}

/// A color ramp, authored as explicit stops or as a named scheme.
#[derive(Clone, Debug, PartialEq)]
pub enum Ramp {
    Named(String),
    Stops(Vec<String>),
}

impl Read for Ramp {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        match value {
            Value::String(name) => Ok(Self::Named(name.clone())),
            Value::Array(_) => Vec::read(value, path).map(Self::Stops),
            _ => wrong(path, "expected a scheme name or a list of colors"),
        }
    }
}

/// Declares a layer whose members are all optional, with the overlay that
/// lets a later layer replace exactly the members it names.
macro_rules! layer {
    ($(#[$meta:meta])* $name:ident { $($field:ident = $key:literal: $ty:ty),* $(,)? }) => {
        $(#[$meta])*
        #[derive(Clone, Debug, Default, PartialEq)]
        pub struct $name {
            $(pub $field: Option<$ty>,)*
        }
        impl $name {
            #[allow(dead_code)]
            pub fn overlay(&mut self, over: Self) {
                $(if over.$field.is_some() { self.$field = over.$field; })*
            }
        }
        impl Read for $name {
            fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
                let mut out = Self::default();
                for (key, value) in object(value, path)? {
                    match key.as_str() {
                        $($key => out.$field = Some(Read::read(value, &join(path, key))?),)*
                        _ => return Err(unknown(path, key, THEME)),
                    }
                }
                Ok(out)
            }
        }
    };
}

/// Declares a group of layers, overlaid member by member.
macro_rules! group {
    ($name:ident { $($field:ident: $ty:ty),* $(,)? }) => {
        #[derive(Clone, Debug, Default, PartialEq)]
        pub struct $name {
            $(pub $field: $ty,)*
        }
        impl $name {
            fn overlay(&mut self, over: Self) {
                $(self.$field.overlay(over.$field);)*
            }
        }
        impl Read for $name {
            fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
                let mut out = Self::default();
                for (key, value) in object(value, path)? {
                    match key.as_str() {
                        $(stringify!($field) => out.$field = Read::read(value, &join(path, key))?,)*
                        _ => return Err(unknown(path, key, THEME)),
                    }
                }
                Ok(out)
            }
        }
    };
}

layer!(ColorsLayer {
    background = "background": String,
    surface = "surface": String,
    text = "text": String,
    text_secondary = "textSecondary": String,
    primary = "primary": String,
    secondary = "secondary": String,
    border = "border": String,
    grid = "grid": String,
    cell_border = "cellBorder": String,
    focus = "focus": String,
    annotation = "annotation": String,
    success = "success": String,
    warning = "warning": String,
    danger = "danger": String,
    error = "error": String,
    info = "info": String,
    neutral = "neutral": String,
    categorical = "categorical": Vec<String>,
    sequential = "sequential": Ramp,
    diverging = "diverging": Ramp,
});

layer!(TypographyLayer {
    font_family = "fontFamily": String,
    title_font_family = "titleFontFamily": String,
    tick_font_family = "tickFontFamily": String,
    legend_font_family = "legendFontFamily": String,
    title_size = "titleSize": Px,
    title_weight = "titleWeight": Weight,
    label_size = "labelSize": Px,
    tick_size = "tickSize": Px,
    legend_size = "legendSize": Px,
    legend_weight = "legendWeight": Weight,
});

layer!(StrokeLayer {
    color = "color": String,
    width = "width": Px,
    visible = "visible": bool,
});

layer!(TickLayer {
    color = "color": String,
    width = "width": Px,
    length = "length": Px,
    visible = "visible": bool,
});

layer!(GridLayer {
    color = "color": String,
    width = "width": Px,
    dash = "dash": Dash,
    visible = "visible": bool,
});

layer!(LegendLayer {
    swatch = "swatch": Swatch,
    swatch_size = "swatchSize": Px,
});

layer!(BarLayer {
    band_padding = "bandPadding": f64,
    max_width = "maxWidth": Px,
    corner_radius = "cornerRadius": Px,
});

layer!(LineLayer {
    width = "width": Px,
    point_radius = "pointRadius": Px,
});

layer!(PointLayer {
    radius = "radius": Px,
    opacity = "opacity": f64,
});

layer!(SelectionLayer {
    color = "color": String,
    opacity = "opacity": f64,
    stroke_width = "strokeWidth": Px,
});

layer!(TooltipLayer {
    background = "background": String,
    text = "text": String,
    border = "border": String,
    radius = "radius": Px,
    font_size = "fontSize": Px,
    shadow = "shadow": String,
    padding = "padding": String,
});

layer!(AccessibilityLayer {
    contrast = "contrast": ContrastPolicy,
    color_blind_safe = "colorBlindSafe": bool,
    high_contrast = "highContrast": bool,
});

group!(AxisLayer {
    line: StrokeLayer,
    tick: TickLayer,
    grid: GridLayer,
    baseline: StrokeLayer,
});

group!(MarksLayer {
    bar: BarLayer,
    line: LineLayer,
    point: PointLayer,
});

/// A texture laid over a filled mark. Both kinds are drawn as clipped
/// geometry, so a themed chart never needs a document-global paint server.
#[derive(Clone, Debug, PartialEq)]
pub enum TextureInput {
    /// Parallel stripes.
    Hatch {
        background: Option<String>,
        stroke: Option<String>,
        line_width: Option<f64>,
        spacing: Option<f64>,
        angle: Option<f64>,
        line_opacity: Option<f64>,
    },
    /// A repeating field of glyphs.
    Grid {
        cell: Option<CellShape>,
        shade: Option<Shade>,
        density: Option<f64>,
        pitch: Option<f64>,
        size: Option<f64>,
        color: Option<String>,
        opacity: Option<f64>,
        background: Option<String>,
        background_opacity: Option<f64>,
    },
}

layer!(HatchInput {
    kind = "type": String,
    background = "background": String,
    stroke = "stroke": String,
    line_width = "lineWidth": f64,
    spacing = "spacing": f64,
    angle = "angle": f64,
    line_opacity = "lineOpacity": f64,
});

layer!(GridInput {
    kind = "type": String,
    cell = "cell": CellShape,
    shade = "shade": Shade,
    density = "density": f64,
    pitch = "pitch": f64,
    size = "size": f64,
    color = "color": String,
    opacity = "opacity": f64,
    background = "background": String,
    background_opacity = "backgroundOpacity": f64,
});

impl Read for TextureInput {
    fn read(value: &Value, path: &str) -> Result<Self, ThemeError> {
        match object(value, path)?.get("type").and_then(Value::as_str) {
            Some("hatch") => HatchInput::read(value, path).map(|hatch| Self::Hatch {
                background: hatch.background,
                stroke: hatch.stroke,
                line_width: hatch.line_width,
                spacing: hatch.spacing,
                angle: hatch.angle,
                line_opacity: hatch.line_opacity,
            }),
            Some("grid") => GridInput::read(value, path).map(|grid| Self::Grid {
                cell: grid.cell,
                shade: grid.shade,
                density: grid.density,
                pitch: grid.pitch,
                size: grid.size,
                color: grid.color,
                opacity: grid.opacity,
                background: grid.background,
                background_opacity: grid.background_opacity,
            }),
            _ => wrong(&join(path, "type"), "expected \"hatch\" | \"grid\""),
        }
    }
}

layer!(
    /// What a data state changes on one kind of mark.
    LookLayer {
        // Use a theme color or "none" for just the outline.
        fill = "fill": String,
        fill_opacity = "fillOpacity": f64,
        stroke_opacity = "strokeOpacity": f64,
        // `"mark"` outlines the mark in its own color; otherwise a color.
        stroke = "stroke": String,
        stroke_width = "strokeWidth": Px,
        stroke_dasharray = "strokeDasharray": Dash,
        // Multiplies a point's radius.
        radius = "radius": f64,
        pattern = "pattern": TextureInput,
    }
);

layer!(
    /// A look for each mark kind. A look that is present replaces the
    /// inherited one whole, so a state never mixes two designs.
    LookSetLayer {
        fill = "fill": LookLayer,
        line = "line": LookLayer,
        point = "point": LookLayer,
    }
);

group!(DataStatesLayer {
    settled: LookSetLayer,
    pending: LookSetLayer,
    projected: LookSetLayer,
});

/// One complete, optional description of a chart's appearance.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Layer {
    pub scheme: Option<Scheme>,
    pub radius: Option<Px>,
    pub colors: ColorsLayer,
    pub typography: TypographyLayer,
    pub axis: AxisLayer,
    pub legend: LegendLayer,
    pub marks: MarksLayer,
    pub selection: SelectionLayer,
    pub tooltip: TooltipLayer,
    pub data_states: DataStatesLayer,
    pub accessibility: AccessibilityLayer,
}

impl Layer {
    pub fn overlay(&mut self, over: Self) {
        if over.scheme.is_some() {
            self.scheme = over.scheme;
        }
        if over.radius.is_some() {
            self.radius = over.radius;
        }
        self.colors.overlay(over.colors);
        self.typography.overlay(over.typography);
        self.axis.overlay(over.axis);
        self.legend.overlay(over.legend);
        self.marks.overlay(over.marks);
        self.selection.overlay(over.selection);
        self.tooltip.overlay(over.tooltip);
        self.data_states.overlay(over.data_states);
        self.accessibility.overlay(over.accessibility);
    }
}

/// A JSON value whose objects never repeat a key. `serde_json::Value` keeps
/// the last duplicate silently, which would let two readers of one theme
/// disagree about what it says.
pub struct Strict(pub Value);

impl<'de> Deserialize<'de> for Strict {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Reader;
        impl<'de> Visitor<'de> for Reader {
            type Value = Strict;

            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a JSON value without duplicate keys")
            }
            fn visit_bool<E>(self, value: bool) -> Result<Strict, E> {
                Ok(Strict(Value::Bool(value)))
            }
            fn visit_i64<E>(self, value: i64) -> Result<Strict, E> {
                Ok(Strict(Value::Number(value.into())))
            }
            fn visit_u64<E>(self, value: u64) -> Result<Strict, E> {
                Ok(Strict(Value::Number(value.into())))
            }
            fn visit_f64<E: de::Error>(self, value: f64) -> Result<Strict, E> {
                Number::from_f64(value)
                    .map(|n| Strict(Value::Number(n)))
                    .ok_or_else(|| E::custom("expected a finite number"))
            }
            fn visit_str<E>(self, value: &str) -> Result<Strict, E> {
                Ok(Strict(Value::String(value.to_owned())))
            }
            fn visit_string<E>(self, value: String) -> Result<Strict, E> {
                Ok(Strict(Value::String(value)))
            }
            fn visit_unit<E>(self) -> Result<Strict, E> {
                Ok(Strict(Value::Null))
            }
            fn visit_seq<A: SeqAccess<'de>>(self, mut items: A) -> Result<Strict, A::Error> {
                let mut list = Vec::new();
                while let Some(Strict(item)) = items.next_element()? {
                    list.push(item);
                }
                Ok(Strict(Value::Array(list)))
            }
            fn visit_map<A: MapAccess<'de>>(self, mut fields: A) -> Result<Strict, A::Error> {
                let mut object = Map::new();
                while let Some(key) = fields.next_key::<String>()? {
                    let Strict(value) = fields.next_value()?;
                    if object.insert(key, value).is_some() {
                        return Err(de::Error::custom("duplicate key"));
                    }
                }
                Ok(Strict(Value::Object(object)))
            }
        }
        deserializer.deserialize_any(Reader)
    }
}
