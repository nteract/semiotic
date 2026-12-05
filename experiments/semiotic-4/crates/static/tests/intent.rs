//! Reader intent on the rect presentation: a histogram with categories takes
//! its layout from the stated priorities when the request sets none, and
//! every view reports what it did with each aim.
use semiotic4_static::semantic::rect::{render, Output};
use serde_json::{json, Value};

fn scene(source: &Value, view: &Value) -> Result<Value, Value> {
    let job = serde_json::to_vec(&json!({ "source": source, "view": view })).unwrap();
    let read = |bytes: &[u8]| serde_json::from_slice::<Value>(bytes).unwrap();
    match render(&job, Output::Scene) {
        Ok(packet) => Ok(read(&packet)),
        Err(refusal) => Err(read(&refusal.to_json())),
    }
}

fn svg(source: &Value, view: &Value) -> String {
    let job = serde_json::to_vec(&json!({ "source": source, "view": view })).unwrap();
    String::from_utf8(render(&job, Output::Svg).unwrap()).unwrap()
}

fn teams() -> (Value, Value) {
    let rows = json!([
        { "x": 1, "team": "A" }, { "x": 1, "team": "B" }, { "x": 2, "team": "A" },
        { "x": 2, "team": "B" }, { "x": 2, "team": "B" }, { "x": 3, "team": "A" }
    ]);
    (
        json!({ "chart": "histogram", "x": { "bins": 3 }, "categoryField": "team", "data": rows }),
        json!({ "chart": "histogram", "x": { "bins": 3 }, "categoryField": "team" }),
    )
}

fn with(view: &Value, member: &str, value: Value) -> Value {
    let mut view = view.clone();
    view[member] = value;
    view
}

fn aims(packet: &Value) -> Vec<(String, String)> {
    let aims = packet["intent"]["aims"].as_array().unwrap().iter();
    aims.map(|aim| {
        let text = |key: &str| aim[key].as_str().unwrap().to_owned();
        (text("aim"), text("status"))
    })
    .collect()
}

fn pair(aim: &str, status: &str) -> (String, String) {
    (aim.into(), status.into())
}

#[test]
fn groups_first_draws_categories_side_by_side_and_parts_first_stacks_them() {
    let (source, view) = teams();
    let stacked = svg(&source, &with(&view, "categoryLayout", json!("stacked")));
    let grouped = svg(&source, &with(&view, "categoryLayout", json!("grouped")));
    assert_ne!(stacked, grouped);

    let groups = with(
        &view,
        "intent",
        json!({ "priorities": ["groups", "parts"] }),
    );
    assert_eq!(svg(&source, &groups), grouped);
    let packet = scene(&source, &groups).unwrap();
    assert_eq!(
        aims(&packet),
        [pair("groups", "set"), pair("parts", "yielded")]
    );
    let entry = &packet["intent"]["aims"][0];
    assert_eq!(
        entry["levers"],
        json!([{ "setting": "categoryLayout", "value": "grouped" }])
    );
    assert_eq!(
        packet["intent"]["aims"][1]["reason"],
        "The layout follows groups, which comes first."
    );

    let parts = with(
        &view,
        "intent",
        json!({ "priorities": ["distributions", "parts", "groups"] }),
    );
    assert_eq!(svg(&source, &parts), stacked);
    let packet = scene(&source, &parts).unwrap();
    assert_eq!(
        aims(&packet),
        [
            pair("distributions", "fixed"),
            pair("parts", "set"),
            pair("groups", "yielded")
        ]
    );
}

#[test]
fn a_layout_in_the_request_stands() {
    let (source, view) = teams();
    let authored = with(&view, "categoryLayout", json!("stacked"));
    let both = with(&authored, "intent", json!({ "priorities": ["groups"] }));
    assert_eq!(svg(&source, &both), svg(&source, &authored));
    let packet = scene(&source, &both).unwrap();
    assert_eq!(aims(&packet), [pair("groups", "overridden")]);
    assert_eq!(
        packet["intent"]["aims"][0]["levers"],
        json!([{ "setting": "categoryLayout", "value": "stacked" }])
    );
}

#[test]
fn a_view_without_an_intent_is_what_it_was() {
    let (source, view) = teams();
    let plain = scene(&source, &view).unwrap();
    assert!(plain.get("intent").is_none());
    // An intent that names nothing this view can trade changes no mark.
    for intent in [json!({}), json!({ "priorities": ["places", "separation"] })] {
        let stated = with(&view, "intent", intent);
        assert_eq!(svg(&source, &stated), svg(&source, &view));
        let mut packet = scene(&source, &stated).unwrap();
        assert_eq!(packet["intent"]["version"], 1);
        packet.as_object_mut().unwrap().remove("intent");
        assert_eq!(packet, plain);
    }
}

#[test]
fn a_reading_a_view_cannot_show_is_absent_with_the_reason() {
    let rows = json!([{ "x": 1 }, { "x": 2 }, { "x": 2 }]);
    let source = json!({ "chart": "histogram", "x": { "bins": 2 }, "data": rows });
    let view = json!({ "chart": "histogram", "x": { "bins": 2 },
        "intent": { "priorities": ["groups", "distributions", "flows", "separation"] } });
    let packet = scene(&source, &view).unwrap();
    assert_eq!(
        aims(&packet),
        [
            pair("groups", "absent"),
            pair("distributions", "fixed"),
            pair("flows", "absent"),
            pair("separation", "fixed")
        ]
    );
    let reasons: Vec<_> = packet["intent"]["aims"]
        .as_array()
        .unwrap()
        .iter()
        .map(|aim| aim["reason"].clone())
        .collect();
    assert_eq!(reasons[0], "The chart has no category field.");
    assert_eq!(reasons[2], "No layer of this chart carries this reading.");
    assert_eq!(reasons[3], "The chart has no setting for this condition.");

    // A waterfall shows an order of steps and has no layout to choose.
    let plot = json!({ "width": 300, "height": 120 });
    let source = json!({ "chart": "waterfall", "plot": plot, "capacity": 8, "data": [
        { "id": "a", "time": 0, "value": 4 }, { "id": "b", "time": 1, "value": -1 }] });
    let view = json!({ "chart": "waterfall", "plot": plot, "x": "step",
        "intent": { "purpose": { "intents": [{ "id": "trend" }] } } });
    let packet = scene(&source, &view).unwrap();
    assert_eq!(
        aims(&packet),
        [pair("sequences", "fixed"), pair("measurements", "fixed")]
    );
    assert_eq!(
        packet["intent"]["act"],
        json!({ "value": "tracking", "source": "derived" })
    );
}

#[test]
fn a_malformed_intent_is_refused_at_its_member() {
    let (source, view) = teams();
    for (intent, code, path) in [
        (
            json!({ "priorities": ["bars"] }),
            "unknownAim",
            "intent.priorities[0]",
        ),
        (json!(null), "invalidField", "intent"),
        (
            json!({ "categoryLayout": "grouped" }),
            "unknownField",
            "intent.categoryLayout",
        ),
    ] {
        let refusal = scene(&source, &with(&view, "intent", intent)).unwrap_err();
        assert_eq!(refusal["error"], "invalidIntent");
        assert_eq!(
            (refusal["code"].as_str(), refusal["path"].as_str()),
            (Some(code), Some(path))
        );
    }
}

// A line and a bar chart have no setting an aim chooses. They read the intent,
// refuse a malformed one, and report how each aim stands.
fn chart(name: &str) -> Value {
    let path = format!("{}/../../examples/{name}.json", env!("CARGO_MANIFEST_DIR"));
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn draw(request: &Value, mode: semiotic4_static::Mode) -> Result<Vec<u8>, &'static str> {
    semiotic4_static::render(&serde_json::to_vec(request).unwrap(), mode)
}

#[test]
fn a_line_and_a_bar_chart_report_each_aim_and_draw_what_they_drew() {
    use semiotic4_static::Mode;
    for (name, expected) in [
        (
            "line",
            [
                pair("sequences", "fixed"),
                pair("measurements", "fixed"),
                pair("flows", "absent"),
            ],
        ),
        (
            "bar",
            [
                pair("sequences", "absent"),
                pair("measurements", "fixed"),
                pair("flows", "absent"),
            ],
        ),
    ] {
        let plain = chart(name);
        let stated = with(
            &plain,
            "intent",
            json!({
                "purpose": { "intents": [{ "id": "trend", "source": "author" }] },
                "priorities": ["sequences", "measurements", "flows"]
            }),
        );
        assert_eq!(draw(&stated, Mode::Svg), draw(&plain, Mode::Svg), "{name}");
        let read = |request: &Value| -> Value {
            serde_json::from_slice(&draw(request, Mode::Scene).unwrap()).unwrap()
        };
        let mut scene = read(&stated);
        assert_eq!(aims(&scene), expected, "{name}");
        assert_eq!(
            scene["intent"]["act"],
            json!({ "value": "tracking", "source": "derived" })
        );
        scene.as_object_mut().unwrap().remove("intent");
        let without = read(&plain);
        assert!(without.get("intent").is_none());
        assert_eq!(scene, without, "{name}");
    }
}

#[test]
fn a_malformed_intent_on_a_static_chart_is_refused_and_explained() {
    use semiotic4_static::Mode;
    let request = with(&chart("bar"), "intent", json!({ "priorities": ["bars"] }));
    assert_eq!(draw(&request, Mode::Svg), Err("invalidIntent"));
    let explained = semiotic4_static::appearance_refusal(&serde_json::to_vec(&request).unwrap());
    let explained: Value = serde_json::from_slice(&explained.unwrap()).unwrap();
    assert_eq!(explained["error"], "invalidIntent");
    assert_eq!(explained["code"], "unknownAim");
    assert_eq!(explained["path"], "intent.priorities[0]");
    let null = with(&chart("line"), "intent", json!(null));
    assert_eq!(draw(&null, Mode::Scene), Err("invalidIntent"));
    let fine = with(&chart("line"), "intent", json!({}));
    assert!(semiotic4_static::appearance_refusal(&serde_json::to_vec(&fine).unwrap()).is_none());
}
