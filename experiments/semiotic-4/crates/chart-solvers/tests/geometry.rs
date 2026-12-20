use semiotic4_chart_solvers::{solve, Refusal, MAX_INPUT_BYTES};
use serde_json::{json, Value};
fn request(chart: &str, data: Value) -> Vec<u8> {
    serde_json::to_vec(&json!({"chart":chart,"plot":{"width":240,"height":160},"data":data}))
        .unwrap()
}
fn scene(chart: &str, data: Value) -> Value {
    serde_json::to_value(solve(&request(chart, data)).unwrap()).unwrap()
}
#[test]
fn box_padding_moves_the_scale_and_marks_together() {
    let samples: Vec<_> = [-10, 0, 1, 2, 3, 4, 80]
        .into_iter()
        .map(|value| json!({"id":value.to_string(),"value":value}))
        .collect();
    let mut data = json!({"groups":[{"id":"A","samples":samples}]});
    let full = scene("box", data.clone());
    assert_eq!(full["scales"][0]["range"], json!([160., 0.]));
    data["inset"] = json!(8);
    let padded = scene("box", data.clone());
    assert_eq!(padded["scales"][0]["domain"], full["scales"][0]["domain"]);
    assert_eq!(padded["scales"][0]["range"], json!([152., 8.]));
    let marks = padded["marks"].as_array().unwrap();
    let outliers: Vec<_> = marks.iter().filter(|m| m["role"] == "outlier").collect();
    assert_eq!(outliers.len(), 2);
    assert_eq!(outliers[0]["y"], 152.);
    assert_eq!(outliers[1]["y"], 8.);
    let median = marks.iter().find(|m| m["role"] == "median").unwrap();
    assert_eq!(median["points"][0][1], 152. - 12. / 90. * 144.);
    assert!(solve(&request("swarm", data.clone())).is_err());
    for pad in [-1, 80, 100] {
        data["inset"] = json!(pad);
        assert!(solve(&request("box", data.clone())).is_err());
    }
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

#[test]
fn sign_crossings_restack_other_layers_and_split_the_crossing_band() {
    let data = json!({"series":["change","constant"],"rows":[
        {"id":"left","values":[10,5]},{"id":"right","values":[-10,5]}]});
    let stacked = scene("stacked-area", data.clone());
    let marks = stacked["marks"].as_array().unwrap();
    assert_eq!(marks.len(), 3);
    assert_ne!(marks[0]["key"], marks[1]["key"]);
    let constant = &marks
        .iter()
        .find(|m| m["key"] == json!(["constant"]))
        .unwrap()["points"];
    // Domain [-10,15]. At x=120 the constant layer occupies [0,5].
    let midpoint: Vec<_> = constant
        .as_array()
        .unwrap()
        .iter()
        .filter(|p| p[0] == 120.)
        .collect();
    assert_eq!(midpoint, vec![&json!([120., 64.]), &json!([120., 96.])]);
    let mut normalized = data;
    normalized["normalize"] = json!(true);
    let norm = scene("stacked-area", normalized);
    let top = norm["marks"]
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["key"] == json!(["constant"]))
        .unwrap();
    assert!(top["points"]
        .as_array()
        .unwrap()
        .contains(&json!([120., 0.])));
}

#[test]
fn a_zero_at_an_authored_row_uses_each_sides_baseline() {
    let data = json!({"series":["base","changes"],"rows":[
        {"id":"l","values":[3,2]},{"id":"zero","values":[3,0]},{"id":"r","values":[3,-2]}]});
    let s = scene("stacked-area", data.clone());
    let pieces: Vec<_> = s["marks"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|m| m["key"][0] == "changes")
        .collect();
    assert_eq!(pieces.len(), 2);
    let tip = |m: &Value| {
        m["points"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p[0] == 120.)
            .unwrap()[1]
            .as_f64()
            .unwrap()
    };
    assert!((tip(pieces[0]) - 160. * 2. / 7.).abs() < 1e-9);
    assert!((tip(pieces[1]) - 160. * 5. / 7.).abs() < 1e-9);
    let simple = scene("area", data);
    assert_eq!(simple["marks"].as_array().unwrap().len(), 2);
    assert_eq!(simple["marks"][1]["key"], json!(["changes"]));
}

#[test]
fn a_wide_exterior_retains_its_hole_for_either_starting_longitude() {
    let hole = json!([[150, -2], [150, 2], [160, 2], [160, -2], [150, -2]]);
    let exterior = [
        [-170, -10],
        [0, -10],
        [170, -10],
        [170, 10],
        [0, 10],
        [-170, 10],
    ];
    for offset in 0..exterior.len() {
        let ring: Vec<_> = exterior
            .iter()
            .cycle()
            .skip(offset)
            .take(exterior.len() + 1)
            .collect();
        let s = scene(
            "choropleth",
            json!([{"id":"wide","value":1,"rings":[ring,hole]}]),
        );
        let rings = s["marks"][0]["rings"].as_array().unwrap();
        assert_eq!(rings.len(), 2);
        assert!(rings[1]
            .as_array()
            .unwrap()
            .iter()
            .all(|p| (186.0..192.).contains(&p[0].as_f64().unwrap())));
    }
}

#[test]
fn a_date_line_hole_is_clipped_into_both_exterior_pieces() {
    let s = scene(
        "choropleth",
        json!([{"id":"seam","value":1,"rings":[
        [[170,-10],[-170,-10],[-170,10],[170,10],[170,-10]],
        [[-175,-3],[175,-3],[175,3],[-175,3],[-175,-3]]]}]),
    );
    let marks = s["marks"].as_array().unwrap();
    assert_eq!(marks.len(), 2);
    for m in marks {
        assert_eq!(m["rings"].as_array().unwrap().len(), 2);
    }
}

#[test]
fn typed_rows_preserve_escapes_and_ambiguous_input_is_refused() {
    // The data can precede the discriminator. A duplicate within a row must
    // reach its typed decoder instead of silently taking the last value.
    let input = r#"{"data":{"rows":[{"id":"S\u00fcd","values":[-2,3]}],"series":["a","b"],"orientation":"horizontal"},"chart":"stacked-bar","plot":{"width":240,"height":160}}"#;
    let good = serde_json::to_value(solve(input.as_bytes()).unwrap()).unwrap();
    assert_eq!(good["marks"][0]["key"], json!(["Süd", "a"]));
    for invalid in [
        input.replace(r#""values":"#, r#""values":[3,4],"values":"#),
        input.replace("[-2,3]", "[1,2] not-json"),
        input.replace(r#""horizontal""#, "null"),
    ] {
        assert!(solve(invalid.as_bytes()).is_err());
    }
    assert_eq!(
        serde_json::to_value(solve(input.as_bytes()).unwrap()).unwrap(),
        good
    );
}
#[test]
fn a_refusal_names_its_kind_and_keeps_its_sentence() {
    let crowd: Vec<_> = (0..4097)
        .map(|i| json!({"id":i.to_string(),"x":i,"y":i}))
        .collect();
    let packed: Vec<_> = (0..20)
        .map(|i| json!({"id":i.to_string(),"value":1}))
        .collect();
    for (bytes, kind, sentence) in [
        (
            vec![b' '; MAX_INPUT_BYTES + 1],
            Refusal::InputTooLarge,
            "request exceeds 2 MiB",
        ),
        (
            request("sparkle", json!([])),
            Refusal::UnknownChart,
            "unknown chart sparkle",
        ),
        (
            request("quadrant", json!({"rows":crowd})),
            Refusal::Limit,
            "too many points",
        ),
        (
            request("area", json!({"series":[],"rows":[]})),
            Refusal::Invalid,
            "expected at least one series",
        ),
        (
            request("grouped-bar", json!({"series":vec!["s";33],"rows":[]})),
            Refusal::Limit,
            "matrix dimensions exceed budget",
        ),
        (
            request(
                "resolution-atlas",
                json!({"nodes":[],"edges":[],"thresholds":[]}),
            ),
            Refusal::Invalid,
            "expected 1 to 32 thresholds",
        ),
        (
            request(
                "boundary-loom",
                json!({"nodes":[],"edges":[],"thresholds":vec![1;33]}),
            ),
            Refusal::Limit,
            "expected 1 to 32 thresholds",
        ),
        (
            request(
                "choropleth",
                json!([{"id":"a","value":1,"rings":[[[0,0],[1,0],[1,1],[0,1]]]}]),
            ),
            Refusal::Invalid,
            "expected closed polygon rings within vertex budget",
        ),
        (
            request(
                "choropleth",
                json!([{"id":"a","value":1,"rings":[vec![[0,0];65_537]]}]),
            ),
            Refusal::Limit,
            "polygon vertex budget exceeded",
        ),
        (
            request(
                "swarm",
                json!({"radius":20,"groups":[{"id":"a","samples":packed}]}),
            ),
            Refusal::DoesNotFit,
            "swarm does not fit in category band",
        ),
        (
            request(
                "word-cloud",
                json!([{"id":"a","text":"wide","fontSize":12,"width":250,"height":15,"weight":5}]),
            ),
            Refusal::DoesNotFit,
            "word a did not fit",
        ),
        (
            request(
                "difference",
                json!({"series":["a"],"rows":[{"id":"r","values":[1]}]}),
            ),
            Refusal::Invalid,
            "difference requires two series",
        ),
    ] {
        let refused = solve(&bytes).err().unwrap();
        assert_eq!(
            (refused.refusal(), refused.to_string().as_str()),
            (kind, sentence)
        );
    }
    // A parser's sentence is its own. Only the kind is fixed.
    for bytes in [
        b"{".to_vec(),
        request("quadrant", json!({"rows":[{"id":"a","x":"left","y":1}]})),
    ] {
        assert_eq!(solve(&bytes).err().unwrap().refusal(), Refusal::Malformed);
    }
}
