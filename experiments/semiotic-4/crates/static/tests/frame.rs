//! The furniture view: a chart with nothing around it has no chrome, axes
//! and a legend make room for themselves, a theme colors them, style rules
//! reach single records, and an intent is answered from the chart's layers.
use semiotic4_static::semantic::frame::{FrameView, MAX_AXES, MAX_SERIES, MAX_TICKS};
use serde_json::{json, Value};

fn bytes(value: &Value) -> Vec<u8> {
    serde_json::to_vec(value).unwrap()
}

fn read(bytes: &[u8]) -> Value {
    serde_json::from_slice(bytes).unwrap()
}

fn open(request: Value) -> FrameView {
    FrameView::open(&bytes(&request)).expect("the frame opens")
}

fn refused(result: Result<impl Sized, semiotic4_static::semantic::frame::Refusal>) -> Value {
    match result {
        Ok(_) => panic!("expected a refusal"),
        Err(refusal) => read(&refusal.to_json()),
    }
}

fn present(view: &FrameView, request: Value) -> Value {
    read(&view.present(&bytes(&request)).expect("the frame is placed"))
}

fn plot() -> Value {
    json!({ "width": 240, "height": 160 })
}

fn theme() -> Value {
    json!({
        "version": 1,
        "colors": {
            "background": "#101820",
            "categorical": ["#112233", "#445566", "#778899"],
            "sequential": ["#000000", "#ffffff"]
        },
        "axis": { "grid": { "visible": true } }
    })
}

fn labels(packet: &Value, axis: usize) -> Vec<String> {
    packet["axes"][axis]["ticks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tick| tick["label"].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn a_chart_with_nothing_around_it_has_no_chrome_and_no_margin() {
    let view = open(json!({ "chart": "pie" }));
    let packet = present(&view, json!({ "plot": plot() }));
    assert_eq!(packet["chrome"], "");
    assert_eq!(
        packet["viewport"],
        json!({ "width": 240.0, "height": 160.0, "plot": { "x": 0.0, "y": 0.0, "width": 240.0, "height": 160.0 } })
    );
    assert_eq!(packet["series"], json!([]));
    assert_eq!(packet["styles"], json!([]));
    assert_eq!(read(&view.report())["theme"], Value::Null);
}

#[test]
fn numeric_axes_label_the_ends_and_the_settled_middle() {
    let view = open(json!({ "chart": "bubble" }));
    let packet = present(
        &view,
        json!({ "plot": plot(), "axes": [
            { "side": "bottom", "scale": "linear", "domain": [0, 10], "range": [0, 240] },
            { "side": "left", "scale": "linear", "domain": [1.1, 5.8], "range": [160, 0] }
        ] }),
    );
    assert_eq!(labels(&packet, 0), ["0", "5", "10"]);
    assert_eq!(packet["axes"][0]["values"], json!([0.0, 5.0, 10.0]));
    assert_eq!(packet["axes"][0]["ticks"][1]["at"], 120.0);
    // The left axis runs up: its minimum is at the bottom of the plot.
    assert_eq!(labels(&packet, 1), ["1.1", "3.45", "5.8"]);
    assert_eq!(packet["axes"][1]["ticks"][0]["at"], 160.0);
    assert_eq!(packet["axes"][1]["ticks"][2]["at"], 0.0);
    let chrome = packet["chrome"].as_str().unwrap();
    assert!(chrome.starts_with(
        r#"<g xmlns="http://www.w3.org/2000/svg" aria-hidden="true" fill="currentColor" font-size="11"><path d="M0 0V160H240" fill="none" stroke="currentColor"/>"#
    ));
    assert!(chrome.contains(r#"text-anchor="start" dominant-baseline="auto">0</text>"#));
    assert!(chrome.contains(r#"text-anchor="end" dominant-baseline="auto">10</text>"#));
    // The axes take room on the left and below, and none is wasted on the right.
    let plot = &packet["viewport"]["plot"];
    assert!(plot["x"].as_f64().unwrap() >= 20.0);
    assert!(plot["y"].as_f64().unwrap() >= 6.0);
    let height = packet["viewport"]["height"].as_f64().unwrap();
    assert!(height >= 160.0 + plot["y"].as_f64().unwrap() + 22.0);
}

#[test]
fn a_host_may_word_the_ticks_and_the_engine_still_chooses_them() {
    let view = open(json!({ "chart": "bubble" }));
    let axis = |labels: Value| {
        json!({ "plot": { "width": 200, "height": 160 }, "axes": [
            { "side": "bottom", "scale": "linear", "domain": [0, 10], "range": [0, 200], "labels": labels }
        ] })
    };
    let short = present(&view, axis(json!(["a", "b", "c"])));
    assert_eq!(labels(&short, 0), ["a", "b", "c"]);
    // Long words do not all fit: the ends are kept and the middle goes.
    let long = present(&view, axis(json!(["nothing", "half of it", "all of it"])));
    assert_eq!(labels(&long, 0), ["nothing", "all of it"]);
    let wrong = view.present(&bytes(&axis(json!(["a", "b"]))));
    assert_eq!(refused(wrong)["error"], "invalidAxis");
}

fn bottom(width: f64, domain: [f64; 2], ticks: Value) -> Value {
    json!({ "plot": { "width": width, "height": 160 }, "axes": [
        { "side": "bottom", "scale": "linear", "domain": domain, "range": [0, width], "ticks": ticks }
    ] })
}

#[test]
fn a_request_may_name_its_ticks_and_the_ones_that_fit_are_kept() {
    let view = open(json!({ "chart": "bubble" }));
    let packet = present(
        &view,
        bottom(240.0, [0.0, 100.0], json!([0, 25, 50, 75, 100])),
    );
    assert_eq!(labels(&packet, 0), ["0", "25", "50", "75", "100"]);
    assert_eq!(
        packet["axes"][0]["values"],
        json!([0.0, 25.0, 50.0, 75.0, 100.0])
    );
    assert_eq!(packet["axes"][0]["ticks"][1]["at"], 60.0);
    // Each end reads into the plot, so neither takes room beside it.
    let chrome = packet["chrome"].as_str().unwrap();
    assert!(chrome.contains(r#"text-anchor="start" dominant-baseline="auto">0</text>"#));
    assert!(chrome.contains(r#"text-anchor="middle" dominant-baseline="auto">25</text>"#));
    assert!(chrome.contains(r#"text-anchor="end" dominant-baseline="auto">100</text>"#));
    assert_eq!(packet["viewport"]["plot"]["x"], 0.0);
    assert_eq!(packet["viewport"]["width"], 240.0);

    // They are drawn in the order of the scale, once each, and one outside
    // the domain is not drawn.
    let packet = present(
        &view,
        bottom(240.0, [0.0, 100.0], json!([50, -10, 100, 0, 50, 200])),
    );
    assert_eq!(labels(&packet, 0), ["0", "50", "100"]);
    assert_eq!(packet["axes"][0]["values"], json!([0.0, 50.0, 100.0]));
    let packet = present(&view, bottom(240.0, [0.0, 100.0], json!([-5, 105])));
    assert_eq!(labels(&packet, 0), Vec::<String>::new());

    // Where they cannot all fit the most are kept, the ends of the domain first.
    let packet = present(
        &view,
        bottom(60.0, [0.0, 100.0], json!([0, 25, 50, 75, 100])),
    );
    assert_eq!(labels(&packet, 0), ["0", "100"]);
    let packet = present(
        &view,
        bottom(110.0, [0.0, 100.0], json!([0, 25, 50, 75, 100])),
    );
    assert_eq!(labels(&packet, 0), ["0", "25", "50", "100"]);
    // Values inside the domain have no end to keep: as many as fit.
    let packet = present(&view, bottom(60.0, [0.0, 100.0], json!([20, 40, 60, 80])));
    assert_eq!(labels(&packet, 0), ["20", "60"]);

    // A scale drawn from right to left still reads into the plot at each end.
    let packet = present(
        &view,
        json!({ "plot": plot(), "axes": [
            { "side": "bottom", "scale": "linear", "domain": [0, 10], "range": [240, 0], "ticks": [0, 5, 10] }
        ] }),
    );
    assert_eq!(packet["axes"][0]["ticks"][0]["at"], 240.0);
    let chrome = packet["chrome"].as_str().unwrap();
    assert!(chrome.contains(r#"text-anchor="end" dominant-baseline="auto">0</text>"#));
    assert!(chrome.contains(r#"text-anchor="start" dominant-baseline="auto">10</text>"#));
    assert_eq!(packet["viewport"]["width"], 240.0);
}

#[test]
fn a_count_asks_for_round_values_and_a_coarser_step_where_they_do_not_fit() {
    let view = open(json!({ "chart": "bubble" }));
    let packet = present(&view, bottom(240.0, [0.0, 100.0], json!(5)));
    assert_eq!(labels(&packet, 0), ["0", "20", "40", "60", "80", "100"]);
    // A host words every value the axis might draw, at this step or a coarser one.
    assert_eq!(
        packet["axes"][0]["values"],
        json!([0.0, 20.0, 40.0, 50.0, 60.0, 80.0, 100.0])
    );
    // All of one step are drawn or none: a narrow plot takes the next step up.
    let packet = present(&view, bottom(100.0, [0.0, 100.0], json!(5)));
    assert_eq!(labels(&packet, 0), ["0", "50", "100"]);
    let packet = present(&view, bottom(30.0, [0.0, 100.0], json!(5)));
    assert_eq!(labels(&packet, 0), ["0"]);

    // Round values need not stand at the ends of the domain.
    let packet = present(&view, bottom(240.0, [3.0, 97.0], json!(5)));
    assert_eq!(labels(&packet, 0), ["20", "40", "60", "80"]);
    // A step below one is still the decimal a reader expects.
    let packet = present(&view, bottom(240.0, [0.0, 1.0], json!(5)));
    assert_eq!(labels(&packet, 0), ["0", "0.2", "0.4", "0.6", "0.8", "1"]);
    let packet = present(&view, bottom(240.0, [-1.3, 1.5], json!(4)));
    assert_eq!(labels(&packet, 0), ["-1", "-0.5", "0", "0.5", "1", "1.5"]);
    let packet = present(&view, bottom(240.0, [0.0, 0.003], json!(3)));
    assert_eq!(labels(&packet, 0), ["0", "0.001", "0.002", "0.003"]);
    let packet = present(&view, bottom(480.0, [0.0, 2.5e9], json!(5)));
    assert_eq!(
        labels(&packet, 0),
        ["0", "5e8", "1e9", "1.5e9", "2e9", "2.5e9"]
    );
    // One value is asked for and one step straddles the domain: half a step does not.
    let packet = present(&view, bottom(240.0, [0.41, 0.49], json!(1)));
    assert_eq!(labels(&packet, 0), ["0.45"]);

    // Labels down an axis are spaced by their height.
    let left = |ticks: Value| {
        json!({ "plot": plot(), "axes": [
            { "side": "left", "scale": "linear", "domain": [0, 100], "range": [160, 0], "ticks": ticks }
        ] })
    };
    let packet = present(&view, left(json!(10)));
    assert_eq!(labels(&packet, 0), ["0", "20", "40", "60", "80", "100"]);
    assert_eq!(packet["axes"][0]["ticks"][0]["at"], 160.0);
    assert_eq!(packet["axes"][0]["ticks"][5]["at"], 0.0);
    let packet = present(&view, left(json!(4)));
    assert_eq!(labels(&packet, 0), ["0", "20", "40", "60", "80", "100"]);

    // A domain with no round step a double holds exactly keeps its ends and its middle.
    let packet = present(&view, bottom(480.0, [0.0, 1e300], json!(5)));
    assert_eq!(labels(&packet, 0), ["0", "5e299", "1e300"]);
    let packet = present(&view, bottom(240.0, [7.0, 7.0], json!(5)));
    assert_eq!(labels(&packet, 0), ["7"]);
}

#[test]
fn a_host_words_the_ticks_a_request_asks_for() {
    let view = open(json!({ "chart": "bubble" }));
    let worded = |ticks: Value, labels: Value| {
        json!({ "plot": { "width": 300, "height": 160 }, "axes": [
            { "side": "bottom", "scale": "linear", "domain": [0, 100], "range": [0, 300],
              "ticks": ticks, "labels": labels }
        ] })
    };
    let packet = present(
        &view,
        worded(json!([0, 50, 100]), json!(["none", "half", "all"])),
    );
    assert_eq!(labels(&packet, 0), ["none", "half", "all"]);
    // At this width the two long endpoints fit together, but keeping them
    // would discard three short interior readings that also fit.
    let mut tight = bottom(240.0, [0.0, 100.0], json!([0, 25, 50, 75, 100]));
    let end = "x".repeat(17);
    tight["axes"][0]["labels"] = json!([end, "one", "two", "three", end]);
    assert_eq!(labels(&present(&view, tight), 0), ["one", "two", "three"]);
    // One word for every value the axis weighs, in the order it lists them.
    let percent = json!(["0%", "20%", "40%", "50%", "60%", "80%", "100%"]);
    let packet = present(&view, worded(json!(5), percent));
    assert_eq!(
        labels(&packet, 0),
        ["0%", "20%", "40%", "60%", "80%", "100%"]
    );
    // Longer words are measured as they are drawn, and take a coarser step.
    let long = json!([
        "nothing at all",
        "a fifth of it",
        "two fifths",
        "half of it",
        "three fifths",
        "four fifths",
        "all of it"
    ]);
    let packet = present(&view, worded(json!(5), long));
    assert_eq!(
        labels(&packet, 0),
        ["nothing at all", "half of it", "all of it"]
    );
    for (ticks, labels) in [
        (json!([0, 50, 100]), json!(["a", "b"])),
        (json!(5), json!(["a", "b", "c"])),
        (json!([0, 50, 100]), json!(["a", "b", 3])),
    ] {
        let wrong = view.present(&bytes(&worded(ticks, labels)));
        assert_eq!(refused(wrong)["error"], "invalidAxis");
    }
}

#[test]
fn ticks_that_are_not_a_count_or_a_list_of_numbers_are_refused() {
    let view = open(json!({ "chart": "bubble" }));
    let refusal = |ticks: Value| {
        refused(view.present(&bytes(&bottom(240.0, [0.0, 100.0], ticks))))["error"].clone()
    };
    for ticks in [
        json!(0),
        json!(-3),
        json!(2.5),
        json!("5"),
        json!(true),
        json!({}),
        json!([]),
        json!([1, "2"]),
        json!([1, null]),
    ] {
        assert_eq!(refusal(ticks.clone()), "invalidAxis", "{ticks}");
    }
    assert_eq!(refusal(json!(MAX_TICKS + 1)), "frameLimit");
    let many: Vec<Value> = (0..=MAX_TICKS).map(|value| json!(value)).collect();
    assert_eq!(refusal(json!(many)), "frameLimit");
    let most: Vec<Value> = (0..MAX_TICKS).map(|value| json!(value)).collect();
    let packet = present(&view, bottom(240.0, [0.0, MAX_TICKS as f64], json!(most)));
    assert_eq!(
        packet["axes"][0]["values"].as_array().unwrap().len(),
        MAX_TICKS
    );
    let packet = present(&view, bottom(240.0, [0.0, 1.0], json!(MAX_TICKS)));
    assert!(!labels(&packet, 0).is_empty());
}

#[test]
fn band_labels_are_thinned_by_a_stride_and_long_ones_are_cut() {
    let view = open(json!({ "chart": "grouped-bar" }));
    let ticks: Vec<Value> = (0..24)
        .map(|row| json!({ "at": 5.0 + 10.0 * row as f64, "label": format!("Row {row}") }))
        .collect();
    let packet = present(
        &view,
        json!({ "plot": plot(), "axes": [{ "side": "bottom", "scale": "band", "ticks": ticks }] }),
    );
    let shown = labels(&packet, 0);
    assert!(shown.len() < 24 && shown.len() > 2, "{shown:?}");
    assert_eq!(shown[0], "Row 0");
    // The stride is even: every shown label is the same number of rows on.
    let places: Vec<f64> = packet["axes"][0]["ticks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tick| tick["at"].as_f64().unwrap())
        .collect();
    let step = places[1] - places[0];
    assert!(places.windows(2).all(|pair| pair[1] - pair[0] == step));

    let left = present(
        &view,
        json!({ "plot": plot(), "axes": [{ "side": "left", "scale": "band", "ticks": [
            { "at": 40, "label": "A response option with a very long name indeed, far too long" },
            { "at": 120, "label": "No" }
        ] }] }),
    );
    let cut = labels(&left, 0);
    assert!(cut[0].ends_with('…') && cut[0].starts_with("A response"));
    assert_eq!(cut[1], "No");
    // A long label is cut before it takes more than a share of the plot.
    assert!(left["viewport"]["plot"]["x"].as_f64().unwrap() <= 240.0 * 0.35 + 16.0);
}

#[test]
fn a_legend_takes_rows_above_the_plot_and_counts_what_it_leaves_out() {
    let view = open(json!({ "chart": "bump" }));
    let series = |count: usize| -> Vec<Value> {
        (0..count)
            .map(|index| json!({ "label": format!("Series {index}"), "fill": "#267582" }))
            .collect()
    };
    let hidden = present(&view, json!({ "plot": plot(), "series": series(3) }));
    assert_eq!(hidden["chrome"], "");
    assert_eq!(hidden["series"], json!(["#267582", "#267582", "#267582"]));

    let shown = present(
        &view,
        json!({ "plot": plot(), "series": series(3), "legend": true }),
    );
    let chrome = shown["chrome"].as_str().unwrap();
    assert!(chrome.contains(r#"<g data-layer="legend" font-size="11">"#));
    assert_eq!(chrome.matches("<rect ").count(), 3);
    assert!(chrome.contains(">Series 2</text>"));
    assert!(shown["viewport"]["plot"]["y"].as_f64().unwrap() >= 16.0);

    let many = present(
        &view,
        json!({ "plot": plot(), "series": series(40), "legend": true, "swatch": "circle" }),
    );
    let chrome = many["chrome"].as_str().unwrap();
    let drawn = chrome.matches("<circle ").count();
    assert!(drawn < 40);
    assert!(chrome.contains(&format!(">+{} more</text>", 40 - drawn)));
    assert_eq!(many["series"].as_array().unwrap().len(), 40);
}

#[test]
fn a_retained_category_uses_the_same_color_on_the_mark_and_the_key() {
    let view = open(json!({ "chart": "grouped-bar", "theme": theme() }));
    let packet = present(
        &view,
        json!({
            "plot": plot(), "legend": true,
            "series": [{ "label": "Night", "paletteIndex": 1 }]
        }),
    );
    assert_eq!(packet["series"], json!(["#445566"]));
    assert!(packet["chrome"].as_str().unwrap().contains("#445566"));
    let place_refused = |request: Value| refused(view.present(&bytes(&request)));
    for bad in [json!(-1), json!(0.5), json!(256)] {
        assert_eq!(
            place_refused(json!({
                "plot": plot(), "series": [{ "label": "Bad", "paletteIndex": bad }]
            }))["error"],
            "invalidSeries"
        );
    }
}

#[test]
fn a_theme_draws_the_chrome_and_colors_the_series() {
    let view = open(json!({ "chart": "grouped-bar", "theme": theme() }));
    let report = read(&view.report());
    assert_eq!(report["theme"]["colors"]["background"], "#101820");
    assert_eq!(report["presentation"], "frame");
    let request = json!({
        "plot": plot(),
        "axes": [
            { "side": "left", "scale": "linear", "domain": [-4, 4], "range": [160, 0], "grid": true, "title": "Change" },
            { "side": "bottom", "scale": "band", "ticks": [{ "at": 60, "label": "A" }, { "at": 180, "label": "B" }], "title": "Group" }
        ],
        "series": [{ "label": "One", "fill": "#267582" }, { "label": "Two" }, { "label": "Three" }, { "label": "Four" }],
        "legend": true
    });
    let packet = present(&view, request.clone());
    // Colors follow the theme's categories and wrap past the last one.
    assert_eq!(
        packet["series"],
        json!(["#112233", "#445566", "#778899", "#112233"])
    );
    let chrome = packet["chrome"].as_str().unwrap();
    assert!(chrome.contains(r##"<rect data-layer="background" "##));
    assert!(chrome.contains(r##"fill="#101820""##));
    assert!(chrome.contains(r#"<g data-layer="grid" "#));
    assert!(chrome.contains(r#"<path data-layer="baseline" d="M0 80H240""#));
    assert!(chrome.contains(r#"transform="rotate(-90)""#));
    assert!(chrome.contains(">Change</text>") && chrome.contains(">Group</text>"));
    assert!(chrome.contains(r##"fill="#778899""##));

    // A page that forces its colors gets the built-in look and the same colors.
    let mut forced = request;
    forced["forced"] = json!(true);
    let forced = present(&view, forced);
    let chrome = forced["chrome"].as_str().unwrap();
    assert!(chrome.contains(r#"fill="currentColor" font-size="11""#));
    assert!(!chrome.contains("data-layer=\"background\""));
    assert_eq!(forced["series"], packet["series"]);

    // One series takes the theme's series color, not its first category.
    let single = present(
        &view,
        json!({ "plot": plot(), "series": [{ "label": "Only" }] }),
    );
    assert_eq!(single["series"][0], report["theme"]["colors"]["primary"]);
}

#[test]
fn a_ramp_is_colored_by_the_theme_and_lists_its_ends() {
    let plain = open(json!({ "chart": "choropleth" }));
    let request = json!({
        "plot": plot(),
        "legend": true,
        "ramp": { "domain": [0, 10], "values": [0, 5, 10], "stops": ["#d1e7e8", "#1c6d76"] }
    });
    let packet = present(&plain, request.clone());
    // Without a theme the mount's own colors stand, and the legend shows them.
    assert_eq!(packet["ramp"]["fills"], Value::Null);
    assert_eq!(packet["ramp"]["stops"], json!(["#d1e7e8", "#1c6d76"]));
    let chrome = packet["chrome"].as_str().unwrap();
    assert_eq!(chrome.matches(r#"data-layer="ramp""#).count(), 2);
    assert!(chrome.contains(">0</text>") && chrome.contains(">10</text>"));

    let themed = open(json!({ "chart": "choropleth", "theme": theme() }));
    let packet = present(&themed, request);
    assert_eq!(
        packet["ramp"]["fills"],
        json!(["#000000", "#808080", "#ffffff"])
    );
    assert_eq!(packet["ramp"]["stops"].as_array().unwrap().len(), 9);

    let unknown = FrameView::open(&bytes(&json!({
        "chart": "choropleth",
        "theme": { "version": 1, "colors": { "sequential": "nonesuch" } }
    })));
    let refusal = refused(unknown);
    assert_eq!(refusal["error"], "invalidTheme");
    assert_eq!(refusal["code"], "unknownScheme");
    // The same theme suits a chart that draws no ramp.
    open(
        json!({ "chart": "pie", "theme": { "version": 1, "colors": { "sequential": "nonesuch" } } }),
    );
}

#[test]
fn style_rules_reach_the_records_they_match() {
    let mut view = open(json!({
        "chart": "bubble",
        "styleRules": [
            { "when": { "field": "x", "gt": 5 }, "style": { "fill": "#aa0000", "radius": 9 } },
            { "when": { "field": "category", "eq": "late" }, "style": { "dataState": "pending" } }
        ]
    }));
    let request = json!({
        "plot": plot(),
        "records": [
            { "id": "a", "x": 1, "y": 2, "mark": "point", "radius": 4 },
            { "id": "b", "x": 8, "y": 2, "mark": "point", "radius": 4 },
            { "id": "c", "x": 2, "y": 2, "category": "late", "mark": "point", "radius": 4 }
        ]
    });
    let packet = present(&view, request.clone());
    let styles = packet["styles"].as_array().unwrap();
    assert_eq!(styles.len(), 2);
    assert_eq!(styles[0]["id"], "b");
    assert_eq!(styles[0]["index"], 1);
    assert_eq!(styles[0]["fill"], "#aa0000");
    assert_eq!(styles[0]["radius"], 9.0);
    assert_eq!(styles[1]["id"], "c");
    assert_eq!(styles[1]["state"], "pending");

    // A restyle replaces the rules, and a refused one leaves them in force.
    let unknown = view.restyle(&bytes(&json!({
        "styleRules": [{ "when": { "field": "weight", "gt": 1 }, "style": { "fill": "#000000" } }]
    })));
    let refusal = refused(unknown);
    assert_eq!(refusal["error"], "invalidStyleRules");
    assert_eq!(refusal["code"], "unknownField");
    assert_eq!(present(&view, request.clone())["styles"], packet["styles"]);
    view.restyle(&bytes(&json!({})))
        .expect("the look is cleared");
    assert_eq!(present(&view, request)["styles"], json!([]));
}

fn aims(report: &Value) -> Vec<(String, String)> {
    report["intent"]["aims"]
        .as_array()
        .unwrap()
        .iter()
        .map(|aim| {
            (
                aim["aim"].as_str().unwrap().to_owned(),
                aim["status"].as_str().unwrap().to_owned(),
            )
        })
        .collect()
}

fn intent(aims: &[&str]) -> Value {
    json!({ "priorities": aims })
}

#[test]
fn an_intent_is_answered_from_the_layers_a_chart_draws() {
    let none = read(&open(json!({ "chart": "bump" })).report());
    assert!(none.get("intent").is_none());
    assert_eq!(none["settings"], json!({}));

    let report = read(
        &open(json!({ "chart": "bump", "intent": intent(&["sequences", "groups", "flows"]) }))
            .report(),
    );
    assert_eq!(
        aims(&report),
        [
            ("sequences".to_owned(), "fixed".to_owned()),
            ("groups".to_owned(), "fixed".to_owned()),
            ("flows".to_owned(), "absent".to_owned())
        ]
    );
    assert_eq!(report["settings"], json!({}));
}

#[test]
fn a_stated_parts_aim_draws_a_stack_as_shares_unless_the_request_decides() {
    let set = read(&open(json!({ "chart": "stacked-bar", "intent": intent(&["parts"]) })).report());
    assert_eq!(aims(&set), [("parts".to_owned(), "set".to_owned())]);
    assert_eq!(set["settings"], json!({ "normalize": true }));
    assert_eq!(
        set["intent"]["aims"][0]["levers"],
        json!([{ "setting": "normalize", "value": true }])
    );

    let kept = read(
        &open(json!({ "chart": "stacked-bar", "intent": intent(&["parts"]), "normalize": false }))
            .report(),
    );
    assert_eq!(aims(&kept), [("parts".to_owned(), "overridden".to_owned())]);
    assert_eq!(kept["settings"], json!({}));
    assert_eq!(
        kept["intent"]["aims"][0]["levers"],
        json!([{ "setting": "normalize", "value": false }])
    );

    // A pie already reads as parts and has no setting that trades it.
    let pie = read(&open(json!({ "chart": "pie", "intent": intent(&["parts"]) })).report());
    assert_eq!(aims(&pie), [("parts".to_owned(), "fixed".to_owned())]);
    assert_eq!(pie["settings"], json!({}));
}

#[test]
fn every_chart_the_view_names_answers_an_intent() {
    for chart in [
        "bump",
        "area",
        "difference",
        "stacked-area",
        "multi-axis-line",
        "bubble",
        "quadrant",
        "candlestick",
        "scatterplot-matrix",
        "connected-scatterplot",
        "grouped-bar",
        "stacked-bar",
        "likert",
        "swimlane",
        "dot",
        "swarm",
        "box",
        "violin",
        "pie",
        "donut",
        "gauge",
        "funnel",
        "radar",
        "choropleth",
        "proportional-symbol-map",
        "flow-map",
        "distance-cartogram",
        "tile-map",
        "word-cloud",
        "intersections",
        "parallel-coordinates",
        "trajectories",
        "weighted-matrix",
        "weighted-network",
        "motif-braid",
        "dependency-forest",
        "resolution-atlas",
        "boundary-loom",
        "tree",
        "chord",
        "sankey",
        "process",
        "treemap",
        "circle-pack",
        "orbit",
    ] {
        let report = read(
            &open(json!({ "chart": chart, "intent": intent(&["measurements", "places"]) }))
                .report(),
        );
        let answered = aims(&report);
        assert_eq!(answered.len(), 2, "{chart}");
        assert!(
            answered
                .iter()
                .all(|(_, status)| status == "fixed" || status == "absent"),
            "{chart}: {answered:?}"
        );
    }
}

#[test]
fn malformed_requests_are_refused_by_name() {
    let open_refused = |request: Value| refused(FrameView::open(&bytes(&request)));
    assert_eq!(
        open_refused(json!({ "chart": "nonesuch" }))["error"],
        "unknownChart"
    );
    assert_eq!(open_refused(json!({}))["error"], "unknownChart");
    assert_eq!(
        open_refused(json!({ "chart": "pie", "scale": 2 }))["error"],
        "invalidInput"
    );
    assert_eq!(
        open_refused(json!({ "chart": "pie", "normalize": "yes" }))["error"],
        "invalidInput"
    );
    let theme = open_refused(json!({ "chart": "pie", "theme": { "version": 1, "colours": {} } }));
    assert_eq!(theme["error"], "invalidTheme");
    assert!(theme["path"].is_string());
    let intent = open_refused(json!({ "chart": "pie", "intent": { "priorities": ["nonesuch"] } }));
    assert_eq!(intent["error"], "invalidIntent");
    assert!(intent["path"].as_str().unwrap().starts_with("intent"));
    assert_eq!(refused(FrameView::open(b"[1]"))["error"], "invalidInput");

    let view = open(json!({ "chart": "pie" }));
    let place_refused = |request: Value| refused(view.present(&bytes(&request)));
    assert_eq!(place_refused(json!({}))["error"], "invalidPlot");
    assert_eq!(
        place_refused(json!({ "plot": { "width": 0, "height": 10 } }))["error"],
        "invalidPlot"
    );
    assert_eq!(
        place_refused(json!({ "plot": plot(), "margin": 4 }))["error"],
        "invalidInput"
    );
    for axis in [
        json!({ "side": "middle", "scale": "linear", "domain": [0, 1], "range": [0, 1] }),
        json!({ "side": "left", "scale": "log", "domain": [0, 1], "range": [0, 1] }),
        json!({ "side": "left", "scale": "linear", "domain": [0], "range": [0, 1] }),
        json!({ "side": "left", "scale": "linear", "domain": [0, 1], "range": [0, 1], "ticks": [] }),
        json!({ "side": "left", "scale": "band", "ticks": [{ "at": "x", "label": "A" }] }),
        json!({ "side": "left", "scale": "band", "ticks": [], "domain": [0, 1] }),
    ] {
        assert_eq!(
            place_refused(json!({ "plot": plot(), "axes": [axis] }))["error"],
            "invalidAxis",
            "{axis}"
        );
    }
    assert_eq!(
        place_refused(json!({ "plot": plot(), "series": [{ "fill": "#000000" }] }))["error"],
        "invalidSeries"
    );
    assert_eq!(
        place_refused(
            json!({ "plot": plot(), "notes": [{ "x": 1, "y": 1, "text": "a", "anchor": "left" }] })
        )["error"],
        "invalidNotes"
    );
    assert_eq!(
        place_refused(json!({ "plot": plot(), "records": [{ "value": 1 }] }))["error"],
        "invalidRecords"
    );
    assert_eq!(
        place_refused(json!({ "plot": plot(), "ramp": { "domain": [2, 1] } }))["error"],
        "invalidRamp"
    );
    assert_eq!(
        place_refused(json!({ "plot": plot(), "swatch": 4 }))["error"],
        "invalidInput"
    );

    let axis = json!({ "side": "left", "scale": "band", "ticks": [] });
    let axes: Vec<Value> = (0..=MAX_AXES).map(|_| axis.clone()).collect();
    assert_eq!(
        place_refused(json!({ "plot": plot(), "axes": axes }))["error"],
        "frameLimit"
    );
    let series: Vec<Value> = (0..=MAX_SERIES).map(|_| json!({ "label": "s" })).collect();
    assert_eq!(
        place_refused(json!({ "plot": plot(), "series": series }))["error"],
        "frameLimit"
    );
}

#[test]
fn notes_and_panel_axes_are_placed_where_the_mount_says() {
    let view = open(json!({ "chart": "radar" }));
    let packet = present(
        &view,
        json!({ "plot": plot(), "notes": [
            { "x": 120, "y": -4, "text": "Speed", "baseline": "auto" },
            { "x": 250, "y": 80, "text": "Range", "anchor": "start" }
        ] }),
    );
    let chrome = packet["chrome"].as_str().unwrap();
    assert!(chrome.contains(r#"<text data-layer="note" x="120" y="-4" text-anchor="middle" dominant-baseline="auto">Speed</text>"#));
    // The notes reach past the plot, and the viewport grows to hold them.
    assert!(packet["viewport"]["plot"]["y"].as_f64().unwrap() >= 15.0);
    assert!(packet["viewport"]["width"].as_f64().unwrap() >= 250.0 + 20.0);

    // An axis beside a panel inside the plot takes no margin of its own.
    let matrix = open(json!({ "chart": "scatterplot-matrix" }));
    let inner = present(
        &matrix,
        json!({ "plot": plot(), "axes": [
            { "side": "bottom", "scale": "linear", "domain": [0, 1], "range": [130, 230], "offset": 70 }
        ] }),
    );
    assert_eq!(inner["viewport"]["height"], 160.0);
    assert!(inner["chrome"].as_str().unwrap().contains(r#"x="130""#));
}

#[test]
fn a_face_of_one_width_makes_more_room_for_its_labels() {
    let request = json!({
        "plot": plot(),
        "axes": [{ "side": "bottom", "scale": "band", "ticks": [{ "at": 0, "label": "illicit" }, { "at": 240, "label": "illicit" }] }]
    });
    let margin = |family: &str| {
        let view = open(
            json!({ "chart": "area", "theme": { "version": 1, "typography": { "tickFontFamily": family } } }),
        );
        present(&view, request.clone())["viewport"]["plot"]["x"]
            .as_f64()
            .unwrap()
    };
    // Narrow letters are as wide as any other in a face of one width.
    assert!(margin("monospace") > margin("sans-serif") + 4.0);
    assert_eq!(margin("Menlo, monospace"), margin("monospace"));
}

#[test]
fn a_label_xml_cannot_carry_is_still_written_as_parseable_chrome() {
    let view = open(json!({ "chart": "scatterplot-matrix" }));
    let packet = present(
        &view,
        json!({
            "plot": plot(),
            "axes": [{ "side": "bottom", "scale": "band", "ticks": [{ "at": 120, "label": "A\u{1f}A & <b>" }] }],
            "notes": [{ "x": 10, "y": 10, "text": "\u{0}" }],
            "series": [{ "label": "\u{b}" }],
            "legend": true
        }),
    );
    let chrome = packet["chrome"].as_str().unwrap();
    assert!(chrome.contains(">A\u{fffd}A &amp; &lt;b&gt;</text>"));
    assert!(!chrome
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\t' | '\n' | '\r')));
    // The reading a host is told about keeps the label as it was given.
    assert_eq!(packet["axes"][0]["ticks"][0]["label"], "A\u{1f}A & <b>");
}

fn sizes(view: &FrameView, width: f64, height: f64) -> Value {
    let request = json!({ "plot": { "width": width, "height": height } });
    read(&view.sizes(&bytes(&request)).expect("the plot has sizes"))
}

#[test]
fn a_plot_of_the_usual_size_is_drawn_with_the_sizes_it_always_had() {
    let view = open(json!({ "chart": "bubble" }));
    let usual = json!({
        "point": 3.0, "mark": 12.0, "symbol": 16.0, "stroke": 1.75, "edge": 2.0,
        "cursor": 2.0, "outline": 3.0, "selection": 3.0, "innerRatio": 0.5
    });
    for (width, height) in [(240.0, 160.0), (600.0, 400.0), (96.5, 2000.0)] {
        let packet = sizes(&view, width, height);
        assert_eq!(packet["used"], usual, "{width} by {height}");
        assert_eq!(packet["crowded"], json!([]));
        assert_eq!(packet["box"], json!([width, height]));
    }
    // The side every size has settled by.
    assert_eq!(sizes(&view, 240.0, 160.0)["settles"], 96.0);
    // Just under it the largest symbol is the first to give way.
    let under = sizes(&view, 400.0, 90.0);
    assert_eq!(under["used"]["symbol"], 15.0);
    assert_eq!(under["used"]["mark"], 12.0);
}

#[test]
fn a_small_plot_is_drawn_with_what_fits_it_and_says_what_did_not() {
    let view = open(json!({ "chart": "donut" }));
    let strip = sizes(&view, 120.0, 24.0);
    assert_eq!(strip["used"]["point"], 1.5);
    assert_eq!(strip["used"]["mark"], 4.0);
    assert_eq!(strip["used"]["symbol"], 4.0);
    assert_eq!(strip["used"]["cursor"], 2.0);
    assert_eq!(strip["used"]["outline"], 2.0);
    assert_eq!(strip["used"]["selection"], 2.0);
    assert_eq!(strip["used"]["innerRatio"], 0.5);
    assert_eq!(strip["used"]["stroke"], 1.2);
    assert_eq!(strip["crowded"], json!([]));

    // Six pixels: the ring keeps two of its three, so the hole is a third.
    let small = sizes(&view, 24.0, 6.0);
    assert!((small["used"]["innerRatio"].as_f64().unwrap() - 1.0 / 3.0).abs() < 1e-12);
    assert_eq!(small["used"]["point"], 1.5);
    assert_eq!(small["crowded"], json!(["mark", "symbol"]));

    // Three pixels: nothing is larger than a quarter of the side, and the hole has closed.
    let tiny = sizes(&view, 3.0, 3.0);
    for name in [
        "point",
        "mark",
        "symbol",
        "stroke",
        "edge",
        "cursor",
        "outline",
        "selection",
    ] {
        assert_eq!(tiny["used"][name], 0.75, "{name}");
    }
    assert_eq!(tiny["used"]["innerRatio"], 0.0);
    assert_eq!(
        tiny["crowded"],
        json!([
            "point",
            "mark",
            "symbol",
            "stroke",
            "edge",
            "cursor",
            "outline",
            "selection",
            "ring"
        ])
    );

    // Every plot a chart can be given has sizes that fit inside it.
    for side in [1.0, 2.0, 5.0, 7.5, 11.0, 23.0, 47.0, 95.0, 96.0, 4096.0] {
        let packet = sizes(&view, 4096.0, side);
        for (name, size) in packet["used"].as_object().unwrap() {
            let size = size.as_f64().unwrap();
            if name == "innerRatio" {
                assert!((0.0..1.0).contains(&size), "{name} at {side}");
            } else {
                assert!(size > 0.0 && size <= side / 4.0, "{name} at {side}");
            }
        }
    }
}

#[test]
fn a_theme_sets_how_wide_its_own_selection_ring_is() {
    let wide = json!({ "version": 1, "selection": { "strokeWidth": 5 } });
    let view = open(json!({ "chart": "bubble", "theme": wide }));
    assert_eq!(sizes(&view, 240.0, 160.0)["used"]["selection"], 5.0);
    // A ring heavier than the built-in 3 keeps that proportion in a small plot.
    assert_eq!(
        sizes(&view, 120.0, 24.0)["used"]["selection"],
        24.0 * 5.0 / 36.0
    );
    assert_eq!(sizes(&view, 240.0, 160.0)["used"]["cursor"], 2.0);
    // It is drawn in full from the plot the built-in ring is.
    assert_eq!(sizes(&view, 36.0, 36.0)["used"]["selection"], 5.0);
    assert_eq!(sizes(&view, 36.0, 36.0)["settles"], 96.0);
}

#[test]
fn a_plot_with_no_room_has_no_sizes() {
    let view = open(json!({ "chart": "pie" }));
    for plot in [
        json!({ "width": 0, "height": 24 }),
        json!({ "width": 120, "height": -1 }),
        json!({ "width": 120 }),
        json!({ "width": 120, "height": 24, "depth": 1 }),
        json!("120x24"),
    ] {
        let refusal = refused(view.sizes(&bytes(&json!({ "plot": plot }))));
        assert_eq!(refusal["error"], "invalidPlot", "{plot}");
    }
    let unknown = json!({ "plot": { "width": 120, "height": 24 }, "axes": [] });
    assert_eq!(
        refused(view.sizes(&bytes(&unknown)))["error"],
        "invalidInput"
    );
    assert_eq!(refused(view.sizes(b"[]"))["error"], "invalidInput");
}
