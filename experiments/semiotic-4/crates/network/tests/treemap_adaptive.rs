use semiotic4_network::{
    author::author_json,
    delivery::{render, Output},
};
use serde_json::{json, Value};

fn fixture() -> Value {
    serde_json::from_str(include_str!(
        "../../../fixtures/network/treemap-adaptive.json"
    ))
    .unwrap()
}
fn solve(q: &Value) -> Value {
    author_json(q.to_string().as_bytes()).unwrap()
}

#[test]
fn same_eight_drawings_different_readings() {
    let mut q = fixture();
    let room = solve(&q);
    q["intent"]["priorities"] = json!(["parts", "separation"]);
    let parts = solve(&q);
    assert_eq!(room["candidates"], parts["candidates"]);
    let expected = [
        (13, 0, 3009),
        (13, 10, 3009),
        (5, 0, 1514),
        (9, 0, 1351),
        (12, 0, 1979),
        (9, 3, 930),
        (12, 4, 1979),
        (9, 3, 930),
    ];
    assert_eq!(
        parts["candidates"].as_array().unwrap().len(),
        expected.len()
    );
    for (row, (room, order, shape)) in parts["candidates"].as_array().unwrap().iter().zip(expected)
    {
        assert_eq!(
            row["metrics"],
            json!({"keepGroupsTogether":0,"leaveRoom":room,"keepOrder":order,"balanceShapes":shape})
        );
    }
    for (report, winner, cost) in [(&room, 2, 140450), (&parts, 5, 259000)] {
        assert_eq!(report["ranking"]["selected"], winner);
        assert_eq!(report["ranking"]["scores"][winner], cost);
        assert_eq!(
            report["tilingReport"]["selectedPlan"],
            report["candidates"][winner]["name"]
        );
        assert_eq!(report["tilingReport"]["claim"], "best-compared");
        assert_eq!(report["intent"]["aims"][0]["outcome"], "best");
    }
    assert_eq!(parts["ranking"]["scores"][7], 259000);
    q["goals"] = json!({});
    let zero = solve(&q);
    assert_eq!(zero["ranking"]["selected"], 0);
    assert_eq!(zero["intent"]["aims"][0]["status"], "overridden");
    assert_eq!(zero["candidates"], parts["candidates"]);
    q.as_object_mut().unwrap().remove("intent");
    q.as_object_mut().unwrap().remove("goals");
    let defaults = solve(&q);
    assert!(defaults.get("intent").is_none());
    assert_eq!(
        defaults["ranking"]["weights"],
        json!({"balanceShapes":65,"leaveRoom":50,"keepOrder":10,"keepGroupsTogether":25})
    );
    q.as_object_mut().unwrap().remove("tiling");
    assert!(solve(&q).get("tilingReport").is_none());
}

#[test]
fn square_windmill_and_strict_order() {
    let mut q = fixture();
    for i in 1..5 {
        q["nodes"][i]["value"] = json!(56);
    }
    // 94 × 455 = 91 × 470. Rescale the common inner side to 450.
    q["tiling"]["viewport"] = json!({"width":455,"height":470});
    let r = solve(&q);
    let scene = &r["candidates"][r["ranking"]["selected"].as_u64().unwrap() as usize]["scene"];
    assert_eq!(r["tilingReport"]["planType"], "windmill");
    for (i, (x, y, w, h)) in [
        (0., 0., 240., 210.),
        (240., 0., 210., 240.),
        (210., 240., 240., 210.),
        (0., 210., 210., 240.),
        (210., 210., 30., 30.),
    ]
    .into_iter()
    .enumerate()
    {
        let node = &scene["nodes"][i + 1];
        for (key, desired, span, offset) in [
            ("left", x, 564., 18.),
            ("top", y, 364., 18.),
            ("width", w, 564., 0.),
            ("height", h, 364., 0.),
        ] {
            assert!(((node[key].as_f64().unwrap() - offset) * 450. / span - desired).abs() < 1e-6);
        }
    }
    q["tiling"]["order"] = json!("strips");
    let strict = solve(&q);
    assert_eq!(strict["tilingReport"]["budgetUsed"], 0);
    assert_eq!(strict["tilingReport"]["attempted"], 2);
    for row in strict["candidates"].as_array().unwrap() {
        assert_eq!(row["metrics"]["keepOrder"], 0);
        assert_eq!(row["order"], strict["tilingReport"]["sourceOrder"]);
    }
}

#[test]
fn nested_centers_and_budget_are_global() {
    let mut nodes = vec![
        json!({"id":"r"}),
        json!({"id":"a","parent":"r","group":"named"}),
        json!({"id":"b","parent":"r"}),
    ];
    for parent in ["b", "a"] {
        for i in 0..6 {
            nodes.push(
                json!({"id":format!("{parent}{i}"),"parent":parent,"value":i+1,"group":"named"}),
            );
        }
    }
    let mut q =
        json!({"kind":"treemap","nodes":nodes,"tiling":{"mode":"adaptive","searchBudget":9}});
    let r = solve(&q);
    let names = r["candidates"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|row| row["name"].as_str())
        .filter(|n| n.starts_with("Windmill"))
        .collect::<Vec<_>>();
    assert_eq!(names.len(), 9);
    assert_eq!(
        [names[0], names[4], names[8]],
        ["Windmill 1/9/0", "Windmill 2/3/0", "Windmill 1/10/0"]
    );
    assert!(
        r["candidates"][0]["metrics"]["keepGroupsTogether"]
            .as_u64()
            .unwrap()
            > 0
    );
    q["tiling"]["searchBudget"] = json!(0);
    assert_eq!(solve(&q)["tilingReport"]["budgetUsed"], 0);
    q["nodes"] = json!([{"id":"one"}]);
    let singleton = solve(&q);
    assert_eq!(singleton["tilingReport"]["accepted"], 1);
    assert_eq!(singleton["candidates"][0]["scene"]["nodes"][0]["value"], 1);
}

#[test]
fn invalid_policies_and_malformed_trees_are_refused() {
    let mut q = fixture();
    for bad in [
        json!({}),
        json!(null),
        json!(["adaptive"]),
        json!({"mode":{"adaptive":null}}),
        json!({"mode":"adaptive","order":{"free":null}}),
        json!({"mode":"adaptive","continuity":{"off":null}}),
        json!({"mode":"adaptive","searchBudget":33}),
        json!({"mode":"adaptive","continuity":"prefer"}),
        json!({"mode":"adaptive","viewport":[1,1]}),
        json!({"mode":"adaptive","viewport":{"width":0,"height":1}}),
        json!({"mode":"adaptive","viewport":{"width":4097,"height":1}}),
        json!({"mode":"adaptive","unrecognized":false}),
    ] {
        q["tiling"] = bad;
        assert!(author_json(q.to_string().as_bytes()).is_err());
    }
    q = fixture();
    q["kind"] = json!("tree");
    assert!(author_json(q.to_string().as_bytes()).is_err());
    q["kind"] = json!("treemap");
    q["nodes"][0]["value"] = json!(3);
    assert!(author_json(q.to_string().as_bytes()).is_err());
    assert!(author_json(br#"{"kind":"treemap","nodes":[{"id":"a"}],"tiling":{"mode":"adaptive","mode":"adaptive"}}"#).is_err());
}

#[test]
fn native_snapshot_projects_selected_leaves_in_source_table_order() {
    let mut q = fixture();
    q["intent"]["priorities"] = json!(["parts", "separation"]);
    let bytes = render(q.to_string().as_bytes(), Output::Evidence).unwrap();
    let frame: Value = serde_json::from_slice(&bytes).unwrap();
    let svg = frame["svg"].as_str().unwrap();
    assert!(
        svg.find("data-source-id=\"transit\"").unwrap()
            < svg.find("data-source-id=\"housing\"").unwrap()
    );
    let rows = &frame["semanticScene"]["table"]["rows"];
    assert_eq!(rows[0]["id"], "housing");
    assert_eq!(rows[4]["id"], "arts");
    assert!((rows[4]["shape"]["width"].as_f64().unwrap() - 9.34).abs() < 0.01);
    assert_eq!(frame["tilingReport"]["selectedPlan"], "Windmill 0/5/1");
    q["tiling"]["viewport"] = json!({"width":1,"height":1});
    assert!(render(q.to_string().as_bytes(), Output::Svg).is_err());
}

#[cfg(not(target_arch = "wasm32"))]
use proptest::prelude::*;

#[cfg(not(target_arch = "wasm32"))]
proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn adaptive_preserves_every_leaf_and_the_selected_minimum(
        values in prop::collection::vec(1u64..=1_000_000,1..=8),
        width in 1..=4096u32, height in 1..=4096u32, strips in any::<bool>(),
        nested in any::<bool>(), tiny in any::<bool>(),
    ) {
        let mut values = values;
        if tiny { values[0] = 1; }
        let total = values.iter().sum::<u64>() as f64;
        let mut nodes = vec![json!({"id":"root"})];
        if nested { nodes.push(json!({"id":"branch","parent":"root"})); }
        for (i,value) in values.iter().enumerate() {
            let parent = if nested && i < 2 { "branch" } else { "root" };
            nodes.push(json!({"id":i.to_string(),"parent":parent,"value":value}));
        }
        let order = if strips { "strips" } else { "free" };
        let report = solve(&json!({"kind":"treemap","nodes":nodes,"tiling":{"mode":"adaptive",
            "order":order,"searchBudget":4,"viewport":{"width":width,"height":height}}}));
        let ranking = &report["ranking"];
        let scores = ranking["scores"].as_array().unwrap();
        let chosen = ranking["selected"].as_u64().unwrap() as usize;
        prop_assert_eq!(scores[chosen].as_u64(),scores.iter().filter_map(Value::as_u64).min());
        for row in report["candidates"].as_array().unwrap() {
            if strips { prop_assert_eq!(&row["metrics"]["keepOrder"],0); }
            let mut seen = vec![false;values.len()];
            let mut rectangles = vec![];
            for n in row["scene"]["nodes"].as_array().unwrap() {
                let Ok(i) = n["id"].as_str().unwrap().parse::<usize>() else { continue };
                prop_assert!(!seen[i]);
                seen[i] = true;
                let [x,y,w,h] = ["left","top","width","height"].map(|k|n[k].as_f64().unwrap());
                let share = values[i] as f64 / total;
                // Allow for 1e-9 logical units of serialization error per side.
                prop_assert!((w*h/(564.*364.)-share).abs() <= 1e-9f64.min(share*1e-5)+5e-12);
                prop_assert!(w>0. && h>0. && x>=18. && y>=18. && x+w<=582.+1e-8 && y+h<=382.+1e-8);
                for &(l,t,r,b) in &rectangles {
                    prop_assert!(x+w<=l+1e-8 || r<=x+1e-8 || y+h<=t+1e-8 || b<=y+1e-8);
                }
                rectangles.push((x,y,x+w,y+h));
            }
            prop_assert!(seen.into_iter().all(|s|s));
        }
    }
}
