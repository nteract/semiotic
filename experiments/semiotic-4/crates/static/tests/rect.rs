//! The rect presentation of a histogram, a heatmap and a waterfall: what a
//! host holds after any run of patches is what a fresh open would draw, a
//! chart without a theme keeps its built-in look, and a theme colors each.
use proptest::prelude::*;
use semiotic4_static::count::CountFeed;
use semiotic4_static::semantic::rect::{render, Output, RectView};
use semiotic4_static::time_plot::TimePlot;
use serde_json::{json, Value};
use std::collections::BTreeMap;

fn bytes(value: &Value) -> Vec<u8> {
    serde_json::to_vec(value).unwrap()
}

fn read(bytes: &[u8]) -> Value {
    serde_json::from_slice(bytes).unwrap()
}

/// An owner and the receipts it hands a view, as a browser host runs them.
enum Owner {
    Count(Box<CountFeed>),
    Time(TimePlot),
}

impl Owner {
    fn open(source: &Value) -> Option<Self> {
        let input = bytes(source);
        if source["chart"] == "waterfall" {
            TimePlot::open(&input).ok().map(Self::Time)
        } else {
            CountFeed::open(&input)
                .ok()
                .map(|owner| Self::Count(Box::new(owner)))
        }
    }

    fn snapshot(&self) -> Value {
        match self {
            Self::Count(owner) => serde_json::to_value(owner.snapshot()).unwrap(),
            Self::Time(owner) => read(owner.snapshot()),
        }
    }

    /// The receipt of one push, or `None` when the owner refuses the rows.
    fn push(&mut self, rows: &Value) -> Option<Value> {
        match self {
            Self::Count(owner) => owner
                .push(&bytes(rows))
                .ok()
                .map(|patch| serde_json::to_value(patch).unwrap()),
            Self::Time(owner) => owner
                .push(&bytes(rows))
                .ok()
                .map(|()| read(owner.snapshot())),
        }
    }
}

fn open(view: &Value, snapshot: &Value) -> RectView {
    RectView::open(&bytes(&json!({ "view": view, "snapshot": snapshot }))).expect("the view opens")
}

/// What a host holds: every packet applied in order.
#[derive(Debug, Default, PartialEq)]
struct Held {
    marks: BTreeMap<String, Value>,
    order: Option<Value>,
    chrome: Option<Value>,
    summary: Value,
    revision: Value,
    frame: Value,
}

impl Held {
    fn take(&mut self, packet: &[u8]) -> Value {
        let packet = read(packet);
        assert_eq!(packet["presentation"], "rect");
        let upsert = packet["upsert"].as_array().unwrap();
        if packet["replace"] == true {
            let named: Vec<&str> = upsert
                .iter()
                .map(|mark| mark["id"].as_str().unwrap())
                .collect();
            self.marks.retain(|id, _| named.contains(&id.as_str()));
        }
        for id in packet["remove"].as_array().unwrap() {
            self.marks.remove(id.as_str().unwrap());
        }
        for mark in upsert {
            self.marks
                .insert(mark["id"].as_str().unwrap().to_owned(), mark.clone());
        }
        if let Some(chrome) = packet.get("chrome") {
            self.chrome = Some(chrome.clone());
        }
        if let Some(order) = packet.get("order") {
            self.order = Some(order.clone());
        }
        self.summary = packet["summary"].clone();
        self.revision = packet["revision"].clone();
        self.frame = json!([packet["viewport"], packet["columns"], packet["title"]]);
        packet
    }
}

/// Run `pushes` through one long-lived view, then open a second view on the
/// owner's last snapshot: both hosts hold the same chart and read the same
/// pages. Returns `false` when the owner refuses the request.
fn patches_match_a_fresh_open(source: &Value, view: &Value, pushes: &[Value]) -> bool {
    let Some(mut owner) = Owner::open(source) else {
        return false;
    };
    let mut live = open(view, &owner.snapshot());
    let mut held = Held::default();
    held.take(&live.present());
    for rows in pushes {
        let Some(receipt) = owner.push(rows) else {
            continue;
        };
        live.apply(&bytes(&receipt)).expect("a receipt applies");
        held.take(&live.present());
    }
    let mut fresh = open(view, &owner.snapshot());
    let mut opened = Held::default();
    let first = opened.take(&fresh.present());
    assert_eq!(first["replace"], true);
    assert!(first.get("chrome").is_some());
    assert_eq!(held, opened);
    for (offset, limit) in [(0, 512), (1, 3), (10_000, 1)] {
        assert_eq!(
            live.semantics(offset, limit).unwrap(),
            fresh.semantics(offset, limit).unwrap()
        );
    }
    // Nothing more is owed once a packet is taken.
    let idle = read(&live.present());
    assert!(idle.get("chrome").is_none());
    if source["chart"] != "waterfall" {
        assert_eq!(idle["upsert"], json!([]));
        assert_eq!(idle["remove"], json!([]));
    }
    true
}

fn theme() -> Value {
    json!({ "version": 1, "colors": {
        "primary": "#3a5f9a", "categorical": ["#1f7a5c", "#a8582a", "#6b4fa0"],
        "sequential": ["#f4f6f8", "#20466e"], "diverging": ["#8a3b1f", "#f4f4f4", "#1f5f8a"],
        "success": "#2d7d46", "danger": "#b03a2e"
    } })
}

fn coordinate() -> impl Strategy<Value = Value> {
    prop_oneof![
        8 => (-4i32..40).prop_map(|n| json!(f64::from(n) / 4.0)),
        1 => Just(Value::Null),
        1 => prop_oneof![Just(json!(0.1)), Just(json!(0.30000000000000004)), Just(json!(1e9))],
    ]
}

fn amount() -> impl Strategy<Value = Value> {
    prop_oneof![
        6 => (-30i32..60).prop_map(|n| json!(n)),
        2 => prop_oneof![Just(json!(0)), Just(json!(0.5)), Just(json!(-1024)), Just(json!(1e15)), Just(json!(4.000000000000001))],
        1 => Just(Value::Null),
    ]
}

fn axis() -> impl Strategy<Value = Value> {
    prop_oneof![
        (1u32..9, prop_oneof![Just(1.0), Just(0.5), Just(2.5)])
            .prop_map(|(bins, step)| json!({ "start": 0, "step": step, "bins": bins })),
        (1u32..9).prop_map(|bins| json!({ "bins": bins })),
        (1u32..6).prop_map(|bins| json!({ "step": 1.5, "bins": bins })),
    ]
}

fn count_rows(heat: bool) -> impl Strategy<Value = Value> {
    let team = prop_oneof![
        Just(json!("A")),
        Just(json!("B")),
        Just(json!("é")),
        Just(Value::Null)
    ];
    prop::collection::vec((coordinate(), coordinate(), amount(), team), 0..7).prop_map(
        move |rows| {
            rows.into_iter()
                .map(|(x, y, n, team)| {
                    let mut row = json!({ "x": x, "n": n, "team": team });
                    if heat {
                        row["y"] = y;
                    }
                    row
                })
                .collect()
        },
    )
}

prop_compose! {
    fn count_chart()(
        heat in any::<bool>(),
        x in axis(),
        y in axis(),
        capacity in 1u32..24,
        measure in prop_oneof![Just(None), Just(Some("sum")), Just(Some("mean")), Just(Some("count"))],
        grouped in prop_oneof![Just(None), Just(Some("stacked")), Just(Some("grouped"))],
        themed in any::<bool>(),
        plot in prop_oneof![Just((440.0, 200.0)), Just((97.5, 33.0)), Just((900.0, 1.0))],
    )(
        data in count_rows(heat),
        pushes in prop::collection::vec((count_rows(heat), 0u8..12), 1..7),
        heat in Just(heat), x in Just(x), y in Just(y), capacity in Just(capacity), measure in Just(measure),
        grouped in Just(grouped), themed in Just(themed), plot in Just(plot),
    ) -> (Value, Value, Vec<Value>) {
        let chart = if heat { "heatmap" } else { "histogram" };
        let mut source = json!({ "chart": chart, "capacity": capacity, "x": x, "data": data });
        let mut view = json!({ "chart": chart, "x": x, "plot": { "width": plot.0, "height": plot.1 } });
        if heat {
            source["y"] = y.clone();
            view["y"] = y;
        }
        if let Some(measure) = measure {
            for request in [&mut source, &mut view] {
                request["valueField"] = json!("n");
                request["aggregation"] = json!(measure);
            }
        }
        if let Some(layout) = grouped.filter(|_| !heat) {
            source["categoryField"] = json!("team");
            view["categoryField"] = json!("team");
            view["categoryLayout"] = json!(layout);
        }
        if themed {
            view["theme"] = theme();
        }
        // One push in twelve replaces everything the owner retains.
        let pushes = pushes
            .into_iter()
            .map(|(rows, kind)| if kind == 0 { json!(["reset", rows]) } else { rows })
            .collect();
        (source, view, pushes)
    }
}

prop_compose! {
    fn waterfall()(
        timed in any::<bool>(),
        capacity in 1u32..9,
        themed in any::<bool>(),
        initial in prop_oneof![Just(None), Just(Some(12.5)), Just(Some(-40.0))],
        batches in prop::collection::vec(prop::collection::vec((amount(), any::<bool>()), 0..5), 1..7),
    ) -> (Value, Value, Vec<Value>) {
        let plot = json!({ "width": 300, "height": 120 });
        let mut source = json!({ "chart": "waterfall", "plot": plot, "capacity": capacity });
        if let Some(initial) = initial {
            source["initialValue"] = json!(initial);
        }
        let mut view = json!({ "chart": "waterfall", "plot": plot, "x": if timed { "time" } else { "step" } });
        if themed {
            view["theme"] = theme();
        }
        let mut next = 0;
        let pushes = batches
            .into_iter()
            .map(|rows| {
                rows.into_iter()
                    .map(|(value, named)| {
                        next += 1;
                        let mut row = json!({ "id": format!("r{next}"), "time": next, "value": value });
                        if named {
                            row["category"] = json!(format!("Step {next}"));
                        }
                        row
                    })
                    .collect()
            })
            .collect();
        (source, view, pushes)
    }
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(192))]

    #[test]
    fn count_patches_equal_a_fresh_open((source, view, pushes) in count_chart()) {
        prop_assert!(patches_match_a_fresh_open(&source, &view, &pushes));
    }

    #[test]
    fn waterfall_patches_equal_a_fresh_open((source, view, pushes) in waterfall()) {
        prop_assert!(patches_match_a_fresh_open(&source, &view, &pushes));
    }
}

#[test]
fn a_reset_and_a_rebin_equal_a_fresh_open() {
    let source = json!({ "chart": "histogram", "capacity": 4, "x": { "bins": 3 }, "categoryField": "team",
        "valueField": "n", "aggregation": "mean", "data": [{ "x": 1, "n": 2, "team": "A" }] });
    let view = json!({ "chart": "histogram", "x": { "bins": 3 }, "categoryField": "team", "categoryLayout": "grouped",
        "valueField": "n", "aggregation": "mean", "theme": theme() });
    let pushes = [
        json!([{ "x": 9, "n": -3, "team": null }]),
        json!(["reset", [{ "x": 2, "n": 1, "team": "B" }]]),
    ];
    assert!(patches_match_a_fresh_open(&source, &view, &pushes));
    let heat = json!({ "chart": "heatmap", "capacity": 4, "x": { "step": 1.5, "bins": 2 }, "y": { "bins": 3 },
        "data": [{ "x": 1, "y": 2 }] });
    let view = json!({ "chart": "heatmap", "x": { "step": 1.5, "bins": 2 }, "y": { "bins": 3 } });
    assert!(patches_match_a_fresh_open(
        &heat,
        &view,
        &[json!([{ "x": 40, "y": -2 }, { "x": 41, "y": 7 }])]
    ));
}

fn first_packet(source: Value, mut view: Value, look: Option<Value>) -> (Value, RectView) {
    if let Some(look) = look {
        view.as_object_mut()
            .unwrap()
            .extend(look.as_object().unwrap().clone());
    }
    let owner = Owner::open(&source).expect("the owner opens");
    let mut view = open(&view, &owner.snapshot());
    (read(&view.present()), view)
}

fn fills(packet: &Value) -> Vec<(&str, &str)> {
    let mut fills: Vec<_> = packet["upsert"]
        .as_array()
        .unwrap()
        .iter()
        .map(|mark| (mark["id"].as_str().unwrap(), mark["fill"].as_str().unwrap()))
        .collect();
    fills.sort();
    fills
}

fn histogram() -> (Value, Value) {
    let x = json!({ "start": 0, "step": 1, "bins": 4 });
    (
        json!({ "chart": "histogram", "capacity": 8, "x": x, "data": [{ "x": 0 }, { "x": 0 }, { "x": 1 }] }),
        json!({ "chart": "histogram", "x": x, "plot": { "width": 340, "height": 120 }, "title": "Wait times" }),
    )
}

fn teams() -> (Value, Value) {
    let x = json!({ "start": 0, "step": 1, "bins": 2 });
    (
        json!({ "chart": "histogram", "capacity": 8, "x": x, "categoryField": "team",
            "data": [{ "x": 0, "team": "B" }, { "x": 0, "team": "A" }, { "x": 1, "team": null }, { "x": 1, "team": "C" }] }),
        json!({ "chart": "histogram", "x": x, "categoryField": "team" }),
    )
}

fn heatmap() -> (Value, Value) {
    let axis = json!({ "start": 0, "step": 1, "bins": 2 });
    (
        json!({ "chart": "heatmap", "capacity": 8, "x": axis, "y": axis, "valueField": "v", "aggregation": "sum",
            "data": [{ "x": 0, "y": 0, "v": 4 }, { "x": 1, "y": 0, "v": 2 }, { "x": 1, "y": 1, "v": 0 }] }),
        json!({ "chart": "heatmap", "x": axis, "y": axis, "valueField": "v", "aggregation": "sum" }),
    )
}

fn changes() -> (Value, Value) {
    let plot = json!({ "width": 300, "height": 120 });
    (
        json!({ "chart": "waterfall", "plot": plot, "capacity": 8, "initialValue": 10,
            "data": [{ "id": "up", "time": 0, "value": 5 }, { "id": "down", "time": 1, "value": -8 }] }),
        json!({ "chart": "waterfall", "plot": plot }),
    )
}

#[test]
fn a_chart_without_a_theme_keeps_its_built_in_look() {
    let (source, view) = histogram();
    let (packet, _) = first_packet(source, view, None);
    assert_eq!(fills(&packet), [("bin:0", "#267582"), ("bin:1", "#267582")]);
    assert_eq!(
        packet["viewport"],
        json!({ "width": 408.0, "height": 156.0, "plot": { "x": 48.0, "y": 10.0, "width": 340.0, "height": 120.0 } })
    );
    assert_eq!(
        packet["chrome"],
        concat!(
            r#"<g xmlns="http://www.w3.org/2000/svg" aria-hidden="true" fill="currentColor" font-size="11">"#,
            r#"<path d="M0 0V120H340" fill="none" stroke="currentColor"/>"#,
            r#"<text x="0" y="137" text-anchor="middle" dominant-baseline="auto">0</text>"#,
            r#"<text x="85" y="137" text-anchor="middle" dominant-baseline="auto">1</text>"#,
            r#"<text x="255" y="137" text-anchor="middle" dominant-baseline="auto">3</text>"#,
            r#"<text x="340" y="137" text-anchor="middle" dominant-baseline="auto">4</text>"#,
            r#"<text x="-5" y="120" text-anchor="end" dominant-baseline="middle">0</text>"#,
            r#"<text x="-5" y="0" text-anchor="end" dominant-baseline="middle">2</text></g>"#
        )
    );
    assert!(packet["upsert"][0].get("paint").is_none());

    let (source, view) = teams();
    let (packet, _) = first_packet(source, view, None);
    assert_eq!(
        fills(&packet),
        [
            (r#"group:[0,"A"]"#, "hsl(65 55% 39%)"),
            (r#"group:[0,"B"]"#, "hsl(66 55% 39%)"),
            (r#"group:[1,"C"]"#, "hsl(67 55% 39%)"),
            ("group:[1,null]", "#68747d"),
        ]
    );

    let (source, view) = heatmap();
    let (packet, _) = first_packet(source, view, None);
    assert_eq!(
        fills(&packet),
        [
            ("bin:0", "rgb(10 84 102)"),
            ("bin:1", "rgb(119 161 170)"),
            ("bin:3", "rgb(227 237 237)")
        ]
    );

    // A waterfall's owner colors its own bars.
    let (source, view) = changes();
    let owner = Owner::open(&source).unwrap().snapshot();
    let (packet, _) = first_packet(source, view, None);
    let owned: Vec<_> = owner["marks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|mark| mark["fill"].clone())
        .collect();
    let drawn: Vec<_> = packet["upsert"]
        .as_array()
        .unwrap()
        .iter()
        .map(|mark| mark["fill"].clone())
        .collect();
    assert_eq!(drawn, owned);
    assert_eq!(packet["order"], json!(["up", "down"]));
}

/// The texts of a chrome's legend layer, in the order they are written.
fn legend(chrome: &str) -> Vec<String> {
    let Some(layer) = chrome.split(r#"<g data-layer="legend""#).nth(1) else {
        return Vec::new();
    };
    layer
        .split("</text>")
        .filter_map(|piece| piece.rsplit('>').next())
        .filter(|text| !text.is_empty() && !text.starts_with('<'))
        .map(str::to_owned)
        .collect()
}

#[test]
fn a_histogram_with_categories_lists_them_above_its_plot() {
    let (source, view) = teams();
    let (packet, _) = first_packet(source.clone(), view.clone(), None);
    let chrome = packet["chrome"].as_str().unwrap();
    // Records without a category come first, as the scene colors them.
    assert_eq!(legend(chrome), ["Uncategorized", "A", "B", "C"]);
    // Each entry wears the color of its bars, written as every host admits
    // it: the built-in look's `hsl()` is the hex a Canvas paints for it.
    let painted = fills(&packet);
    assert!(painted.contains(&("group:[0,\"A\"]", "hsl(65 55% 39%)")));
    assert!(painted.contains(&("group:[1,null]", "#68747d")));
    for swatch in ["#68747d", "#919a2d", "#8f9a2d", "#8d9a2d"] {
        assert!(
            chrome.contains(&format!(r#"fill="{swatch}"/>"#)),
            "{swatch}"
        );
    }
    assert!(!chrome.contains("hsl("));
    // The row is part of the margin: the plot keeps its size and moves down.
    let (plain, _) = first_packet(histogram().0, histogram().1, None);
    assert_eq!(legend(plain["chrome"].as_str().unwrap()), [""; 0]);
    let top = |packet: &Value| packet["viewport"]["plot"]["y"].as_f64().unwrap();
    assert_eq!(top(&packet), top(&plain) + 17.0);
    assert_eq!(packet["viewport"]["plot"]["height"], 200.0);
    assert_eq!(packet["viewport"]["height"], 200.0 + 10.0 + 17.0 + 26.0);

    // `legend: false` is the chart as it was before it had one.
    let owner = Owner::open(&source).unwrap();
    let opening = json!({ "view": view, "snapshot": owner.snapshot(), "legend": false });
    let mut bare = RectView::open(&bytes(&opening)).expect("the view opens");
    let bare = read(&bare.present());
    assert_eq!(legend(bare["chrome"].as_str().unwrap()), [""; 0]);
    assert_eq!(top(&bare), top(&plain));
    assert!(RectView::open(&bytes(
        &json!({ "view": view, "snapshot": owner.snapshot(), "legend": 1 })
    ))
    .is_err());

    // A category that arrives or leaves rewrites the chrome, in either layout.
    for layout in ["grouped", "stacked"] {
        let mut view = view.clone();
        view["categoryLayout"] = json!(layout);
        let mut owner = Owner::open(&source).unwrap();
        let mut held = open(&view, &owner.snapshot());
        held.present();
        let receipt = owner.push(&json!([{ "x": 1, "team": "D" }])).unwrap();
        held.apply(&bytes(&receipt)).unwrap();
        let next = read(&held.present());
        assert_eq!(
            legend(next["chrome"].as_str().unwrap()),
            ["Uncategorized", "A", "B", "C", "D"],
            "{layout}"
        );
        // A push that changes no category leaves the chrome alone.
        let receipt = owner.push(&json!([{ "x": 0, "team": "D" }])).unwrap();
        held.apply(&bytes(&receipt)).unwrap();
        let after = read(&held.present());
        assert!(
            after["chrome"].is_null() || legend(after["chrome"].as_str().unwrap()).len() == 5,
            "{layout}"
        );
    }

    // More categories than fit are counted, and the standalone SVG says the same.
    let x = json!({ "start": 0, "step": 1, "bins": 2 });
    let rows: Vec<Value> = (0..40)
        .map(|at| json!({ "x": at % 2, "team": format!("Team number {at:02}") }))
        .collect();
    let source = json!({ "chart": "histogram", "capacity": 64, "x": x, "categoryField": "team", "data": rows });
    let view = json!({ "chart": "histogram", "x": x, "categoryField": "team", "plot": { "width": 300, "height": 120 } });
    let (packet, _) = first_packet(
        source.clone(),
        view.clone(),
        Some(json!({ "theme": theme() })),
    );
    let texts = legend(packet["chrome"].as_str().unwrap());
    let shown = texts.len() - 1;
    assert!(shown >= 1 && shown < 40, "{texts:?}");
    assert_eq!(texts[shown], format!("+{} more", 40 - shown));
    let svg = String::from_utf8(
        render(
            &bytes(&json!({ "source": source, "view": view })),
            Output::Svg,
        )
        .unwrap(),
    )
    .unwrap();
    assert!(svg.contains(r#"<g data-layer="legend""#) && svg.contains(" more</text>"));
    let bare = render(
        &bytes(&json!({ "source": source, "view": view, "legend": false })),
        Output::Svg,
    )
    .unwrap();
    assert!(!String::from_utf8(bare)
        .unwrap()
        .contains(r#"data-layer="legend""#));
}

#[test]
fn a_heatmap_lists_its_color_scale_when_asked() {
    let (source, mut view) = heatmap();
    view["theme"] = theme();
    let owner = Owner::open(&source).unwrap();
    let scale = |legend: Value, view: &Value, owner: &Owner| {
        let mut opening = json!({ "view": view, "snapshot": owner.snapshot() });
        if !legend.is_null() {
            opening["legend"] = legend
        }
        read(
            &RectView::open(&bytes(&opening))
                .expect("the view opens")
                .present(),
        )
    };
    // Unasked, a heatmap is the chart it was before it had a key.
    let plain = scale(Value::Null, &view, &owner);
    assert_eq!(legend(plain["chrome"].as_str().unwrap()), [""; 0]);
    assert_eq!(plain, scale(json!(false), &view, &owner));
    // Asked, it lists its scale from zero to its largest cell, lowest first.
    let keyed = scale(json!(true), &view, &owner);
    let chrome = keyed["chrome"].as_str().unwrap();
    assert_eq!(legend(chrome), ["0", "1", "2", "3", "4"]);
    for far in [f64::MAX / 2.0, -f64::MAX / 2.0] {
        let mut extreme = source.clone();
        extreme["capacity"] = json!(1);
        extreme["data"] = json!([{ "x": 0, "y": 0, "v": far }]);
        let owner = Owner::open(&extreme).unwrap();
        let mut wide = view.clone();
        wide["plot"] = json!({ "width": 1600, "height": 180 });
        let shown = scale(json!(true), &wide, &owner);
        let labels = legend(shown["chrome"].as_str().unwrap());
        assert_eq!(labels.len(), 5);
        assert!(labels
            .iter()
            .all(|label| label.parse::<f64>().unwrap().is_finite()));
    }
    // Each stop wears the color a cell of that value has.
    assert_eq!(
        fills(&keyed),
        [
            ("bin:0", "#20466e"),
            ("bin:1", "#8a9eb3"),
            ("bin:3", "#f4f6f8")
        ]
    );
    let swatches: Vec<&str> = chrome
        .split(r#"<g data-layer="legend""#)
        .nth(1)
        .unwrap()
        .split(r#"fill=""#)
        .skip(1)
        .filter_map(|piece| piece.split('"').next())
        .filter(|fill| fill.starts_with('#'))
        .collect();
    assert_eq!(
        [swatches[0], swatches[2], swatches[4]],
        ["#f4f6f8", "#8a9eb3", "#20466e"],
        "{chrome}"
    );
    // The row is part of the margin, and the cells keep their size and colors.
    let top = |packet: &Value| packet["viewport"]["plot"]["y"].as_f64().unwrap();
    assert!(top(&keyed) > top(&plain) + 12.0);
    assert_eq!(
        keyed["viewport"]["plot"]["height"],
        plain["viewport"]["plot"]["height"]
    );
    assert_eq!(fills(&keyed), fills(&plain));
    // A scale that crosses zero lists both sides around it, and the key follows the
    // scale, whose ends are the round ones the summary names.
    let axis = json!({ "start": 0, "step": 1, "bins": 2 });
    let signed = json!({ "chart": "heatmap", "capacity": 8, "x": axis, "y": axis, "valueField": "v", "aggregation": "sum",
        "data": [{ "x": 0, "y": 0, "v": 4 }, { "x": 1, "y": 0, "v": -8 }] });
    let mut owner = Owner::open(&signed).unwrap();
    let opening = json!({ "view": view, "snapshot": owner.snapshot(), "legend": true });
    let mut held = RectView::open(&bytes(&opening)).expect("the view opens");
    let first = read(&held.present());
    assert_eq!(
        legend(first["chrome"].as_str().unwrap()),
        ["-8", "-4", "0", "2", "4"]
    );
    let receipt = owner.push(&json!([{ "x": 0, "y": 1, "v": 12 }])).unwrap();
    held.apply(&bytes(&receipt)).unwrap();
    let next = read(&held.present());
    assert_eq!(
        legend(next["chrome"].as_str().unwrap()),
        ["-8", "-4", "0", "8", "16"]
    );
    // The built-in look paints a cell `rgb()`, which a host's SVG does not admit.
    // Its swatches are the same colors written as hex.
    let (source, bare) = heatmap();
    let owner = Owner::open(&source).unwrap();
    let built_in = scale(json!(true), &bare, &owner);
    let chrome = built_in["chrome"].as_str().unwrap();
    assert!(fills(&built_in).contains(&("bin:0", "rgb(10 84 102)")));
    assert!(
        chrome.contains(r##"fill="#e3eded"/>"##) && chrome.contains(r##"fill="#0a5466"/>"##),
        "{chrome}"
    );
    assert!(!chrome.contains("rgb("), "{chrome}");
    // A histogram or a waterfall has no scale to list.
    let (source, view) = histogram();
    let owner = Owner::open(&source).unwrap();
    assert_eq!(
        legend(
            scale(json!(true), &view, &owner)["chrome"]
                .as_str()
                .unwrap()
        ),
        [""; 0]
    );
}

#[test]
fn an_axis_turned_off_takes_no_margin_and_a_label_titles_its_axis() {
    let (source, view) = histogram();
    let owner = Owner::open(&source).unwrap();
    let opened = |extra: Value| {
        let mut opening = json!({ "view": view, "snapshot": owner.snapshot() });
        opening
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        RectView::open(&bytes(&opening)).map(|mut view| read(&view.present()))
    };
    let chrome = |packet: &Value| packet["chrome"].as_str().unwrap().to_owned();
    let full = opened(json!({})).unwrap();
    assert!(chrome(&full).contains(r#"d="M0 0V120H340""#));

    // With neither axis the plot is the whole chart, and the marks are the same.
    let bare = opened(json!({ "axes": { "x": false, "y": false } })).unwrap();
    assert_eq!(
        bare["viewport"],
        json!({ "width": 340.0, "height": 120.0, "plot": { "x": 0.0, "y": 0.0, "width": 340.0, "height": 120.0 } })
    );
    assert!(!chrome(&bare).contains("<text") && !chrome(&bare).contains("<path"));
    assert_eq!(bare["upsert"], full["upsert"]);

    // One axis keeps its own line and labels.
    let across = opened(json!({ "axes": { "y": false } })).unwrap();
    assert!(chrome(&across).contains(r#"d="M0 120H340""#));
    assert!(!chrome(&across).contains(r#"text-anchor="end""#));
    let along = opened(json!({ "axes": { "x": false } })).unwrap();
    assert!(chrome(&along).contains(r#"d="M0 0V120""#));
    assert!(!chrome(&along).contains(r#"text-anchor="middle""#));
    assert_eq!(
        along["viewport"]["plot"]["x"],
        full["viewport"]["plot"]["x"]
    );

    // A label is its axis's title, and the margin grows to hold it.
    let titled = opened(json!({ "labels": { "xLabel": "Minutes", "yLabel": "Visits" } })).unwrap();
    let drawn = chrome(&titled);
    assert!(drawn.contains(">Minutes</text>"));
    assert!(drawn.contains(r#"transform="rotate(-90)""#) && drawn.contains(">Visits</text>"));
    let side = |packet: &Value, key: &str| packet["viewport"][key].as_f64().unwrap();
    assert_eq!(side(&titled, "height"), side(&full, "height") + 17.0);
    assert_eq!(side(&titled, "width"), side(&full, "width") + 17.0);
    assert_eq!(bare["upsert"], titled["upsert"]);

    // The title of an axis that is off is not drawn and takes no room.
    let off = opened(json!({ "axes": { "x": false }, "labels": { "xLabel": "Minutes" } })).unwrap();
    assert!(!chrome(&off).contains("Minutes"));
    assert_eq!(off["viewport"], along["viewport"]);

    for refused in [
        json!({ "axes": { "z": true } }),
        json!({ "axes": false }),
        json!({ "labels": { "y2Label": "Other" } }),
        json!({ "labels": { "xLabel": 4 } }),
    ] {
        assert!(opened(refused.clone()).is_err(), "{refused}");
    }

    // A theme draws the same axes in its own ink.
    let themed = {
        let mut view = view.clone();
        view["theme"] = theme();
        let opening = json!({ "view": view, "snapshot": owner.snapshot(),
            "axes": { "y": false }, "labels": { "xLabel": "Minutes" } });
        read(&RectView::open(&bytes(&opening)).unwrap().present())
    };
    let drawn = chrome(&themed);
    assert!(drawn.contains(">Minutes</text>") && !drawn.contains(r#"text-anchor="end""#));
    assert!(!drawn.contains(r#"data-layer="grid""#) || !drawn.contains(r#"<path d="M0 0"#));
}

#[test]
fn a_label_xml_cannot_carry_still_leaves_the_chrome_parseable() {
    let x = json!({ "start": 0, "step": 1, "bins": 2 });
    let source = json!({ "chart": "histogram", "capacity": 4, "x": x, "categoryField": "team",
        "data": [{ "x": 0, "team": "a\u{1f}b" }, { "x": 1, "team": "plain" }] });
    let view = json!({ "chart": "histogram", "x": x, "categoryField": "team" });
    let (packet, _) = first_packet(source, view, None);
    let chrome = packet["chrome"].as_str().unwrap();
    assert!(!chrome.contains('\u{1f}'));
    assert_eq!(legend(chrome), ["a\u{fffd}b", "plain"]);
}

#[test]
fn a_theme_colors_each_chart() {
    let look = || Some(json!({ "theme": theme() }));
    let (source, view) = histogram();
    let (packet, _) = first_packet(source, view, look());
    assert_eq!(fills(&packet), [("bin:0", "#3a5f9a"), ("bin:1", "#3a5f9a")]);
    let chrome = packet["chrome"].as_str().unwrap();
    assert!(!chrome.contains("currentColor"), "{chrome}");
    assert!(chrome.contains("font-family="), "{chrome}");

    // Categories take the palette in sorted order; a record without one is neutral.
    let (source, view) = teams();
    let (packet, mut live) = first_packet(source.clone(), view, look());
    let neutral = fills(&packet)[3].1.to_owned();
    assert_eq!(
        fills(&packet),
        [
            (r#"group:[0,"A"]"#, "#1f7a5c"),
            (r#"group:[0,"B"]"#, "#a8582a"),
            (r#"group:[1,"C"]"#, "#6b4fa0"),
            ("group:[1,null]", neutral.as_str()),
        ]
    );
    assert!(!["#1f7a5c", "#a8582a", "#6b4fa0"].contains(&neutral.as_str()));
    // A category that leaves moves the ones after it up the palette.
    let mut owner = Owner::open(&source).unwrap();
    let receipt = owner
        .push(&json!(["reset", [{ "x": 0, "team": "B" }, { "x": 1, "team": "C" }]]))
        .unwrap();
    live.apply(&bytes(&receipt)).unwrap();
    let packet = read(&live.present());
    assert_eq!(
        fills(&packet),
        [
            (r#"group:[0,"B"]"#, "#1f7a5c"),
            (r#"group:[1,"C"]"#, "#a8582a")
        ]
    );

    // A scale from zero samples the sequential ramp, end to end.
    let (source, view) = heatmap();
    let (packet, _) = first_packet(source, view, look());
    assert_eq!(
        fills(&packet),
        [
            ("bin:0", "#20466e"),
            ("bin:1", "#8a9eb3"),
            ("bin:3", "#f4f6f8")
        ]
    );
    // A scale that crosses zero diverges around it.
    let axis = json!({ "start": 0, "step": 1, "bins": 2 });
    let signed = json!({ "chart": "heatmap", "capacity": 8, "x": axis, "y": axis, "valueField": "v", "aggregation": "sum",
        "data": [{ "x": 0, "y": 0, "v": 4 }, { "x": 1, "y": 0, "v": -4 }, { "x": 1, "y": 1, "v": 0 }] });
    let (_, view) = heatmap();
    let (packet, _) = first_packet(signed, view, look());
    assert_eq!(
        fills(&packet),
        [
            ("bin:0", "#1f5f8a"),
            ("bin:1", "#8a3b1f"),
            ("bin:3", "#f4f4f4")
        ]
    );

    // Gains and losses take the theme's success and danger roles…
    let (source, view) = changes();
    let (packet, _) = first_packet(source.clone(), view.clone(), look());
    assert_eq!(fills(&packet), [("down", "#b03a2e"), ("up", "#2d7d46")]);
    // …unless the author chose the color of that direction.
    let mut authored = source;
    authored["positiveColor"] = json!("#123456");
    let mut request = view;
    request["positiveColor"] = json!("#123456");
    let (packet, _) = first_packet(authored, request, look());
    assert_eq!(fills(&packet), [("down", "#b03a2e"), ("up", "#123456")]);
}

#[test]
fn style_rules_paint_single_marks_and_name_their_state() {
    let rules = json!([
        { "when": { "field": "value", "gte": 2 }, "style": { "fill": "#aa3311", "stroke": "#220000", "strokeWidth": 2, "opacity": 0.5 } },
        { "when": { "field": "id", "eq": "bin:1" }, "style": { "dataState": "pending" } }
    ]);
    let (source, view) = histogram();
    let (packet, live) = first_packet(source, view, Some(json!({ "styleRules": rules })));
    let page = read(&live.semantics(1, 1).unwrap());
    let details = &page["table"]["rows"][0]["details"];
    assert_eq!(details["dataState"], "pending");
    assert_eq!(details["bin"]["count"], 1);
    let marks = packet["upsert"].as_array().unwrap();
    let mark = |id: &str| marks.iter().find(|mark| mark["id"] == id).unwrap();
    assert_eq!(mark("bin:0")["fill"], "#aa3311");
    assert_eq!(mark("bin:0")["paint"]["stroke"], "#220000");
    assert_eq!(mark("bin:0")["paint"]["strokeWidth"], 2.0);
    // The rectangle's own opacity belongs to a host's transitions.
    assert_eq!(mark("bin:0")["paint"]["fillOpacity"], 0.5);
    assert_eq!(mark("bin:0")["paint"]["strokeOpacity"], 0.5);
    assert!(mark("bin:0")["paint"].get("opacity").is_none());
    assert!(mark("bin:0").get("label").is_none());
    // A state is said in words, never by appearance alone.
    assert_eq!(mark("bin:1")["fill"], "#267582");
    assert_eq!(mark("bin:1")["paint"]["state"], "pending");
    assert_eq!(mark("bin:1")["label"], "X [1, 2), Count 1, pending");
    // Rules alone leave the chart's built-in axes.
    assert!(packet["chrome"].as_str().unwrap().contains("currentColor"));
}

#[test]
fn a_restyle_repaints_every_mark_and_the_axes_without_reopening() {
    let (source, view) = histogram();
    let (first, mut live) = first_packet(source, view, None);
    assert_eq!(read(&live.present()).get("chrome"), None);
    live.restyle(&bytes(&json!({ "theme": theme() }))).unwrap();
    let themed = read(&live.present());
    assert_eq!(themed["replace"], true);
    assert_eq!(themed["revision"], first["revision"]);
    assert_eq!(fills(&themed), [("bin:0", "#3a5f9a"), ("bin:1", "#3a5f9a")]);
    assert_ne!(themed["chrome"], first["chrome"]);
    // A refused look leaves the one in use.
    let refused = live
        .restyle(&bytes(
            &json!({ "theme": { "version": 1, "colors": { "text": "blu" } } }),
        ))
        .unwrap_err();
    assert_eq!(read(&refused.to_json())["error"], "invalidTheme");
    assert_eq!(read(&live.present())["upsert"], json!([]));
    // No look at all is the built-in one again, byte for byte.
    live.restyle(b"{}").unwrap();
    let plain = read(&live.present());
    assert_eq!(plain["chrome"], first["chrome"]);
    assert_eq!(plain["upsert"], first["upsert"]);
    assert_eq!(plain["viewport"], first["viewport"]);
}

#[test]
fn a_refusal_says_which_field_and_why() {
    let (source, view) = heatmap();
    let snapshot = Owner::open(&source).unwrap().snapshot();
    let refuse = |extra: Value| {
        let mut view = view.clone();
        view.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        let refusal = RectView::open(&bytes(&json!({ "view": view, "snapshot": snapshot })))
            .err()
            .expect("the view is refused");
        read(&refusal.to_json())
    };
    let theme = refuse(json!({ "theme": { "version": 1, "colors": { "text": "blu" } } }));
    assert_eq!(theme["error"], "invalidTheme");
    assert_eq!(theme["path"], "colors.text");
    assert!(theme["code"].is_string() && theme["detail"].is_string());
    // A heatmap samples its ramp, so it needs the stops of a named one.
    let scheme = refuse(json!({ "theme": { "version": 1, "colors": { "sequential": "plaid" } } }));
    assert_eq!(
        [&scheme["error"], &scheme["code"], &scheme["path"]],
        ["invalidTheme", "unknownScheme", "colors.sequential"]
    );
    let rule =
        refuse(json!({ "styleRules": [{ "when": { "field": "x", "gt": 1 }, "style": {} }] }));
    assert_eq!(rule["error"], "invalidStyleRules");
    assert_eq!(rule["path"], "styleRules[0].when.field");
    assert_eq!(
        refuse(json!({ "plot": { "width": 0, "height": 10 } })),
        json!({ "error": "invalidPlot" })
    );
    assert_eq!(
        refuse(json!({ "colour": "red" })),
        json!({ "error": "invalidInput" })
    );
    // A histogram never samples a ramp, so the same theme opens it.
    let (source, mut view) = histogram();
    view["theme"] = json!({ "version": 1, "colors": { "sequential": "plaid" } });
    open(&view, &Owner::open(&source).unwrap().snapshot());
}

#[test]
fn a_page_carries_what_the_presentation_knows() {
    let (source, view) = histogram();
    let (_, live) = first_packet(source, view, None);
    let page = read(&live.semantics(0, 1).unwrap());
    assert_eq!(page["sourceRevision"], 0);
    assert_eq!(page["table"]["totalRows"], 2);
    assert_eq!(page["table"]["nextOffset"], 1);
    assert_eq!(page["table"]["rows"][0]["cells"], json!(["[0, 1)", 2.0]));
    assert_eq!(
        page["table"]["rows"][0]["details"],
        json!({ "bin": { "dimensions": [{ "field": "X", "label": "[0, 1)" }], "count": 2, "aggregation": "count" } })
    );
    let evidence = &page["evidence"];
    assert_eq!(evidence["component"], "Histogram");
    assert_eq!(evidence["basis"], "aggregate");
    assert_eq!(evidence["scope"], "occupied bins");
    assert_eq!(
        evidence["observations"],
        json!({ "retained": 3, "counted": 3, "omitted": 0 })
    );
    assert_eq!(evidence["ariaLabel"], "Wait times");
    assert!(live.semantics(0, 0).is_err() && live.semantics(0, 513).is_err());

    let (source, view) = changes();
    let (_, live) = first_packet(source, view, None);
    let page = read(&live.semantics(0, 100).unwrap());
    assert_eq!(page["evidence"]["component"], "WaterfallChart");
    assert_eq!(page["evidence"]["basis"], "render");
    assert_eq!(page["evidence"]["scope"], "retained changes");
    assert!(page["evidence"].get("observations").is_none());
    assert_eq!(
        page["table"]["rows"][1]["details"],
        json!({ "change": { "before": 15.0, "after": 7.0 } })
    );
    let (source, view) = changes();
    let rules = json!({ "styleRules": [
        { "when": { "field": "id", "eq": "down" }, "style": { "dataState": "projected" } }
    ] });
    let (_, styled) = first_packet(source, view, Some(rules));
    let page = read(&styled.semantics(1, 1).unwrap());
    assert_eq!(
        page["table"]["rows"][0]["details"],
        json!({ "change": { "before": 15.0, "after": 7.0 }, "dataState": "projected" })
    );
}

#[test]
fn the_native_writer_draws_the_scene_a_host_presents() {
    let (source, view) = histogram();
    let job = bytes(&json!({ "source": source, "view": view, "pushes": [[{ "x": 3 }], []] }));
    let scene = read(&render(&job, Output::Scene).unwrap());
    assert_eq!(scene["revision"], 2);
    let svg = String::from_utf8(render(&job, Output::Svg).unwrap()).unwrap();
    assert!(svg.starts_with(r#"<svg xmlns="http://www.w3.org/2000/svg" role="group" aria-label="Wait times" width="408" height="156" viewBox="-48 -10 408 156">"#), "{svg}");
    for expected in [
        r##"<rect role="img" tabindex="0" data-source-id="bin:0" x="0" y="0" width="85" height="120" fill="#267582" aria-label="X [0, 1), Count 2"/>"##,
        r##"<rect role="img" tabindex="0" data-source-id="bin:3" x="255" y="60" width="85" height="60" fill="#267582" aria-label="X [3, 4), Count 1"/>"##,
        r#"<desc>4 of 4 retained observations binned.</desc>"#,
    ] {
        assert!(svg.contains(expected), "{expected}\n{svg}");
    }
    let page = read(
        &render(
            &job,
            Output::Semantics {
                offset: 2,
                limit: 5,
            },
        )
        .unwrap(),
    );
    assert_eq!(page["table"]["rows"][0]["id"], "bin:3");
    let frame = read(&render(&job, Output::Evidence).unwrap());
    assert_eq!(frame["svg"], svg);
    assert_eq!(frame["semanticScene"]["sourceRevision"], 2);
    assert_eq!(
        frame["semanticScene"]["table"]["rows"][2],
        page["table"]["rows"][0]
    );
    assert_eq!(frame["evidence"], page["evidence"]);
    // The owner refuses its request for the writer as it does for a host.
    let refused = render(
        &bytes(&json!({ "source": { "chart": "histogram", "bins": 4 }, "view": view })),
        Output::Svg,
    )
    .unwrap_err();
    assert!(read(&refused.to_json())["error"].is_string());
    assert!(render(b"{\"view\":{}}", Output::Svg).is_err());
}

#[test]
fn waterfall_connectors_join_shared_balances_without_adding_observations() {
    let (mut source, view) = changes();
    source["gap"] = json!(12);
    source["initialValue"] = json!(0);
    source["data"] = json!([
        {"id":"A","time":0,"value":4}, {"id":"B","time":1,"value":2},
        {"id":"C","time":2,"value":-3}, {"id":"D","time":3,"value":-1},
        {"id":"E","time":4,"value":2}
    ]);
    let mut job = json!({ "source": source, "view": view });
    let frame = |job: &Value| read(&render(&bytes(job), Output::Evidence).unwrap());
    let plain = frame(&job);
    assert!(!plain["svg"].as_str().unwrap().contains("connectors"));
    job["view"]["connectors"] = json!(false);
    assert_eq!(frame(&job), plain);
    job["view"]["connectors"] = json!(true);
    let connected = frame(&job);
    assert_eq!(plain["semanticScene"], connected["semanticScene"]);
    assert_eq!(plain["evidence"], connected["evidence"]);
    let svg = String::from_utf8(render(&bytes(&job), Output::Svg).unwrap()).unwrap();
    assert_eq!(connected["svg"], svg);
    let layer = svg.split_once(r#"<g data-layer="connectors""#).unwrap().1;
    let (lines, rest) = layer.split_once("</g>").unwrap();
    assert!(rest.starts_with(r#"<g data-layer="marks">"#));
    assert!(lines.contains(r#"aria-hidden="true" pointer-events="none""#));
    assert_eq!(lines.matches("<line ").count(), 4);
    // A continued rise, a peak, a continued fall and a valley.
    for (left, right, y) in [
        (54, 66, "40"),
        (114, 126, "0.5"),
        (174, 186, "60"),
        (234, 246, "79.5"),
    ] {
        let expected = format!(r#"<line x1="{left}" x2="{right}" y1="{y}" y2="{y}""#);
        assert!(lines.contains(&expected), "{lines}");
    }
    job["source"]["gap"] = json!(0);
    assert!(!frame(&job)["svg"].as_str().unwrap().contains("connectors"));
    job["source"]["gap"] = json!(12);
    job["view"]["x"] = json!("time");
    for (i, row) in job["source"]["data"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .enumerate()
    {
        row["time"] = json!(4 - i);
    }
    let reverse = frame(&job);
    assert!(reverse["svg"]
        .as_str()
        .unwrap()
        .contains(r#"<line x1="246" x2="234" y1="40""#));
    for invalid in [json!(null), json!("true"), json!(1)] {
        job["view"]["connectors"] = invalid;
        assert!(render(&bytes(&job), Output::Svg).is_err());
    }
    let (source, mut view) = histogram();
    view["connectors"] = json!(true);
    assert!(render(&bytes(&json!({"source":source,"view":view})), Output::Svg).is_err());
}

#[test]
fn a_hidden_change_breaks_the_waterfall_connector_after_a_push() {
    let (mut source, mut view) = changes();
    source["initialValue"] = json!(0);
    source["gap"] = json!(12);
    source["data"] = json!([{"id":"A","time":0,"value":4}, {"id":"B","time":1,"value":2}]);
    view["x"] = json!("time");
    view["connectors"] = json!(true);
    // The equal times on either side of B leave it no space. Its change
    // still counts, so the visible bars A and C have no balance in common.
    let job = json!({ "source": source, "view": view,
        "pushes": [[{"id":"C","time":0,"value":-3}, {"id":"D","time":2,"value":-1}]]
    });
    let svg = String::from_utf8(render(&bytes(&job), Output::Svg).unwrap()).unwrap();
    assert_eq!(svg.matches("data-source-id=").count(), 3);
    let layer = svg.split_once(r#"data-layer="connectors""#).unwrap().1;
    assert_eq!(
        layer
            .split_once("</g>")
            .unwrap()
            .0
            .matches("<line ")
            .count(),
        1
    );
    assert!(layer.contains(r#"<line x1="144" x2="156" y1="60" y2="60""#));
}

#[test]
fn browser_words_change_only_the_axis_packet() {
    let (source, mut view) = histogram();
    view["units"] = json!({"x":{"currency":"GBP"}});
    let snapshot = Owner::open(&source).unwrap().snapshot();
    let mut custom = RectView::open(&bytes(&json!({
        "view":view, "snapshot":snapshot, "format":[true,true], "axes":{"y":false}
    })))
    .unwrap();
    let packet = read(&custom.present());
    assert_eq!(packet["tickValues"], json!({"x":[0.,1.,3.,4.]}));
    assert!(custom.format_ticks(br#"{"x":["missing"]}"#).is_err());
    let words = read(
        &custom
            .format_ticks(br#"{"x":["<start>","one","","end"]}"#)
            .unwrap(),
    );
    let chrome = words["chrome"].as_str().unwrap();
    assert!(chrome.contains("&lt;start&gt;") && chrome.contains(">end<"));
    assert!(!chrome.contains("GBP"));
    let job = json!({"source":source,"view":view,"axes":{"y":false}});
    let portable = read(&render(&bytes(&job), Output::Scene).unwrap());
    assert_eq!(packet["upsert"], portable["upsert"]);
    assert!(portable["chrome"].as_str().unwrap().contains("GBP"));
    assert!(portable.get("tickValues").is_none());
    let svg = String::from_utf8(render(&bytes(&job), Output::Svg).unwrap()).unwrap();
    assert!(svg.contains("GBP") && !svg.contains("start&gt;"));
}

#[test]
fn money_and_time_are_display_units_not_bin_identity() {
    let (mut source, mut view) = heatmap();
    let day = 86_400_000;
    let x = json!({"start":0,"step":day,"bins":2});
    source["x"] = x.clone();
    view["x"] = x;
    view["plot"] = json!({"width":240,"height":140});
    source["data"][1]["x"] = json!(day);
    source["data"][2]["x"] = json!(day);
    let mut job = json!({"source":source,"view":view,"legend":true});
    let scene = |job: &Value| read(&render(&bytes(job), Output::Scene).unwrap());
    let plain = scene(&job);
    job["view"]["units"] = json!({"x":{"time":"utc"},"y":{"currency":"EUR","minimumFractionDigits":0},"value":{"currency":"USD"}});
    let packet = scene(&job);
    let chrome = packet["chrome"].as_str().unwrap();
    assert!(packet["summary"]
        .as_str()
        .unwrap()
        .contains("from USD 0.00 to USD 4.00"));
    assert_eq!(
        legend(chrome),
        ["USD 0.00", "USD 1.00", "USD 2.00", "USD 3.00", "USD 4.00"]
    );
    assert!(
        packet["viewport"]["plot"]["y"].as_f64().unwrap()
            > plain["viewport"]["plot"]["y"].as_f64().unwrap()
    );
    assert!(chrome.contains(">1970-01-01<") && chrome.contains(">EUR 0<"));
    assert_eq!(
        packet["upsert"][0]["cells"],
        json!([
            "[1970-01-01, 1970-01-02)",
            "[EUR 0, EUR 1)",
            "1",
            "USD 4.00"
        ])
    );
    assert_eq!(
        packet["upsert"][2]["cells"],
        json!(["≥ 1970-01-02", "≥ EUR 1", "1", "USD 0.00"])
    );
    for (i, mark) in packet["upsert"].as_array().unwrap().iter().enumerate() {
        for key in ["id", "fingerprint", "value", "x", "y", "width", "height"] {
            assert_eq!(mark[key], plain["upsert"][i][key]);
        }
    }
    let evidence = read(&render(&bytes(&job), Output::Evidence).unwrap());
    let svg = evidence["svg"].as_str().unwrap();
    assert!(
        svg.contains("X [1970-01-01, 1970-01-02), Y [EUR 0, EUR 1), Count 1, Sum of v USD 4.00")
    );
    let row = &evidence["semanticScene"]["table"]["rows"][0];
    assert_eq!(row["cells"][0], "[0, 86400000) · [0, 1)");
    assert_eq!(row["cells"][1].as_f64(), Some(4.));
    assert_eq!(
        row["details"]["bin"]["dimensions"][0]["label"],
        "[0, 86400000)"
    );
}

#[test]
fn an_automatic_histogram_keeps_its_keys_on_rebin_with_currency() {
    let job = |formatted: bool| {
        let mut view = json!({"chart":"histogram","x":{"bins":3}});
        if formatted {
            view["units"] = json!({"x":{"currency":"GBP"}});
        }
        let source =
            json!({"chart":"histogram","x":{"bins":3},"capacity":6,"data":[{"x":0},{"x":3}]});
        let mut owner = Owner::open(&source).unwrap();
        let mut host = open(&view, &owner.snapshot());
        let initial = read(&host.present());
        let receipt = owner.push(&json!([{"x":15}])).unwrap();
        host.apply(&bytes(&receipt)).unwrap();
        let next = read(&host.present());
        [initial, next]
    };
    for (plain, formatted) in job(false).into_iter().zip(job(true)) {
        assert_eq!(plain["order"], formatted["order"]);
        assert_eq!(plain["remove"], formatted["remove"]);
        assert!(formatted["chrome"].as_str().unwrap().contains("GBP "));
        for (i, mark) in formatted["upsert"].as_array().unwrap().iter().enumerate() {
            assert_eq!(mark["id"], plain["upsert"][i]["id"]);
            assert!(mark["cells"][0].as_str().unwrap().contains("GBP "));
        }
    }
}

#[test]
fn a_timed_waterfall_preserves_offsets_changes_and_the_opening_balance() {
    let (mut source, mut view) = changes();
    source["data"] = json!([{"id":"first","time":19800000,"value":0.125},{"id":"second","time":23400000,"value":-1.5}]);
    view["x"] = json!("time");
    view["units"] = json!({"x":{"time":"local","start":0,"end":30000000,"offsetMinutes":-240,"transitions":[[21600000,-300]]},"value":{"currency":"USD"}});
    let job = bytes(&json!({"source":source,"view":view}));
    let packet = read(&render(&job, Output::Scene).unwrap());
    assert_eq!(
        packet["upsert"][0]["cells"],
        json!([
            "1970-01-01T01:30-04:00",
            "USD 0.125",
            "USD 10.00",
            "USD 10.125"
        ])
    );
    assert_eq!(
        packet["upsert"][1]["cells"],
        json!([
            "1970-01-01T01:30-05:00",
            "USD -1.50",
            "USD 10.125",
            "USD 8.625"
        ])
    );
    assert!(packet["summary"]
        .as_str()
        .unwrap()
        .contains("Starting balance USD 10.00"));
    let evidence = read(&render(&job, Output::Evidence).unwrap());
    let row = &evidence["semanticScene"]["table"]["rows"][1];
    assert_eq!(row["cells"][0].as_f64(), Some(23400000.));
    assert_eq!(row["cells"][1].as_f64(), Some(-1.5));
    assert_eq!(row["details"]["change"]["before"], 10.125);
    assert!(packet["viewport"]["plot"]["x"].as_f64().unwrap() > 48.);
}

#[test]
fn units_cannot_relabel_frequencies_categories_or_steps() {
    let refuses = |(source, mut view): (Value, Value), units: Value| {
        view["units"] = units;
        let result = render(&bytes(&json!({"source":source,"view":view})), Output::Scene);
        assert_eq!(result.unwrap_err().error, "invalidUnits");
    };
    for unit in [
        json!(null),
        json!({}),
        json!({"x":null}),
        json!({"x":{"currency":"Usd"}}),
        json!({"x":{"currency":"JPY","minimumFractionDigits":7}}),
        json!({"x":{"time":"utc","currency":"GBP"}}),
        json!({"y":{"time":"utc"}}),
        json!({"value":{"currency":"USD"}}),
        json!({"x":["USD"]}),
    ] {
        refuses(histogram(), unit);
    }
    refuses(changes(), json!({"x":{"time":"utc"}}));
    let (mut source, mut view) = histogram();
    source["x"] = json!({"categories":["one","two"]});
    source["data"] = json!([{"x":"one"}]);
    view["x"] = source["x"].clone();
    refuses((source, view), json!({"x":{"currency":"USD"}}));
    let (source, mut view) = histogram();
    view["aggregation"] = json!("sum");
    refuses((source, view), json!({"value":{"currency":"USD"}}));
}
