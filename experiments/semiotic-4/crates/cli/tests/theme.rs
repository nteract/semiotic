//! Themes as the scatterplot engine draws and reports them.
use semiotic4_scatter::{render, RenderMode};
use serde_json::{json, Value};

fn request(extra: Value) -> Vec<u8> {
    let mut request = json!({
        "version": 2,
        "capacity": 8,
        "idType": "string",
        "plot": { "width": 300, "height": 200 },
        "commands": [
            { "op": "appendBatch", "expectedRevision": 0, "rows": [
                { "id": "A", "x": 1, "y": 2, "category": "north" },
                { "id": "B", "x": 3, "y": 5, "category": "south" },
                { "id": "C", "x": 2, "y": 4 }
            ] },
            { "op": "select", "expectedRevision": 1, "id": "A" }
        ]
    });
    request
        .as_object_mut()
        .unwrap()
        .extend(extra.as_object().unwrap().clone());
    serde_json::to_vec(&request).unwrap()
}

fn svg(extra: Value) -> String {
    String::from_utf8(render(&request(extra), RenderMode::Svg).expect("renders")).unwrap()
}

fn scene(extra: Value) -> Value {
    serde_json::from_slice(&render(&request(extra), RenderMode::Scene).expect("renders")).unwrap()
}

#[test]
fn naming_the_built_in_theme_changes_no_pixel_and_reports_what_was_resolved() {
    assert_eq!(svg(json!({})), svg(json!({ "theme": "semiotic" })));
    let plain = scene(json!({}));
    assert!(plain["presentation"].get("theme").is_none());
    let mut named = scene(json!({ "theme": "semiotic" }));
    let theme = named["presentation"]
        .as_object_mut()
        .unwrap()
        .remove("theme")
        .unwrap();
    assert_eq!(named, plain);
    assert_eq!(theme["selection"]["color"], "#121d28");
    assert_eq!(theme["diagnostics"], json!([]));
}

#[test]
fn a_theme_paints_chrome_points_and_selection() {
    let theme = json!({
        "version": 1,
        "extends": "semiotic-dark",
        "colors": { "background": "#101820" },
        "typography": { "fontFamily": "Inter, sans-serif", "tickFontFamily": "Inter, sans-serif", "titleWeight": 700 },
        "marks": { "point": { "radius": 5, "opacity": 0.8 } },
        "selection": { "color": "#ffd166", "strokeWidth": 3 }
    });
    let out = svg(json!({
        "theme": theme,
        "points": { "colors": { "north": "var(--semiotic-category-2)", "south": "{palette.south}" } }
    }).as_object().map(|request| {
        let mut request = request.clone();
        request["theme"]["tokens"] = json!({ "palette": { "south": "#06d6a0" } });
        Value::Object(request)
    }).unwrap());
    for expected in [
        r##"role="img" font-family="Inter, sans-serif""##,
        r##"<rect data-layer="background" "##,
        r##"<g data-layer="axes" font-family="Inter, sans-serif" font-size="11" fill="#b3c0c9">"##,
        r##"overflow="hidden" fill="#6aa9e9">"##,
        r##"r="5" fill="#f0a068" fill-opacity="0.8" data-selected="true" stroke="#ffd166" stroke-width="3"/>"##,
        r##"r="5" fill="#06d6a0" fill-opacity="0.8"/>"##,
        r##"<g data-layer="labels" fill="#e6edf2"><text y="-42" font-size="18" font-weight="700">"##,
    ] {
        assert!(out.contains(expected), "{expected}\n{out}");
    }
    // The wire scene stays concrete, so a canvas can paint it.
    let themed = scene(
        json!({ "theme": theme, "points": { "colors": { "north": "var(--semiotic-category-2)" } } }),
    );
    assert_eq!(themed["rows"][0]["fill"], "#f0a068");
    assert_eq!(themed["presentation"]["legend"]["fill"], "#6aa9e9");
    assert_eq!(themed["presentation"]["legend"]["radius"], 5.0);
    assert_eq!(
        themed["presentation"]["theme"]["tooltip"]["background"],
        "#f2f6f9"
    );
}

#[test]
fn cascade_paint_reaches_the_svg_but_never_the_wire_scene() {
    let extra = json!({ "theme": { "version": 1, "paint": "cascade" }, "points": { "fill": "var(--semiotic-info)" } });
    let out = svg(extra.clone());
    assert!(out.contains(r##"overflow="hidden" fill="var(--semiotic-info, #1f7a8c)">"##));
    assert!(out.contains(r##"stroke="var(--semiotic-selection-color, #121d28)""##));
    assert_eq!(scene(extra)["presentation"]["legend"]["fill"], "#1f7a8c");
}

#[test]
fn a_row_reports_its_svg_paint_only_when_it_differs_from_its_color() {
    let colors = json!({ "colors": { "north": "var(--semiotic-category-2)" } });
    let inline = scene(json!({ "theme": "semiotic", "points": colors }));
    assert_eq!(inline["rows"][0]["fill"], "#b3541e");
    assert!(inline["rows"][0].get("paint").is_none());
    let cascade = scene(json!({ "theme": { "version": 1, "paint": "cascade" }, "points": colors }));
    assert_eq!(cascade["rows"][0]["fill"], "#b3541e");
    assert_eq!(
        cascade["rows"][0]["paint"],
        "var(--semiotic-category-2, #b3541e)"
    );
}

#[test]
fn a_refused_theme_says_where_and_a_fixed_type_scale_is_reported() {
    let refused = render(
        &request(json!({ "theme": { "version": 1, "colors": { "text": "blu" } } })),
        RenderMode::Svg,
    )
    .unwrap_err();
    assert_eq!(refused["error"], "invalidTheme");
    assert_eq!(refused["path"], "colors.text");
    let points = render(
        &request(json!({ "theme": "semiotic", "points": { "fill": "nope" } })),
        RenderMode::Svg,
    )
    .unwrap_err();
    assert_eq!(
        (points["error"].as_str(), points["path"].as_str()),
        (Some("invalidPointStyle"), Some("points.fill"))
    );
    // Without a theme the point grammar is the original hex-only one.
    let legacy = render(
        &request(json!({ "points": { "fill": "steelblue" } })),
        RenderMode::Svg,
    )
    .unwrap_err();
    assert_eq!(legacy, json!({ "error": "invalidPointStyle" }));
    let large = scene(json!({ "theme": { "version": 1, "typography": { "tickSize": 14 } } }));
    let notes = large["presentation"]["theme"]["diagnostics"]
        .as_array()
        .unwrap();
    assert!(
        notes.iter().any(|note| note["code"] == "fixedTypeScale"),
        "{notes:?}"
    );
}

fn dig<'a>(value: &'a Value, path: &str) -> &'a Value {
    path.split('.').fold(value, |value, part| match value {
        Value::Array(items) => &items[part.parse::<usize>().expect("an index")],
        other => &other[part],
    })
}

/// The scatterplot's share of the cases every theme consumer reads.
#[test]
fn the_shared_theme_fixture_draws_as_recorded() {
    let fixture: Value =
        serde_json::from_str(include_str!("../../../fixtures/theme-v1.json")).unwrap();
    for case in fixture["scatter"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let input = serde_json::to_vec(&case["input"]).unwrap();
        let svg = String::from_utf8(render(&input, RenderMode::Svg).expect(name)).unwrap();
        let scene: Value =
            serde_json::from_slice(&render(&input, RenderMode::Scene).unwrap()).unwrap();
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
        let codes: Vec<_> = scene["presentation"]["theme"]["diagnostics"]
            .as_array()
            .unwrap()
            .iter()
            .map(|note| note["code"].clone())
            .collect();
        assert_eq!(Value::Array(codes), case["diagnostics"], "{name}");
    }
    let refusals = fixture["refusals"].as_array().unwrap();
    for case in refusals.iter().filter(|case| case["engine"] == "scatter") {
        let name = case["name"].as_str().unwrap();
        let input = serde_json::to_vec(&case["input"]).unwrap();
        let why = render(&input, RenderMode::Svg).unwrap_err();
        for key in ["error", "code", "path"] {
            assert_eq!(why[key], case[key], "{name}: {key}");
        }
    }
}
