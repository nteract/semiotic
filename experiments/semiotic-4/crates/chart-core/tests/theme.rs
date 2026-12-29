#![cfg(feature = "theme")]
//! The theme engine's contract: what resolves, what is refused and why, and
//! what a resolved theme promises its consumers.
use semiotic_chart_core::theme::*;
use serde_json::{json, Value};

fn ok(input: Value) -> ResolvedTheme {
    resolve(&input).unwrap_or_else(|error| panic!("{error:?}"))
}

fn refused(input: Value) -> ThemeError {
    resolve(&input).expect_err("the theme should be refused")
}

fn codes(theme: &ResolvedTheme) -> Vec<(&str, &str)> {
    theme
        .diagnostics
        .iter()
        .map(|d| (d.code, d.path.as_str()))
        .collect()
}

#[test]
fn the_default_theme_is_the_appearance_charts_already_had() {
    let theme = default_theme();
    let json = theme.report();
    assert_eq!(json["colors"]["background"], "transparent");
    assert_eq!(json["colors"]["text"], "#162936");
    assert_eq!(json["colors"]["textSecondary"], "#394957");
    assert_eq!(json["colors"]["primary"], "#2468ac");
    assert_eq!(json["axis"]["line"]["color"], "#79909e");
    assert_eq!(json["axis"]["tick"]["color"], "#79909e");
    assert_eq!(json["axis"]["baseline"]["color"], "#586b79");
    assert_eq!(json["selection"]["color"], "#121d28");
    assert_eq!(json["typography"]["fontFamily"], "sans-serif");
    assert_eq!(json["typography"]["tickFontFamily"], "monospace");
    assert_eq!(json["typography"]["titleSize"], 18.0);
    assert_eq!(json["typography"]["titleWeight"], 600);
    assert_eq!(json["typography"]["tickSize"], 11.0);
    assert_eq!(json["marks"]["line"]["width"], 2.0);
    assert_eq!(json["marks"]["bar"]["bandPadding"], 0.2);
    assert_eq!(theme.paint, PaintMode::Inline);
    assert!(theme.diagnostics.is_empty(), "{:?}", theme.diagnostics);
}

#[test]
fn every_preset_resolves_and_the_house_presets_pass_their_own_contrast_checks() {
    for name in [
        "semiotic",
        "semiotic-dark",
        "classic",
        "light",
        "dark",
        "high-contrast",
    ] {
        let theme = ok(json!(name));
        assert!(theme.colors.categorical.len() >= 8, "{name}");
    }
    assert!(ok(json!("semiotic-dark")).diagnostics.is_empty());
    assert_eq!(ok(json!("semiotic-dark")).scheme, Scheme::Dark);
    assert_eq!(
        ok(json!({"version": 1, "extends": "high-contrast", "mode": "dark"})).scheme,
        Scheme::Dark
    );
    // The Semiotic 3 palette is kept value for value, and its pale entries
    // are reported instead of being silently altered.
    let classic = ok(json!("light"));
    assert_eq!(classic.colors.categorical[1].color.hex(), "#ff7f0e");
    assert!(codes(&classic).contains(&("lowContrast", "colors.categorical[1]")));
    assert_eq!(refused(json!("solarized")).code, "unknownPreset");
}

#[test]
fn custom_properties_keep_their_semiotic_3_names() {
    let theme = ok(json!("light"));
    for name in [
        "--semiotic-bg",
        "--semiotic-surface",
        "--semiotic-text",
        "--semiotic-text-secondary",
        "--semiotic-grid",
        "--semiotic-border",
        "--semiotic-cell-border",
        "--semiotic-primary",
        "--semiotic-secondary",
        "--semiotic-focus",
        "--semiotic-selection-color",
        "--semiotic-selection-opacity",
        "--semiotic-annotation-color",
        "--semiotic-success",
        "--semiotic-danger",
        "--semiotic-warning",
        "--semiotic-error",
        "--semiotic-info",
        "--semiotic-category-1",
        "--semiotic-category-10",
        "--semiotic-font-family",
        "--semiotic-title-font-size",
        "--semiotic-tick-font-size",
        "--semiotic-axis-label-font-size",
        "--semiotic-legend-font-size",
        "--semiotic-tooltip-bg",
        "--semiotic-tooltip-text",
        "--semiotic-tooltip-radius",
        "--semiotic-tooltip-shadow",
        "--semiotic-border-radius",
    ] {
        assert!(theme.variables.contains_key(name), "{name}");
    }
    assert_eq!(theme.variables["--semiotic-text"], "#333333");
    assert_eq!(theme.variables["--semiotic-tick-font-size"], "12px");
    assert_eq!(default_theme().variables["--semiotic-bg"], "transparent");
}

#[test]
fn a_versioned_theme_can_request_the_classic_palette_explicitly() {
    let theme = ok(json!({
        "version": 1, "extends": "classic", "mode": "dark",
        "colors": {
            "primary": "#1a5fb4",
            "categorical": ["#6a3fb8", "#2a8fd6", "#0b6b62"],
            "sequential": ["#eaf2fb", "#1a5fb4", "#0b1f3a"],
            "background": "#14181d",
            "text": "#eef1f4",
            "textSecondary": "#b9c2cb",
            "grid": "#2f363d",
            "border": "#66707a"
        },
        "selection": { "color": "#ffffff", "opacity": 0.3 },
        "typography": {
            "fontFamily": "'Source Sans 3', sans-serif",
            "titleSize": "16px",
            "titleWeight": "bold",
            "tickSize": 12
        },
        "tooltip": { "background": "#2f363d", "text": "#eef1f4", "radius": "2px", "fontSize": 12 },
        "radius": "2px"
    }));
    assert_eq!(theme.scheme, Scheme::Dark);
    assert_eq!(theme.colors.primary.color.hex(), "#1a5fb4");
    assert_eq!(theme.colors.categorical.len(), 3);
    assert!(matches!(&theme.colors.sequential, ResolvedRamp::Stops(stops) if stops.len() == 3));
    assert_eq!(theme.selection.color.color.hex(), "#ffffff");
    assert_eq!(theme.selection.opacity, 0.3);
    assert_eq!(
        theme.typography.font_family.list,
        "'Source Sans 3', sans-serif"
    );
    assert_eq!(theme.typography.title_size, 16.0);
    assert_eq!(theme.typography.title_weight, 700);
    assert_eq!(theme.tooltip.radius, 2.0);
    assert_eq!(theme.radius, 2.0);
    // Axis strokes follow the theme's border unless it sets them.
    assert_eq!(theme.axis.line.color.color.hex(), "#66707a");
    assert_eq!(theme.axis.baseline.color.color.hex(), "#66707a");
}

#[test]
fn an_unversioned_theme_cannot_silently_change_defaults_or_drop_fields() {
    for theme in [
        json!({}),
        json!({"colors":{"primary":"#fff"}}),
        json!({"mode":"dark","name":"house"}),
    ] {
        let error = refused(theme);
        assert_eq!(
            (error.code, error.path.as_str()),
            ("unsupportedVersion", "version")
        );
    }
    for (input, field) in [
        (
            json!({"version":1,"colors":{"primary":"not a color"}}),
            "colors.primary",
        ),
        (
            json!({"version":1,"colors":{"selection":"white"}}),
            "colors.selection",
        ),
        (
            json!({"version":1,"typography":{"titleSize":400}}),
            "typography.titleSize",
        ),
        (json!({"version":1,"name":"house"}), "name"),
    ] {
        assert_eq!(refused(input).path, field);
    }
}

#[test]
fn a_version_1_theme_is_read_strictly_and_says_where_it_is_wrong() {
    let cases = [
        (json!({"version": 2}), "unsupportedVersion", "version"),
        (
            json!({"version": 1, "colours": {}}),
            "unknownField",
            "colours",
        ),
        (
            json!({"version": 1, "colors": {"texts": "#000"}}),
            "unknownField",
            "colors.texts",
        ),
        (
            json!({"version": 1, "axis": {"grid": {"dash": "2 x"}}}),
            "invalidField",
            "axis.grid.dash",
        ),
        (
            json!({"version": 1, "modes": {"night": {"marks": {"line": {"width": "wide"}}}}}),
            "invalidField",
            "modes.night.marks.line.width",
        ),
        (
            json!({"version": 1, "dataStates": {"pending": {"fill": {"pattern": {"type": "grid", "cells": 3}}}}}),
            "unknownField",
            "dataStates.pending.fill.pattern.cells",
        ),
        (
            json!({"version": 1, "colors": {"text": "#12"}}),
            "invalidColor",
            "colors.text",
        ),
        (
            json!({"version": 1, "colors": {"text": "var(--ink)"}}),
            "invalidColor",
            "colors.text",
        ),
        (
            json!({"version": 1, "colors": {"text": "url(#a)"}}),
            "invalidColor",
            "colors.text",
        ),
        (
            json!({"version": 1, "colors": {"categorical": []}}),
            "outOfRange",
            "colors.categorical",
        ),
        (
            json!({"version": 1, "typography": {"tickSize": 2}}),
            "outOfRange",
            "typography.tickSize",
        ),
        (
            json!({"version": 1, "typography": {"fontFamily": "x; fill: red"}}),
            "invalidFont",
            "typography.fontFamily",
        ),
        (
            json!({"version": 1, "tooltip": {"shadow": "url(evil)"}}),
            "invalidField",
            "tooltip.shadow",
        ),
        (
            json!({"version": 1, "marks": {"bar": {"bandPadding": 1}}}),
            "outOfRange",
            "marks.bar.bandPadding",
        ),
        (
            json!({"version": 1, "mode": "sepia"}),
            "unknownMode",
            "mode",
        ),
        (
            json!({"version": 1, "extends": "none"}),
            "unknownPreset",
            "extends",
        ),
        (json!(7), "invalidTheme", ""),
    ];
    for (input, code, path) in cases {
        let error = refused(input.clone());
        assert_eq!((error.code, error.path.as_str()), (code, path), "{input}");
        assert!(!error.detail.is_empty());
    }
    assert_eq!(
        parse(r#"{"version":1,"mode":"light","mode":"dark"}"#)
            .unwrap_err()
            .code,
        "invalidJson"
    );
}

#[test]
fn tokens_alias_one_another_and_feed_any_field() {
    let theme = ok(json!({
        "version": 1,
        "tokens": {
            "palette": { "azure": { "$value": "#1a5fb4", "$type": "color" } },
            "brand": "{palette.azure}",
            "interactive": "{brand}",
            "type.scale.body": 14
        },
        "colors": { "primary": "{interactive}", "categorical": ["{brand}", "#2f7d4f"] },
        "typography": { "labelSize": "{type.scale.body}" }
    }));
    assert_eq!(theme.colors.primary.color.hex(), "#1a5fb4");
    assert_eq!(theme.colors.categorical[0].color.hex(), "#1a5fb4");
    assert_eq!(theme.typography.label_size, 14.0);
    let missing = refused(json!({"version": 1, "colors": {"text": "{ink}"}}));
    assert_eq!(
        (missing.code, missing.path.as_str()),
        ("unknownToken", "colors.text")
    );
    let cycle = refused(
        json!({"version": 1, "tokens": {"a": "{b}", "b": "{a}"}, "colors": {"text": "{a}"}}),
    );
    assert_eq!(cycle.code, "tokenCycle");
}

#[test]
fn modes_layer_over_the_theme_and_every_mode_is_checked() {
    let doc = |mode: &str| {
        json!({
            "version": 1,
            "mode": mode,
            "tokens": { "ink": "#14181d", "paper": "#ffffff" },
            "colors": { "text": "{ink}", "background": "{paper}" },
            "modes": {
                "dark": { "tokens": { "ink": "#eef1f4", "paper": "#14181d" } },
                "v1-dark": { "scheme": "dark", "tokens": { "ink": "#ffffff", "paper": "#0b0b0b" }, "colors": { "primary": "#7fb0ee" } }
            }
        })
    };
    let light = ok(doc("light"));
    assert_eq!(
        (light.scheme, light.colors.text.color.hex().as_str()),
        (Scheme::Light, "#14181d")
    );
    let dark = ok(doc("dark"));
    assert_eq!(
        (dark.scheme, dark.colors.text.color.hex().as_str()),
        (Scheme::Dark, "#eef1f4")
    );
    assert_eq!(
        dark.colors.background.as_ref().unwrap().color.hex(),
        "#14181d"
    );
    let custom = ok(doc("v1-dark"));
    assert_eq!(custom.mode, "v1-dark");
    assert_eq!(custom.scheme, Scheme::Dark);
    assert_eq!(custom.colors.primary.color.hex(), "#7fb0ee");
    // A mode that is not selected is still validated.
    let broken = refused(json!({"version": 1, "modes": {"dark": {"colors": {"text": "nope"}}}}));
    assert_eq!(
        (broken.code, broken.path.as_str()),
        ("invalidColor", "modes.dark.colors.text")
    );
    let listed = refused(
        json!({"version": 1, "modes": {"dusk": {"colors": {"categorical": ["#123456", "nope"]}}}}),
    );
    assert_eq!(listed.path, "modes.dusk.colors.categorical[1]");
    // A shared value can be wrong only as one mode's tokens read it.
    let aliased = refused(json!({
        "version": 1,
        "tokens": { "ink": "#14181d" },
        "colors": { "text": "{ink}" },
        "modes": { "dusk": { "tokens": { "ink": "nope" } } }
    }));
    assert_eq!(aliased.path, "colors.text");
    assert!(
        aliased.detail.ends_with("(in mode dusk)"),
        "{}",
        aliased.detail
    );
}

#[test]
fn paint_is_concrete_unless_the_theme_opts_into_the_cascade() {
    let theme = |paint: &str| {
        ok(json!({
            "version": 1,
            "paint": paint,
            "colors": { "text": "var(--brand-text, #14181d)", "grid": "rgba(0, 0, 0, 0.1)" },
            "typography": { "fontFamily": "var(--font-sans, 'Source Sans 3', sans-serif)" }
        }))
    };
    let inline = theme("inline");
    assert_eq!(inline.colors.text.attr(inline.paint), "#14181d");
    assert_eq!(
        inline.typography.font_family.attr(inline.paint),
        "'Source Sans 3', sans-serif"
    );
    // A translucent color is flattened onto the backdrop, so it is one
    // opaque value wherever the SVG is read.
    assert_eq!(inline.colors.grid.attr(inline.paint), "#e5e5e5");
    let cascade = theme("cascade");
    assert_eq!(
        cascade.colors.text.attr(cascade.paint),
        "var(--semiotic-text, var(--brand-text, #14181d))"
    );
    assert_eq!(
        cascade.colors.primary.attr(cascade.paint),
        "var(--semiotic-primary, #2468ac)"
    );
    assert_eq!(
        cascade.typography.font_family.attr(cascade.paint),
        "var(--semiotic-font-family, var(--font-sans, 'Source Sans 3', sans-serif))"
    );
    // The serialized theme is always concrete; the property carries the chain.
    assert_eq!(cascade.report()["colors"]["text"], "#14181d");
    assert_eq!(
        cascade.variables["--semiotic-text"],
        "var(--brand-text, #14181d)"
    );
}

#[test]
fn contrast_is_reported_by_default_and_repaired_on_request() {
    let pale = |policy: &str| {
        ok(json!({
            "version": 1,
            "colors": { "background": "#ffffff", "text": "#9a9a9a", "categorical": ["#ffe066", "#2468ac"] },
            "accessibility": { "contrast": policy }
        }))
    };
    let reported = pale("report");
    assert_eq!(reported.colors.text.color.hex(), "#9a9a9a");
    assert!(codes(&reported).contains(&("lowContrast", "colors.text")));
    assert!(codes(&reported).contains(&("lowContrast", "colors.categorical[0]")));
    let enforced = pale("enforce");
    let white = Color::WHITE;
    assert!(enforced.colors.text.color.meets(white, 450));
    assert!(enforced.colors.categorical[0].color.meets(white, 300));
    assert_eq!(enforced.colors.categorical[1].color.hex(), "#2468ac");
    assert!(codes(&enforced).contains(&("contrastAdjusted", "colors.text")));
    assert!(pale("off").diagnostics.is_empty());
    let safe = ok(json!({"version": 1, "accessibility": {"colorBlindSafe": true}}));
    assert_eq!(safe.colors.categorical[0].color.hex(), "#0072b2");
}

fn rules(input: Value, theme: &ResolvedTheme) -> StyleRules {
    StyleRules::compile(&input, theme, &["id", "x", "y"])
        .unwrap_or_else(|error| panic!("{error:?}"))
}

fn attrs(painted: &Painted) -> String {
    let mut out = String::new();
    painted.attrs(&mut out).unwrap();
    out
}

#[test]
fn rules_merge_in_order_and_the_last_matching_rule_wins_per_key() {
    let theme = default_theme();
    let compiled = rules(
        json!([
            { "when": true, "style": { "opacity": 0.8 } },
            { "when": { "axis": "y", "gte": 10 }, "style": { "fill": "#b2433f", "opacity": 1 } },
            { "when": { "field": "id", "in": ["c", "d"] }, "style": { "fill": "var(--semiotic-warning)" } },
            { "when": { "axis": "x", "within": [0, 1], "ne": 1 }, "style": { "stroke": "black", "strokeWidth": 1 } },
            { "when": false, "style": { "fill": "white" } }
        ]),
        theme,
    );
    let at = |id: &'static str, x: f64, y: f64| {
        let datum = Datum {
            id,
            x: Some(x),
            y: Some(y),
            value: Some(y),
            ..Default::default()
        };
        let patch = compiled.style(&datum);
        attrs(&Painted::resolve(
            MarkKind::Point,
            patch.as_ref(),
            theme,
            3.0,
        ))
    };
    assert_eq!(at("a", 5.0, 1.0), r#" opacity="0.8""#);
    assert_eq!(at("b", 5.0, 10.0), r##" fill="#b2433f" opacity="1""##);
    assert_eq!(at("c", 5.0, 10.0), r##" fill="#8a6a00" opacity="1""##);
    assert_eq!(
        at("e", 0.5, 1.0),
        r##" stroke="#000000" stroke-width="1" opacity="0.8""##
    );
    assert_eq!(at("f", 1.0, 1.0), r#" opacity="0.8""#);
    assert!(rules(json!([]), theme).style(&Datum::default()).is_none());
}

#[test]
fn a_data_state_takes_the_themes_look_and_a_rule_key_overrides_it() {
    let theme = default_theme();
    let compiled = rules(
        json!([
            { "when": { "axis": "x", "gt": 2 }, "style": { "dataState": "projected" } },
            { "when": { "axis": "x", "gt": 3 }, "style": { "strokeDasharray": "2 6", "dataState": "pending" } },
            { "when": { "axis": "x", "gt": 4 }, "style": { "dataState": "settled" } }
        ]),
        theme,
    );
    let paint = |kind, x: f64| {
        let patch = compiled.style(&Datum {
            x: Some(x),
            ..Default::default()
        });
        Painted::resolve(kind, patch.as_ref(), theme, 3.0)
    };
    assert_eq!(attrs(&paint(MarkKind::Line, 1.0)), "");
    assert_eq!(
        attrs(&paint(MarkKind::Line, 3.0)),
        r#" data-state="projected" stroke-dasharray="4 4""#
    );
    assert_eq!(
        attrs(&paint(MarkKind::Line, 4.0)),
        r#" data-state="pending" stroke-dasharray="2 6" stroke-opacity="0.5""#
    );
    // `settled` clears the state; the dash the rule set explicitly remains.
    assert_eq!(
        attrs(&paint(MarkKind::Line, 5.0)),
        r#" stroke-dasharray="2 6""#
    );
    assert_eq!(
        attrs(&paint(MarkKind::Point, 3.0)),
        r##" data-state="projected" stroke="#2468ac" stroke-dasharray="2 2" fill-opacity="0.2" stroke-width="1""##
    );
    let bar = paint(MarkKind::Fill, 3.0);
    assert_eq!(
        attrs(&bar),
        r##" data-state="projected" stroke="#2468ac" stroke-dasharray="4 4" fill-opacity="0" stroke-width="1""##
    );
    assert!(matches!(
        bar.texture,
        Some(Texture::Grid {
            pitch: 4.0,
            size: 3.0,
            shade: Some(_),
            ..
        })
    ));
    assert!(paint(MarkKind::Point, 3.0).texture.is_none());
}

#[test]
fn rules_are_refused_with_a_path_and_report_what_they_cannot_draw() {
    let theme = default_theme();
    let refuse = |input: Value| {
        StyleRules::compile(&input, theme, &["id", "category", "value"])
            .err()
            .unwrap()
    };
    let cases = [
        (json!({}), "invalidRules", "styleRules"),
        (json!([{ "when": true }]), "invalidRule", "styleRules[0]"),
        (
            json!([{ "when": true, "style": { "colour": "red" } }]),
            "unknownField",
            "styleRules[0].style.colour",
        ),
        (
            json!([{ "when": { "axis": "z", "gt": 1 }, "style": {} }]),
            "invalidField",
            "styleRules[0].when.axis",
        ),
        (
            json!([{ "when": { "in": [1, null] }, "style": {} }]),
            "invalidField",
            "styleRules[0].when.in[1]",
        ),
        (
            json!([{ "when": true, "style": { "strokeWidth": "thick" } }]),
            "invalidField",
            "styleRules[0].style.strokeWidth",
        ),
        (
            json!([{ "when": true, "style": {}, "then": {} }]),
            "unknownField",
            "styleRules[0].then",
        ),
        (
            json!([{ "when": { "field": "y", "gt": 1 }, "style": {} }]),
            "unknownField",
            "styleRules[0].when.field",
        ),
        (
            json!([{ "when": true, "style": { "fill": "nope" } }]),
            "invalidColor",
            "styleRules[0].style.fill",
        ),
        (
            json!([{ "when": true, "style": { "opacity": 2 } }]),
            "outOfRange",
            "styleRules[0].style.opacity",
        ),
        (
            json!([{ "when": true, "style": { "pattern": { "type": "hatch", "spacing": 0 } } }]),
            "outOfRange",
            "styleRules[0].style.pattern.spacing",
        ),
    ];
    for (input, code, path) in cases {
        let error = refuse(input.clone());
        assert_eq!((error.code, error.path.as_str()), (code, path), "{input}");
    }
    let compiled = StyleRules::compile(
        &json!([{ "when": true, "style": { "pattern": { "type": "hatch", "angle": 30 } } }]),
        theme,
        &[],
    )
    .unwrap();
    let noted: Vec<_> = compiled.diagnostics.iter().map(|d| d.code).collect();
    assert_eq!(noted, ["angleSnapped"]);
    for key in ["cursor", "mark", "glyph", "fillPattern"] {
        let error = refuse(json!([{ "when": true, "style": { (key): "pulse" } }]));
        assert_eq!(error.code, "unknownField");
        assert_eq!(error.path, format!("styleRules[0].style.{key}"));
    }
    let error = refuse(
        json!([{ "when": true, "style": { "pattern": { "type": "grid", "cell": "circle" } } }]),
    );
    assert_eq!(error.path, "styleRules[0].style.pattern.cell");
}

#[test]
fn a_later_rule_can_clear_a_texture_without_losing_the_color() {
    let theme = default_theme();
    let rules = StyleRules::compile(
        &json!([
            {"when":true,"style":{"fill":"#aabbcc","pattern":{"type":"grid"}}},
            {"when":true,"style":{"pattern":"none"}}
        ]),
        theme,
        &[],
    )
    .unwrap();
    let patch = rules.style(&Datum::default());
    let painted = Painted::resolve(MarkKind::Fill, patch.as_ref(), theme, 3.0);
    assert!(painted.texture.is_none());
    assert_eq!(painted.color, "#aabbcc");
}

fn texture(input: Value, area: Area) -> String {
    let theme = default_theme();
    let compiled =
        StyleRules::compile(&json!([{ "when": true, "style": input }]), theme, &[]).unwrap();
    let patch = compiled.style(&Datum::default());
    let painted = Painted::resolve(MarkKind::Fill, patch.as_ref(), theme, 3.0);
    let mut out = String::new();
    painted
        .texture
        .expect("a texture")
        .write(&mut out, &area, &painted.color, PaintMode::Inline)
        .unwrap();
    out
}

#[test]
fn repeating_squares_preserve_their_pixel_area_on_an_integer_grid() {
    let tile = |style: Value| {
        let theme = default_theme();
        let compiled =
            StyleRules::compile(&json!([{ "when": true, "style": style }]), theme, &[]).unwrap();
        let patch = compiled.style(&Datum::default());
        let painted = Painted::resolve(MarkKind::Fill, patch.as_ref(), theme, 3.0);
        let tile = painted.texture.unwrap().tile(None);
        let packet = serde_json::to_value(&tile).unwrap();
        let mut svg = String::new();
        tile.svg(&mut svg, "#267582");
        let path = packet["path"].as_str().unwrap();
        assert!(svg.contains(&format!(r#"d="{path}""#)));
        path.to_owned()
    };
    for state in ["pending", "projected"] {
        assert_eq!(tile(json!({"dataState":state})), "M0 0H3V3H0Z");
    }
    let grid = |cell, pitch, size| {
        tile(json!({"pattern":{"type":"grid","cell":cell,"pitch":pitch,"size":size}}))
    };
    assert_eq!(grid("square", 7., 4.), "M1 1H5V5H1Z");
    assert_eq!(grid("square", 4., 2.5), "M0.75 0.75H3.25V3.25H0.75Z");
    assert_eq!(grid("square", 4.5, 3.), "M0.75 0.75H3.75V3.75H0.75Z");
    assert_eq!(grid("diamond", 4., 3.), "M2 0.5L3.5 2L2 3.5L0.5 2Z");
}

#[test]
fn a_texture_is_clipped_geometry_with_no_paint_server() {
    let hatch = texture(
        json!({ "pattern": { "type": "hatch", "background": "#ffffff", "stroke": "#b2433f", "spacing": 4, "angle": 90 } }),
        Area {
            x: 10.0,
            y: 20.0,
            width: 9.0,
            height: 30.0,
        },
    );
    assert_eq!(
        hatch,
        concat!(
            r##"<svg data-layer="texture" aria-hidden="true" pointer-events="none" x="10.0" y="20.0" width="9.0" height="30.0" overflow="hidden">"##,
            r##"<rect width="9.0" height="30.0" fill="#ffffff"/>"##,
            // Stripes sit on the plot's lattice (12, 16), not the mark's own.
            r##"<path fill="none" stroke="#b2433f" stroke-width="1.5" d="M2 0v30M6 0v30"/></svg>"##
        )
    );
    for forbidden in ["url(", "<pattern", "<defs", " id="] {
        assert!(!hatch.contains(forbidden), "{forbidden}");
    }
    // Whole cells only: two 4px cells at a 6px pitch fit in 11px, centered.
    let grid = texture(
        json!({ "pattern": { "type": "grid", "cell": "square", "pitch": 6, "size": 4, "opacity": 0.5 } }),
        Area {
            x: 0.0,
            y: 0.0,
            width: 11.0,
            height: 5.0,
        },
    );
    // Each row of cells is one dashed stroke: a 4px dash every 6px.
    assert!(
        grid.ends_with(
            r##"<path fill="none" stroke="#2468ac" stroke-width="4" stroke-dasharray="4 2" stroke-opacity="0.5" d="M0.5 2.5h10"/></svg>"##
        ),
        "{grid}"
    );
    // A dot is a round cap on a dash too short to see.
    let dots = texture(
        json!({ "pattern": { "type": "grid", "cell": "dot", "pitch": 6, "size": 2 } }),
        Area {
            x: 0.0,
            y: 0.0,
            width: 14.0,
            height: 8.0,
        },
    );
    assert!(
        dots.ends_with(
            r##"<path fill="none" stroke="#2468ac" stroke-width="2" stroke-linecap="round" stroke-dasharray="0.01 5.99" d="M1 1h12.01M1 7h12.01"/></svg>"##
        ),
        "{dots}"
    );
    // Diagonals are exact, and an enormous mark gets a coarser lattice.
    let wide = texture(
        json!({ "pattern": { "type": "hatch", "spacing": 2 } }),
        Area {
            x: 0.0,
            y: 0.0,
            width: 16384.0,
            height: 16384.0,
        },
    );
    assert!(
        wide.matches('M').count() <= 513,
        "{}",
        wide.matches('M').count()
    );
    assert!(wide.len() < 32 * 1024);
}

#[test]
fn state_designs_replace_one_kind_and_preserve_the_other_v3_looks() {
    let defaults = default_theme().report();
    for state in ["pending", "projected"] {
        let pattern = &defaults["dataStates"][state]["fill"]["pattern"];
        assert_eq!(pattern["cell"], "square");
        assert_eq!(pattern["pitch"], 4.0);
        assert_eq!(pattern["size"], 3.0);
        assert_eq!(pattern["shade"], json!({"top":0.35,"bottom":1.0}));
    }
    assert_eq!(
        defaults["dataStates"]["pending"]["line"]["strokeOpacity"],
        0.5
    );
    assert_eq!(
        defaults["dataStates"]["pending"]["point"]["fillOpacity"],
        0.5
    );
    let theme = ok(json!({"version":1,"tokens":{"ink":"#ae3b13"},"dataStates":{
        "settled":{"fill":{"fill":"#314159"}},
        "pending":{
            "fill":{"fill":"{ink}","pattern":{"type":"grid","cell":{"polygon":[[0,0],[1,0],[0.5,1]]},"shade":{"top":1,"bottom":0.25}}},
            "line":{"stroke":"{ink}","strokeOpacity":0.75},
            "point":{"radius":1.5}
        },
        "projected":{"fill":{}}
    }}));
    let compiled = rules(
        json!([
            {"when":{"axis":"x","gte":1},"style":{"dataState":"pending"}},
            {"when":{"axis":"x","eq":2},"style":{"fill":"#123456","strokeOpacity":0.25}},
            {"when":{"axis":"x","eq":3},"style":{"dataState":"projected"}}
        ]),
        &theme,
    );
    let get = |kind, x| {
        let patch = compiled.style(&Datum {
            x: Some(x),
            ..Default::default()
        });
        Painted::resolve(kind, patch.as_ref(), &theme, 4.)
    };
    assert_eq!(get(MarkKind::Fill, 0.).fill.as_deref(), Some("#314159"));
    let pending = get(MarkKind::Fill, 1.);
    assert_eq!(pending.fill.as_deref(), Some("#ae3b13"));
    assert!(matches!(
        pending.texture,
        Some(Texture::Grid {
            cell: CellShape::Polygon(_),
            ..
        })
    ));
    assert_eq!(get(MarkKind::Line, 1.).stroke.as_deref(), Some("#ae3b13"));
    assert_eq!(get(MarkKind::Line, 1.).stroke_opacity, Some(0.75));
    assert_eq!(get(MarkKind::Point, 1.).radius, Some(6.));
    assert_eq!(get(MarkKind::Point, 1.).fill_opacity, None);
    assert_eq!(get(MarkKind::Fill, 2.).fill.as_deref(), Some("#123456"));
    assert_eq!(get(MarkKind::Line, 2.).stroke_opacity, Some(0.25));
    assert_eq!(get(MarkKind::Fill, 3.).texture, None);
    assert_eq!(get(MarkKind::Fill, 3.).stroke, None);
    assert_eq!(get(MarkKind::Line, 3.).dash.as_deref(), Some("4 4"));
    assert_eq!(get(MarkKind::Point, 3.).dash.as_deref(), Some("2 2"));
}

#[test]
fn drawing_descriptors_admit_only_bounded_cells_and_alpha() {
    for invalid in [
        json!({"cell":{"polygon":[[0,0],[1,0]]}}),
        json!({"cell":{"polygon":vec![[0.,1.];17]}}),
        json!({"cell":{"polygon":[[0,0],[1,0],[1.1,1]]}}),
        json!({"cell":{"polygon":[[0,0],[1,0],[0,1]],"path":"M0 0"}}),
        json!({"shade":{"top":0,"bottom":1.1}}),
        json!({"shade":{"top":0.45}}),
    ] {
        let mut pattern = invalid;
        pattern["type"] = "grid".into();
        let failure =
            resolve(&json!({"version":1,"dataStates":{"projected":{"fill":{"pattern":pattern}}}}))
                .unwrap_err();
        assert!(
            failure
                .path
                .starts_with("dataStates.projected.fill.pattern."),
            "{failure:?}"
        );
    }
}
