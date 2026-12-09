//! One appearance model for every Semiotic 4 engine.
//!
//! A theme enters as JSON in one of three forms:
//!
//! - a preset name, such as `"semiotic"` or `"dark"`;
//! - a version 1 document: `{ "version": 1, "extends", "mode", "tokens",
//!   "colors", "typography", "axis", "legend", "marks", "selection",
//!   "tooltip", "dataStates", "accessibility", "modes" }`, read strictly;
//! - a Semiotic 3 theme object, which has no `version` and is read leniently.
//!
//! [`resolve`] reduces any of them to a [`ResolvedTheme`]: opaque six-digit
//! colors, pixel sizes and font lists that an SVG writer, a canvas painter or
//! a Python caller can use as they are. The engine therefore decides what a
//! chart looks like once, and every renderer agrees.
//!
//! A cascade is opt-in. With `"paint": "cascade"` each color and font family
//! is written as `var(--semiotic-<role>, <resolved value>)`, so a page can
//! restyle a mounted chart from CSS while a consumer with no cascade still
//! reads the fallback. A design system's own property can sit in the chain:
//! a color authored as `var(--brand-blue, #1a5fb4)` keeps that reference.
//!
//! [`StyleRules`] and [`Painted`] cover per-record style: the Semiotic 3
//! `{ when, style }` rules, and the theme's look for pending and projected
//! data.
mod color;
mod compat;
mod model;
mod named;
mod presets;
mod resolve;
mod rules;
pub mod sizes;
mod texture;

pub use color::Color;
pub use model::{Cell, ContrastPolicy, Dash, DataState, PaintMode, Scheme, Strict, Swatch};
pub use resolve::{
    default_theme, resolve, Axis, BarMarks, Colors, DataStates, Diagnostic, Family, GridLines,
    Legend, Level, LineMarks, Look, LookSet, LookStroke, Marks, Paint, PointMarks, ResolvedRamp,
    ResolvedTheme, Selection, Stroke, ThemeError, TickMarks, Tooltip, Typography,
};
pub use rules::{Datum, MarkKind, Painted, Patch, StyleRules};
pub use texture::{Area, Texture};

/// Parse theme or rule JSON, refusing a duplicate key at any depth.
pub fn parse(json: &str) -> Result<serde_json::Value, ThemeError> {
    serde_json::from_str::<Strict>(json)
        .map(|Strict(value)| value)
        .map_err(|error| ThemeError {
            code: "invalidJson",
            path: String::new(),
            detail: error.to_string(),
        })
}
