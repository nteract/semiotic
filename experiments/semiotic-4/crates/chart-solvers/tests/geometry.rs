use semiotic4_chart_solvers::solve;
use serde_json::{json, Value};
fn request(chart: &str, data: Value) -> Vec<u8> {
    serde_json::to_vec(&json!({"chart":chart,"plot":{"width":240,"height":160},"data":data}))
        .unwrap()
}
fn scene(chart: &str, data: Value) -> Value {
    serde_json::to_value(solve(&request(chart, data)).unwrap()).unwrap()
}
#[test]
fn crossing_clips_both_areas_even_at_small_scales() {
    for scale in [1., 1e-180] {
        let s = scene(
            "difference",
            json!({"series":["a","b"],"rows":[{"id":"a","values":[0.,scale]},{"id":"b","values":[scale,0.]}]}),
        );
        let paths = s["marks"].as_array().unwrap();
        assert_eq!(paths.len(), 2);
        for mark in paths {
            assert!(mark["points"]
                .as_array()
                .unwrap()
                .contains(&json!([120., 80.])));
        }
    }
}
#[test]
fn rejects_bad_batches_without_poisoning_the_next_solve() {
    for (kind, data) in [
        ("bubble", json!({"rows":[{"id":"x","x":0,"y":1,"size":-1}]})),
        (
            "candlestick",
            json!([{"id":"x","x":1,"open":1,"close":2,"low":3,"high":4}]),
        ),
        (
            "area",
            json!({"series":["a"],"rows":[{"id":"a","x":3,"values":[0]},{"id":"b","x":2,"values":[0]}]}),
        ),
        (
            "dot",
            json!({"groups":[{"id":"g","samples":[{"id":"dup","value":1},{"id":"dup","value":2}]}]}),
        ),
        (
            "dependency-forest",
            json!({"nodes":["a"],"edges":[{"id":"ab","source":"a","target":"b"}]}),
        ),
        (
            "flow-map",
            json!([{"id":"antipodes","from":[0,0],"to":[180,0]}]),
        ),
        ("gauge", json!({"rows":[{"id":"a","value":101}]})),
        (
            "swarm",
            json!({"radius":20,"groups":[{"id":"a","samples":(0..20).map(|i|json!({"id":i.to_string(),"value":1})).collect::<Vec<_>>() }]}),
        ),
        (
            "word-cloud",
            json!([{"id":"a","text":"wide","fontSize":12,"width":250,"height":15,"weight":5}]),
        ),
    ] {
        assert!(solve(&request(kind, data)).is_err(), "{kind}");
    }
    assert_eq!(scene("bubble", json!({"rows":[]}))["marks"], json!([]));
}
#[test]
fn signed_stacks_and_likert_neutral_split() {
    let s = scene(
        "stacked-bar",
        json!({"series":["loss","revenue","cost"],"rows":[{"id":"a","values":[-2,4,-2]}]}),
    );
    assert_eq!(s["scales"][0]["domain"], json!([-4., 4.]));
    assert_eq!(s["marks"][0]["y"], json!(80.));
    assert_eq!(s["marks"][2]["y"], json!(120.));
    let s = scene(
        "likert",
        json!({"series":["no","neutral","yes"],"rows":[{"id":"q","values":[2,4,6]}]}),
    );
    assert_eq!(s["scales"][0]["domain"], json!([-4., 8.]));
    assert_eq!(s["marks"][1]["x"], json!(40.));
    assert_eq!(s["marks"][1]["width"], json!(80.));
}
#[test]
fn stable_keys_and_zero_weight_parts() {
    let data = json!({"rows":[{"id":"a/b","value":0},{"id":"a","value":0}]});
    let s = scene("donut", data.clone());
    assert_eq!(s, scene("donut", data));
    for m in s["marks"].as_array().unwrap() {
        assert_eq!(m["start"], m["end"]);
    }
}
#[test]
fn supports_polygon_holes_and_degenerate_distributions() {
    let s = scene(
        "choropleth",
        json!([{"id":"isle","value":3,"rings":[[[0,0],[8,0],[8,8],[0,8],[0,0]],[[2,2],[2,6],[6,6],[6,2],[2,2]]]}]),
    );
    assert_eq!(s["marks"][0]["rings"].as_array().unwrap().len(), 2);
    for v in [0., 1e-308] {
        let s = scene(
            "violin",
            json!({"groups":[{"id":"g","samples":[{"id":"a","value":0},{"id":"b","value":v}]}]}),
        );
        assert!(!serde_json::to_string(&s).unwrap().contains("null"));
    }
}
#[test]
fn dense_matrix_fails_before_emitting_partial_geometry() {
    let series: Vec<_> = (0..24).map(|n| n.to_string()).collect();
    let rows: Vec<_> = (0..200)
        .map(|n| json!({"id":n.to_string(),"values":vec![2;24]}))
        .collect();
    assert!(solve(&request(
        "scatterplot-matrix",
        json!({"rows":rows,"series":series})
    ))
    .is_err());
}
