//! Semiotic 3 theme objects, upgraded to the version 1 document.
//!
//! Design systems already publish themes in the Semiotic 3 shape. Such an
//! object carries no `version`, and is read leniently: a key or value this
//! engine cannot honor is dropped and named in a diagnostic, so one unknown
//! field never costs the reader the whole theme.
use super::model::{Dash, Px, Read, Weight};
use super::resolve::{authored, family, safe_text, Diagnostic, Level};
use serde_json::{json, Map, Value};

#[derive(Clone, Copy)]
enum Kind {
    Color,
    Px,
    Weight,
    Font,
    Unit,
    Text,
    Bool,
    Palette,
    Ramp,
}

/// `(source key, destination section, destination key, kind)`. Later rows win,
/// so an alias that Semiotic 3 preferred is listed after the key it shadows.
type Row = (&'static str, &'static str, &'static str, Kind);

const COLORS: &[Row] = &[
    ("background", "colors", "background", Kind::Color),
    ("surface", "colors", "surface", Kind::Color),
    ("text", "colors", "text", Kind::Color),
    ("textSecondary", "colors", "textSecondary", Kind::Color),
    ("primary", "colors", "primary", Kind::Color),
    ("secondary", "colors", "secondary", Kind::Color),
    ("border", "colors", "border", Kind::Color),
    ("grid", "colors", "grid", Kind::Color),
    ("cellBorder", "colors", "cellBorder", Kind::Color),
    ("focus", "colors", "focus", Kind::Color),
    ("annotation", "colors", "annotation", Kind::Color),
    ("success", "colors", "success", Kind::Color),
    ("warning", "colors", "warning", Kind::Color),
    ("danger", "colors", "danger", Kind::Color),
    ("error", "colors", "error", Kind::Color),
    ("info", "colors", "info", Kind::Color),
    ("neutral", "colors", "neutral", Kind::Color),
    ("categorical", "colors", "categorical", Kind::Palette),
    ("sequential", "colors", "sequential", Kind::Ramp),
    ("diverging", "colors", "diverging", Kind::Ramp),
    ("selection", "selection", "color", Kind::Color),
    ("selectionOpacity", "selection", "opacity", Kind::Unit),
];

const TYPOGRAPHY: &[Row] = &[
    ("fontFamily", "typography", "fontFamily", Kind::Font),
    (
        "titleFontFamily",
        "typography",
        "titleFontFamily",
        Kind::Font,
    ),
    ("tickFontFamily", "typography", "tickFontFamily", Kind::Font),
    (
        "legendFontFamily",
        "typography",
        "legendFontFamily",
        Kind::Font,
    ),
    ("titleSize", "typography", "titleSize", Kind::Px),
    ("titleFontSize", "typography", "titleSize", Kind::Px),
    ("titleWeight", "typography", "titleWeight", Kind::Weight),
    ("titleFontWeight", "typography", "titleWeight", Kind::Weight),
    ("labelSize", "typography", "labelSize", Kind::Px),
    ("tickSize", "typography", "tickSize", Kind::Px),
    ("legendSize", "typography", "legendSize", Kind::Px),
    ("legendWeight", "typography", "legendWeight", Kind::Weight),
    (
        "legendFontWeight",
        "typography",
        "legendWeight",
        Kind::Weight,
    ),
];

const TOOLTIP: &[Row] = &[
    ("background", "tooltip", "background", Kind::Color),
    ("text", "tooltip", "text", Kind::Color),
    ("border", "tooltip", "border", Kind::Color),
    ("borderRadius", "tooltip", "radius", Kind::Px),
    ("radius", "tooltip", "radius", Kind::Px),
    ("fontSize", "tooltip", "fontSize", Kind::Px),
    ("shadow", "tooltip", "shadow", Kind::Text),
    ("padding", "tooltip", "padding", Kind::Text),
];

const ACCESSIBILITY: &[Row] = &[
    (
        "colorBlindSafe",
        "accessibility",
        "colorBlindSafe",
        Kind::Bool,
    ),
    ("highContrast", "accessibility", "highContrast", Kind::Bool),
];

fn note(notes: &mut Vec<Diagnostic>, code: &'static str, path: String, detail: &str) {
    notes.push(Diagnostic {
        level: Level::Warning,
        code,
        path,
        detail: detail.to_owned(),
    });
}

fn color_problem(text: &str) -> Option<(&'static str, &'static str)> {
    match authored(text) {
        Ok(_) => None,
        Err(_) if text.trim_start().starts_with("var(") => Some((
            "unresolvedVariable",
            "a custom property needs a concrete fallback: var(--name, #rrggbb)",
        )),
        Err(detail) => Some(("ignored", detail)),
    }
}

/// The value as the version 1 document wants it, or why it was dropped.
fn admit(kind: Kind, value: &Value) -> Result<Value, (&'static str, &'static str)> {
    let wrong = |detail| Err(("ignored", detail));
    match kind {
        Kind::Color => match value.as_str() {
            Some(text) => color_problem(text).map_or(Ok(value.clone()), Err),
            None => wrong("expected a color"),
        },
        Kind::Px => match Px::read(value, "") {
            Ok(Px(n)) if n.is_finite() => Ok(json!(n)),
            _ => wrong("expected a number of pixels"),
        },
        Kind::Weight => match Weight::read(value, "") {
            Ok(Weight(n)) => Ok(json!(n)),
            Err(_) => wrong("expected a font weight"),
        },
        Kind::Font => match value.as_str().map(family) {
            Some(Ok(_)) => Ok(value.clone()),
            _ => wrong("expected a font family list"),
        },
        Kind::Unit => match value.as_f64() {
            Some(n) if (0.0..=1.0).contains(&n) => Ok(value.clone()),
            _ => wrong("expected a number from 0 to 1"),
        },
        Kind::Text => match value.as_str() {
            Some(text) if safe_text(text) => Ok(value.clone()),
            _ => wrong("expected plain CSS text"),
        },
        Kind::Bool => match value {
            Value::Bool(_) => Ok(value.clone()),
            _ => wrong("expected true or false"),
        },
        Kind::Palette => match value.as_array() {
            Some(colors) => {
                let kept: Vec<Value> = colors
                    .iter()
                    .filter(|c| c.as_str().is_some_and(|text| authored(text).is_ok()))
                    .cloned()
                    .collect();
                if kept.is_empty() || kept.len() != colors.len() {
                    wrong("every entry must be a color")
                } else {
                    Ok(Value::Array(kept))
                }
            }
            None => wrong("expected a list of colors"),
        },
        Kind::Ramp => match value {
            Value::String(_) => Ok(value.clone()),
            Value::Array(_) => admit(Kind::Palette, value),
            _ => wrong("expected a scheme name or a list of colors"),
        },
    }
}

fn place(out: &mut Map<String, Value>, section: &str, key: &str, value: Value) {
    let entry = out
        .entry(section.to_owned())
        .or_insert_with(|| Value::Object(Map::new()));
    if let Value::Object(fields) = entry {
        fields.insert(key.to_owned(), value);
    }
}

fn section(
    source: &Value,
    name: &str,
    rows: &[Row],
    out: &mut Map<String, Value>,
    notes: &mut Vec<Diagnostic>,
) {
    let Some(fields) = source.as_object() else {
        return note(notes, "ignored", name.to_owned(), "expected an object");
    };
    for (from, to_section, to_key, kind) in rows {
        if let Some(value) = fields.get(*from) {
            match admit(*kind, value) {
                Ok(value) => place(out, to_section, to_key, value),
                Err((code, detail)) => note(notes, code, format!("{name}.{from}"), detail),
            }
        }
    }
    for key in fields.keys() {
        if !rows.iter().any(|(from, ..)| from == key) {
            note(
                notes,
                "ignored",
                format!("{name}.{key}"),
                "not part of the version 1 theme",
            );
        }
    }
}

/// A Semiotic 3 `fillPattern` as a version 1 texture. `Some(None)` clears a
/// texture; `None` means the value could not be honored.
pub(super) fn pattern(
    value: &Value,
    path: &str,
    notes: &mut Vec<Diagnostic>,
) -> Option<Option<Value>> {
    match value {
        Value::String(name) => match name.as_str() {
            "none" => Some(None),
            "grid" => Some(Some(json!({"type": "grid", "cell": "square"}))),
            "pulse" => {
                notes.push(Diagnostic {
                    level: Level::Info,
                    code: "stillPattern",
                    path: path.to_owned(),
                    detail: "the pulse pattern is drawn as a still dot grid".into(),
                });
                Some(Some(json!({"type": "grid", "cell": "dot"})))
            }
            _ => {
                note(
                    notes,
                    "ignored",
                    path.to_owned(),
                    "expected grid, pulse or none",
                );
                None
            }
        },
        Value::Object(fields) if fields.contains_key("type") => Some(Some(value.clone())),
        Value::Object(fields) => {
            let mut out = Map::new();
            out.insert("type".into(), json!("grid"));
            for (key, value) in fields {
                let kept = match key.as_str() {
                    "cell" => match value.as_str() {
                        Some("dot" | "circle") => Some(json!("dot")),
                        Some("square") => Some(json!("square")),
                        _ => None,
                    },
                    "pitch" | "size" | "opacity" | "backgroundOpacity" => {
                        value.as_f64().map(|n| json!(n))
                    }
                    "color" | "background" => value
                        .as_str()
                        .filter(|text| authored(text).is_ok())
                        .map(|text| json!(text)),
                    _ => None,
                };
                match kept {
                    Some(value) => {
                        out.insert(key.clone(), value);
                    }
                    None => note(
                        notes,
                        "ignored",
                        format!("{path}.{key}"),
                        "this pattern option is not drawn by the static engines",
                    ),
                }
            }
            Some(Some(Value::Object(out)))
        }
        _ => {
            note(notes, "ignored", path.to_owned(), "expected a pattern");
            None
        }
    }
}

fn look(source: &Value, path: &str, notes: &mut Vec<Diagnostic>) -> Option<Value> {
    let Some(fields) = source.as_object() else {
        note(notes, "ignored", path.to_owned(), "expected an object");
        return None;
    };
    let mut out = Map::new();
    for (key, value) in fields {
        let at = format!("{path}.{key}");
        let kept = match key.as_str() {
            "fillPattern" => match pattern(value, &at, notes) {
                Some(Some(texture)) => {
                    out.insert("pattern".into(), texture);
                    continue;
                }
                _ => continue,
            },
            "fill" => (value.as_str() == Some("none")).then(|| value.clone()),
            "stroke" => value
                .as_str()
                .filter(|text| *text == "mark" || authored(text).is_ok())
                .map(|_| value.clone()),
            "fillOpacity" | "strokeOpacity" => admit(Kind::Unit, value).ok(),
            "strokeWidth" => admit(Kind::Px, value).ok(),
            "strokeDasharray" => Dash::read(value, "").ok().map(|_| value.clone()),
            "radius" => value.as_f64().map(|n| json!(n)),
            _ => None,
        };
        match kept {
            Some(value) => {
                out.insert(key.clone(), value);
            }
            None => note(notes, "ignored", at, "not drawn by the static engines"),
        }
    }
    Some(Value::Object(out))
}

fn data_states(source: &Value, out: &mut Map<String, Value>, notes: &mut Vec<Diagnostic>) {
    let Some(states) = source.as_object() else {
        return note(notes, "ignored", "dataStates".into(), "expected an object");
    };
    let mut upgraded = Map::new();
    for (state, kinds) in states {
        let path = format!("dataStates.{state}");
        if state == "settled" {
            // Settled data is drawn in the mark's own style; there is no look.
            continue;
        }
        let (true, Some(kinds)) = (
            matches!(state.as_str(), "pending" | "projected"),
            kinds.as_object(),
        ) else {
            note(
                notes,
                "ignored",
                path,
                "expected pending or projected looks",
            );
            continue;
        };
        let mut set = Map::new();
        for (kind, value) in kinds {
            let at = format!("{path}.{kind}");
            if !matches!(kind.as_str(), "fill" | "line" | "point") {
                note(notes, "ignored", at, "expected fill, line or point");
            } else if let Some(look) = look(value, &at, notes) {
                set.insert(kind.clone(), look);
            }
        }
        upgraded.insert(state.clone(), Value::Object(set));
    }
    out.insert("dataStates".into(), Value::Object(upgraded));
}

/// Upgrade a Semiotic 3 theme object to a version 1 document.
pub(super) fn upgrade(
    source: &Map<String, Value>,
    notes: &mut Vec<Diagnostic>,
) -> Map<String, Value> {
    let mut out = Map::new();
    out.insert("version".into(), json!(1));
    for (key, value) in source {
        match key.as_str() {
            "mode" => match value.as_str() {
                Some("light" | "dark") => {
                    out.insert("mode".into(), value.clone());
                }
                _ => note(notes, "ignored", "mode".into(), "expected light or dark"),
            },
            "colors" => section(value, "colors", COLORS, &mut out, notes),
            "typography" => section(value, "typography", TYPOGRAPHY, &mut out, notes),
            "tooltip" => section(value, "tooltip", TOOLTIP, &mut out, notes),
            "accessibility" => section(value, "accessibility", ACCESSIBILITY, &mut out, notes),
            "borderRadius" => match admit(Kind::Px, value) {
                Ok(value) => {
                    out.insert("radius".into(), value);
                }
                Err((code, detail)) => note(notes, code, "borderRadius".into(), detail),
            },
            "dataStates" => data_states(value, &mut out, notes),
            // The version 1 blocks need no upgrade, so a Semiotic 3 theme can
            // adopt them one at a time.
            "axis" | "legend" | "marks" | "selection" | "paint" | "tokens" | "modes"
            | "extends" | "radius" => {
                if let (Some(Value::Object(existing)), Value::Object(fields)) =
                    (out.get_mut(key), value)
                {
                    existing.extend(fields.clone());
                } else {
                    out.insert(key.clone(), value.clone());
                }
            }
            _ => note(
                notes,
                "ignored",
                key.clone(),
                "not part of the version 1 theme",
            ),
        }
    }
    out
}
