//! Themes and style rules as the line and bar engine draws them.
use semiotic4_static::{render, resolve_theme, Mode, RowFeed};
use serde_json::{json, Value};

fn request(chart: &str, extra: Value) -> Vec<u8> {
    let rows = if chart == "bar" {
        json!([
            { "id": "a", "category": "North", "value": 40 },
            { "id": "b", "category": "South", "value": -10 },
            { "id": "c", "category": "East", "value": 25 }
        ])
    } else {
        json!([
            { "id": "p0", "x": 0, "y": 1 },
            { "id": "p1", "x": 1, "y": 4 },
            { "id": "p2", "x": 2, "y": 2 },
            { "id": "p3", "x": 3, "y": 5 },
            { "id": "p4", "x": 4, "y": 6 }
        ])
    };
    let mut request = json!({
        "version": 4,
        "chart": chart,
        "plot": { "width": 300, "height": 150 },
        "title": "Orders",
        "axes": { "x": { "label": "Week" }, "y": { "label": "Units" } },
        "seriesLabel": "2026",
        "rows": rows
    });
    request
        .as_object_mut()
        .unwrap()
        .extend(extra.as_object().unwrap().clone());
    serde_json::to_vec(&request).unwrap()
}

fn svg(chart: &str, extra: Value) -> String {
    String::from_utf8(render(&request(chart, extra), Mode::Svg).expect("renders")).unwrap()
}

fn scene(chart: &str, extra: Value) -> Value {
    serde_json::from_slice(&render(&request(chart, extra), Mode::Scene).expect("renders")).unwrap()
}

#[test]
fn naming_the_built_in_theme_changes_no_pixel_and_reports_what_was_resolved() {
    for chart in ["line", "bar"] {
        assert_eq!(
            svg(chart, json!({})),
            svg(chart, json!({ "theme": "semiotic" }))
        );
        let plain = scene(chart, json!({}));
        assert!(
            plain.get("theme").is_none()
                && plain.get("lineRuns").is_none()
                && plain.get("dataStates").is_none()
        );
        let mut named = scene(chart, json!({ "theme": "semiotic" }));
        let theme = named
            .as_object_mut()
            .unwrap()
            .remove("theme")
            .expect("a resolved theme");
        assert_eq!(named, plain);
        assert_eq!(theme["colors"]["primary"], "#2468ac");
        assert_eq!(theme["variables"]["--semiotic-text"], "#162936");
        assert_eq!(theme["diagnostics"], json!([]));
    }
}

#[test]
fn a_versioned_theme_restyles_the_whole_chart() {
    let theme = json!({
        "version": 1, "extends": "classic", "mode": "dark",
        "colors": {
            "primary": "#7fb0ee", "background": "#14181d", "text": "#eef1f4",
            "textSecondary": "#b9c2cb", "border": "#87919b", "grid": "#2f363d",
            "categorical": ["#7fb0ee", "#4cc173"]
        },
        "typography": { "fontFamily": "'Source Sans 3', sans-serif", "titleSize": 20, "tickSize": 12, "labelSize": 14 }
    });
    let out = svg("line", json!({ "theme": theme }));
    for expected in [
        r##"font-family="&apos;Source Sans 3&apos;, sans-serif""##,
        r##"<rect data-layer="background" "##,
        r##"fill="#14181d"/>"##,
        r##"<g data-layer="axes" fill="#b9c2cb" font-size="12" font-family="&apos;Source Sans 3&apos;, sans-serif">"##,
        r##"stroke="#87919b""##,
        r##"overflow="hidden" fill="#7fb0ee">"##,
        r##"<path data-layer="line" stroke="#7fb0ee" stroke-width="2" fill="none" d="##,
        r##"<g data-layer="labels" fill="#eef1f4"><text y="-44" font-size="20" font-weight="600">Orders</text><text y="-14" font-size="14">"##,
    ] {
        assert!(out.contains(expected), "{expected}\n{out}");
    }
    for old in ["#2468ac", "#162936", "#394957", "#79909e", "monospace"] {
        assert!(!out.contains(old), "{old}");
    }
    // Larger type moves the furniture and grows the viewport with it.
    let (plain, themed) = (
        scene("line", json!({})),
        scene("line", json!({ "theme": theme })),
    );
    assert_eq!(plain["plotRect"]["y"], 68.0);
    assert_eq!(themed["plotRect"]["y"], 72.0);
    assert!(themed["viewport"]["height"].as_f64() > plain["viewport"]["height"].as_f64());
    assert_eq!(themed["theme"]["scheme"], "dark");
}

#[test]
fn cascade_paint_lets_the_page_override_and_keeps_a_concrete_fallback() {
    let out = svg(
        "bar",
        json!({ "theme": {
            "version": 1, "paint": "cascade",
            "colors": { "primary": "var(--brand-interactive, #1a5fb4)" }
        } }),
    );
    assert!(out.contains(r##"fill="var(--semiotic-primary, var(--brand-interactive, #1a5fb4))">"##));
    assert!(out.contains(r##"<g data-layer="labels" fill="var(--semiotic-text, #162936)">"##));
    assert!(out.contains(r##"font-family="var(--semiotic-font-family, sans-serif)""##));
    // Sizes stay concrete: they are layout inputs, not paint.
    assert!(out.contains(r##"font-size="11""##));
    // Every paint the engine writes is one of three closed forms, so a host
    // can admit it with a single pattern.
    let paint = |value: &str| {
        let hex = |v: &str| {
            v.len() == 7 && v.starts_with('#') && v[1..].bytes().all(|b| b.is_ascii_hexdigit())
        };
        let inner = |v: &str| {
            hex(v)
                || v.strip_prefix("var(--")
                    .and_then(|r| r.strip_suffix(')'))
                    .and_then(|r| r.split_once(", "))
                    .is_some_and(|(name, fallback)| {
                        name.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
                            && hex(fallback)
                    })
        };
        value == "none"
            || inner(value)
            || value
                .strip_prefix("var(--semiotic-")
                .and_then(|r| r.strip_suffix(')'))
                .and_then(|r| r.split_once(", "))
                .is_some_and(|(role, fallback)| {
                    role.bytes()
                        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
                        && inner(fallback)
                })
    };
    for attribute in [" fill=\"", " stroke=\""] {
        for part in out.split(attribute).skip(1) {
            let value = part.split('"').next().unwrap();
            assert!(paint(value), "{value}");
        }
    }
}

#[test]
fn mark_and_axis_blocks_shape_the_chart() {
    let theme = json!({
        "version": 1,
        "axis": {
            "line": { "visible": false },
            "tick": { "visible": false },
            "grid": { "visible": true, "color": "#dde2e7", "dash": "2 2" },
            "baseline": { "width": 2 }
        },
        "legend": { "swatch": "circle", "swatchSize": 10 },
        "marks": { "bar": { "bandPadding": 0.5, "maxWidth": 24, "cornerRadius": 2 } }
    });
    let out = svg("bar", json!({ "theme": theme }));
    assert!(out.contains(
        r##"<g data-layer="grid" fill="none" stroke="#dde2e7" stroke-dasharray="2 2"><path d="M0 "##
    ));
    assert!(!out.contains(r##"<path d="M0 0V150.0H300.0""##));
    assert!(!out.contains(r##"<path d="M0 0v"##));
    assert!(out.contains(r##"data-layer="baseline" d="M0 120.0H300.0" fill="none" stroke="#586b79" stroke-width="2"/>"##));
    assert!(out.contains(r##"<circle cx="5" cy="0" r="5" fill="#2468ac"/><text x="17""##));
    assert!(out.contains(r##" rx="2""##));
    // Bands are 100px; half padding would give 50px bars, capped at 24 and centered.
    let bars = scene("bar", json!({ "theme": theme }))["bars"].clone();
    assert_eq!(bars[0]["width"], 24.0);
    assert_eq!(bars[0]["x"], 38.0);
    assert_eq!(bars[2]["x"], 238.0);
    // Without tick marks the labels close up, and the viewport with them.
    assert!(out.contains(r##"<text y="14" text-anchor="middle">North</text>"##));
}

#[test]
fn style_rules_color_marks_and_split_a_line_where_its_state_changes() {
    let rules = json!([
        { "when": { "axis": "y", "gte": 5 }, "style": { "fill": "var(--semiotic-danger)", "radius": 5 } },
        { "when": { "axis": "x", "gt": 2 }, "style": { "dataState": "projected" } }
    ]);
    let out = svg("line", json!({ "styleRules": rules }));
    // The stroke into the first projected point is already projected.
    assert!(out.contains(concat!(
        r##"<path data-layer="line" stroke="#2468ac" stroke-width="2" fill="none" d="M0.0 150.0L75.0 60.0L150.0 120.0"/>"##,
        r##"<path data-layer="line" stroke="#b2433f" stroke-width="2" fill="none" data-state="projected" stroke-dasharray="4 4" d="M150.0 120.0L225.0 30.0L300.0 0.0"/>"##,
    )), "{out}");
    assert!(out.contains(r##"aria-label="p2" cx="150.0" cy="120.0" r="3"/>"##));
    assert!(out.contains(r##"aria-label="p3, projected" cx="225.0" cy="30.0" r="5" data-state="projected" fill="#b2433f" stroke="#b2433f" stroke-dasharray="2 2" fill-opacity="0.2" stroke-width="1"/>"##));
    assert!(out.contains("<desc>5 of 5 records plotted. 0 omitted. 2 projected.</desc>"));
    let themed = scene("line", json!({ "styleRules": rules }));
    assert_eq!(
        themed["dataStates"],
        json!({"p3": "projected", "p4": "projected"})
    );
    assert_eq!(themed["lineRuns"], json!([[0, 0, 2], [0, 2, 4]]));
    // Geometry is untouched by style.
    assert_eq!(themed["segments"], scene("line", json!({}))["segments"]);
}

#[test]
fn a_bar_takes_a_semantic_fill_a_texture_and_a_state() {
    let rules = json!([
        { "when": { "field": "category", "eq": "South" },
          "style": { "pattern": { "type": "hatch", "background": "#fbe9e7", "stroke": "#b2433f", "angle": 45 } } },
        { "when": { "field": "id", "eq": "c" }, "style": { "dataState": "pending" } }
    ]);
    let out = svg("bar", json!({ "styleRules": rules }));
    assert!(out.contains(r##"aria-label="b" x="110.00000000000001" y="120.0" width="80.0" height="30.0" fill-opacity="0"/><svg data-layer="texture" aria-hidden="true" pointer-events="none" x="110.00000000000001" y="120.0" width="80.0" height="30.0" overflow="hidden"><rect width="80.0" height="30.0" fill="#fbe9e7"/><path fill="none" stroke="#b2433f" stroke-width="1.5" d="M"##), "{out}");
    assert!(out.contains(r##"aria-label="c, pending" x="210.0" y="45.0" width="80.0" height="75.0" data-state="pending" fill-opacity="0.3"/><svg data-layer="texture""##));
    assert!(out.contains("0 omitted. 1 pending.</desc>"));
    assert_eq!(
        scene("bar", json!({ "styleRules": rules }))["dataStates"],
        json!({"c": "pending"})
    );
    for forbidden in ["url(", "<pattern", "<defs", " style=", " class=", " id="] {
        assert!(!out.contains(forbidden), "{forbidden}");
    }
    // Record marks are still exactly the three rects, in order.
    assert_eq!(out.matches("data-source-id=").count(), 3);
}

#[test]
fn semantic_pages_keep_states_at_their_source_ids() {
    for (chart, id) in [("bar", "b"), ("line", "p1")] {
        let data = request(
            chart,
            json!({ "styleRules": [
            { "when": { "field": "id", "eq": id }, "style": { "dataState": "projected" } }
        ] }),
        );
        let bytes = semiotic4_static::semantic::render(&data, 1, 2, false).unwrap();
        let page: Value = serde_json::from_slice(&bytes).unwrap();
        let rows = &page["table"]["rows"];
        assert_eq!(rows[0]["id"], id);
        assert_eq!(rows[0]["details"]["dataState"], "projected");
        assert!(rows[1]["details"].get("dataState").is_none());
    }
}

#[test]
fn a_refused_appearance_names_itself_and_the_theme_operation_says_why() {
    let refused = |extra: Value| render(&request("bar", extra), Mode::Svg).unwrap_err();
    assert_eq!(
        refused(json!({ "theme": { "version": 1, "colors": { "text": "blu" } } })),
        "invalidTheme"
    );
    assert_eq!(refused(json!({ "theme": null })), "invalidTheme");
    assert_eq!(
        refused(json!({ "styleRules": [{ "when": { "field": "x", "gt": 1 }, "style": {} }] })),
        "invalidStyleRules"
    );
    assert_eq!(refused(json!({ "styleRules": {} })), "invalidStyleRules");

    let explain = |query: Value| -> Value {
        let bytes =
            resolve_theme(&serde_json::to_vec(&query).unwrap()).unwrap_or_else(|refusal| refusal);
        serde_json::from_slice(&bytes).unwrap()
    };
    assert_eq!(
        explain(json!({ "theme": { "version": 1, "colors": { "text": "blu" } } })),
        json!({
            "error": "invalidTheme", "code": "invalidColor", "path": "colors.text",
            "detail": "expected a hex, rgb(), hsl() or named color, or var(--name, <color>)"
        })
    );
    let rules = explain(
        json!({ "chart": "bar", "styleRules": [{ "when": { "field": "x", "gt": 1 }, "style": {} }] }),
    );
    assert_eq!(rules["error"], "invalidStyleRules");
    assert_eq!(rules["path"], "styleRules[0].when.field");
    assert_eq!(explain(json!({}))["theme"]["colors"]["primary"], "#2468ac");
    assert_eq!(
        explain(json!({ "theme": "dark" }))["theme"]["scheme"],
        "dark"
    );
    assert_eq!(
        explain(json!({ "themes": "dark" }))["error"],
        "invalidInput"
    );
}

#[test]
fn restyling_a_feed_keeps_its_rows_and_a_refused_restyle_changes_nothing() {
    let frame = |bytes: Vec<u8>| -> Value { serde_json::from_slice(&bytes).unwrap() };
    let (mut feed, opened) = RowFeed::open(&request("bar", json!({})), Mode::Frame).unwrap();
    let opened = frame(opened);
    feed.push(br#"[{"id":"d","category":"West","value":12}]"#, Mode::Frame)
        .unwrap();
    let dark = frame(
        feed.restyle(br#"{"theme":"semiotic-dark"}"#, Mode::Frame)
            .unwrap(),
    );
    assert_eq!(dark["scene"]["rows"].as_array().unwrap().len(), 4);
    assert_eq!(dark["scene"]["theme"]["scheme"], "dark");
    assert!(dark["svg"]
        .as_str()
        .unwrap()
        .contains(r##"fill="#6aa9e9">"##));
    assert_eq!(
        feed.restyle(br#"{"theme":{"version":1,"mode":"sepia"}}"#, Mode::Frame)
            .unwrap_err(),
        "invalidTheme"
    );
    assert_eq!(
        feed.restyle(br#"{"rows":[]}"#, Mode::Frame).unwrap_err(),
        "invalidInput"
    );
    // The next push still draws in the last accepted theme.
    let pushed = frame(
        feed.push(br#"[{"id":"e","category":"Up","value":3}]"#, Mode::Frame)
            .unwrap(),
    );
    assert_eq!(pushed["scene"]["theme"]["scheme"], "dark");
    // An empty restyle returns to the built-in appearance.
    let reset = frame(feed.restyle(b"{}", Mode::Frame).unwrap());
    assert!(reset["scene"].get("theme").is_none());
    assert!(reset["svg"]
        .as_str()
        .unwrap()
        .contains(r##"fill="#2468ac">"##));
    assert!(opened["scene"].get("theme").is_none());
}

fn dig<'a>(value: &'a Value, path: &str) -> &'a Value {
    path.split('.').fold(value, |value, part| match value {
        Value::Array(items) => &items[part.parse::<usize>().expect("an index")],
        other => &other[part],
    })
}

/// The cases every consumer of the theme contract reads: these tests, the
/// scatterplot's, the schema checks and the native/WASM parity check.
#[test]
fn the_shared_theme_fixture_draws_as_recorded() {
    let fixture: Value =
        serde_json::from_str(include_str!("../../../fixtures/theme-v1.json")).unwrap();
    for case in fixture["static"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let input = serde_json::to_vec(&case["input"]).unwrap();
        let svg = String::from_utf8(render(&input, Mode::Svg).expect(name)).unwrap();
        let scene: Value = serde_json::from_slice(&render(&input, Mode::Scene).unwrap()).unwrap();
        let texts = |key: &str| {
            let list = case[key].as_array().cloned().unwrap_or_default();
            list.into_iter()
                .map(|text| text.as_str().unwrap().to_owned())
        };
        for text in texts("svg") {
            assert!(svg.contains(&text), "{name}: expected {text}\n{svg}");
        }
        for text in texts("absent") {
            assert!(!svg.contains(&text), "{name}: unexpected {text}");
        }
        for (path, expected) in case["scene"].as_object().into_iter().flatten() {
            assert_eq!(dig(&scene, path), expected, "{name}: {path}");
        }
        if let Some(expected) = case.get("diagnostics") {
            let codes: Vec<_> = scene["theme"]["diagnostics"]
                .as_array()
                .unwrap()
                .iter()
                .map(|note| note["code"].clone())
                .collect();
            assert_eq!(&Value::Array(codes), expected, "{name}");
        }
    }
    let refusals = fixture["refusals"].as_array().unwrap();
    for case in refusals.iter().filter(|case| case["engine"] == "static") {
        let name = case["name"].as_str().unwrap();
        let input = serde_json::to_vec(&case["input"]).unwrap();
        assert_eq!(
            render(&input, Mode::Svg).unwrap_err(),
            case["error"].as_str().unwrap(),
            "{name}"
        );
        let why: Value =
            serde_json::from_slice(&semiotic4_static::appearance_refusal(&input).expect(name))
                .unwrap();
        for key in ["error", "code", "path"] {
            assert_eq!(why[key], case[key], "{name}: {key}");
        }
        assert!(!why["detail"].as_str().unwrap().is_empty());
    }
}

#[test]
fn an_acceptable_request_has_no_refusal_to_explain() {
    assert!(semiotic4_static::appearance_refusal(&request("bar", json!({}))).is_none());
    assert!(
        semiotic4_static::appearance_refusal(&request("bar", json!({ "theme": "classic" })))
            .is_none()
    );
    assert!(semiotic4_static::appearance_refusal(b"not json").is_none());
}

#[test]
fn projected_outlines_follow_the_series_even_when_hollow() {
    let mut spec = json!({
        "series":["North","South"],
        "rows":[
            {"id":"first","x":0,"y":0,"series":"North"},
            {"id":"second","x":1,"y":1,"series":"South"},
            {"id":"fill","x":2,"y":2,"series":"South"},
            {"id":"stroke","x":3,"y":3,"series":"South"}
        ],
        "styleRules":[
            {"when":{"axis":"x","gt":0},"style":{"dataState":"projected"}},
            {"when":{"field":"id","eq":"fill"},"style":{"fill":"#8a3a79"}},
            {"when":{"field":"id","eq":"stroke"},"style":{"stroke":"#224466"}}
        ]
    });
    for hollow in [false, true] {
        if hollow {
            spec["theme"] = json!({"version":1,"dataStates":{"projected":{"point":{"fill":"none","stroke":"mark"}}}});
        }
        let output = svg("line", spec.clone());
        for (id, fill, stroke) in [
            ("second", "#b3541e", "#b3541e"),
            ("fill", "#8a3a79", "#8a3a79"),
            ("stroke", "#b3541e", "#224466"),
        ] {
            let key = format!(r#"data-source-id="{id}""#);
            let point = output
                .split_once(&key)
                .unwrap()
                .1
                .split_once("/>")
                .unwrap()
                .0;
            let interior = if hollow { "none" } else { fill };
            assert!(point.contains(&format!(r#"fill="{interior}""#)), "{point}");
            assert!(point.contains(&format!(r#"stroke="{stroke}""#)), "{point}");
        }
    }
}

#[test]
fn bar_glyphs_use_the_same_density_without_resource_references() {
    for cell in ["diamond", "cross", "dot", "square"] {
        let out = svg(
            "bar",
            json!({"styleRules":[{"when":{"field":"id","eq":"c"},
            "style":{"pattern":{"type":"grid","cell":cell,"pitch":10,"size":5,"density":0.5}}}]}),
        );
        let overlay = out
            .split_once("data-layer=\"texture\"")
            .unwrap()
            .1
            .split_once("</svg>")
            .unwrap()
            .0;
        // An 80 by 75 bar fits 8 by 8 whole glyphs at this pitch.
        assert_eq!(overlay.matches('M').count(), 32, "{cell}");
        assert!(!out.contains("url("));
        assert!(!out.contains("<defs"));
    }
}
