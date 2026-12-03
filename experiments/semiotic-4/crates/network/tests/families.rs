use semiotic4_network::families::{compare_supplied_json, family_json};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

fn solve(input: &Value) -> Value {
    family_json(&serde_json::to_vec(input).unwrap()).unwrap()
}
fn fixtures() -> Vec<Value> {
    serde_json::from_str(include_str!(
        "../../../fixtures/network-author/families.json"
    ))
    .unwrap()
}
fn number(v: &Value, k: &str) -> f64 {
    v[k].as_f64().unwrap()
}
fn names(nodes: &[Value]) -> BTreeSet<&str> {
    nodes.iter().map(|n| n["id"].as_str().unwrap()).collect()
}
fn distance(a: &Value, b: &Value) -> f64 {
    (number(a, "x") - number(b, "x")).hypot(number(a, "y") - number(b, "y"))
}

#[test]
fn frame_queries_describe_admitted_family_layers_without_layout_search() {
    use semiotic4_network::semantic_frames_json;
    for kind in [
        "tree",
        "cluster",
        "partition",
        "treemap",
        "circlepack",
        "orbit",
    ] {
        let input =
            json!({"kind":kind,"nodes":[{"id":"a"},{"id":"b","parent":"a","group":"dept"}]});
        let report = semantic_frames_json(&serde_json::to_vec(&input).unwrap()).unwrap();
        let layers = report.shared_layers(&["hierarchies"]).unwrap();
        match kind {
            "tree" | "cluster" => assert_eq!(
                report
                    .shared_layers(&["hierarchies", "connections"])
                    .unwrap(),
                ["branches"]
            ),
            "partition" | "treemap" => assert_eq!(
                report
                    .shared_layers(&["hierarchies", "parts", "groups"])
                    .unwrap(),
                ["rectangles"]
            ),
            "circlepack" => {
                assert_eq!(layers, ["disks"]);
                assert!(report.shared_layers(&["parts"]).unwrap().is_empty());
            }
            _ => assert_eq!(layers, ["orbits", "branches"]),
        }
        let single = json!({"kind":kind,"nodes":[{"id":"root"}]});
        let result = semantic_frames_json(&serde_json::to_vec(&single).unwrap()).unwrap();
        assert!(result.shared_layers(&["hierarchies"]).unwrap().is_empty());
        let mut invalid = input.clone();
        invalid["nodes"][1]["parent"] = json!("missing");
        let mut unsupported = input;
        unsupported["goals"] = json!({"shortenLinks":true,"balanceShapes":true});
        for q in [invalid, unsupported] {
            let bytes = serde_json::to_vec(&q).unwrap();
            assert_eq!(
                semantic_frames_json(&bytes).unwrap_err(),
                family_json(&bytes).unwrap_err()
            );
        }
    }
    for kind in ["chord", "matrix", "radial", "arc", "force"] {
        let q = json!({"kind":kind,"nodes":[{"id":"a"},{"id":"b"}],"edges":[{"id":"ab","source":"a","target":"b","value":3}]});
        let report = semantic_frames_json(&serde_json::to_vec(&q).unwrap()).unwrap();
        let expected = match kind {
            "matrix" => "cells",
            "chord" => "ribbons",
            _ => "links",
        };
        assert_eq!(report.shared_layers(&["connections"]).unwrap(), [expected]);
        assert_eq!(
            report.shared_layers(&["flows"]).unwrap().is_empty(),
            kind != "chord"
        );
        assert_eq!(
            report.shared_layers(&["dynamics"]).unwrap().is_empty(),
            kind != "force"
        );
    }
}

#[test]
fn centered_branch_policy_draws_its_reference_and_keeps_the_optimal_bound() {
    use semiotic4_network::semantic_frames_json;
    let fixture: Value = serde_json::from_slice(include_bytes!(
        "../../../fixtures/frames/branch-layouts.json"
    ))
    .unwrap();
    for kind in ["tree", "cluster"] {
        let mut input = json!({"kind":kind,"nodes":fixture["uneven"],"goals":{}});
        let frames = |input: &Value| {
            serde_json::to_value(semantic_frames_json(&serde_json::to_vec(input).unwrap()).unwrap())
                .unwrap()
        };
        let expected_frames = frames(&input);
        let default = solve(&input);
        input["branchPlacement"] = json!("shortest-horizontal");
        assert_eq!(solve(&input), default);
        input["branchPlacement"] = json!("centered");
        assert_eq!(frames(&input), expected_frames);
        let centered = solve(&input);
        for (c, d) in centered["candidates"]
            .as_array()
            .unwrap()
            .iter()
            .zip(default["candidates"].as_array().unwrap())
        {
            let scene = &c["scene"];
            let receipt = &scene["branchPlacement"];
            let other = &d["scene"]["branchPlacement"];
            assert_eq!(receipt["policy"], "centered");
            assert_eq!(other["policy"], "shortest-horizontal");
            assert_eq!(receipt["anchors"], other["anchors"]);
            assert_eq!(receipt["horizontalTravel"], receipt["midpointTravel"]);
            assert_eq!(receipt["lowerBound"], other["horizontalTravel"]);
            for (mark, old) in scene["nodes"]
                .as_array()
                .unwrap()
                .iter()
                .zip(receipt["anchors"].as_array().unwrap())
            {
                assert_eq!(mark["id"], old["id"]);
                assert_eq!(
                    (number(mark, "x") * 1000.).round() as u64,
                    old["midpointX"].as_u64().unwrap()
                );
            }
        }
        let input = json!({"kind":kind,"nodes":[{"id":"only"}]});
        let single = solve(&input);
        let evidence = &single["candidates"][0]["scene"]["branchPlacement"];
        assert_eq!(evidence["branchCount"], 0);
        assert_eq!(evidence["horizontalTravel"], 0);
        assert_eq!(evidence["lowerBound"], 0);
    }
    for (kind, policy) in [
        ("treemap", json!("centered")),
        ("arc", json!("shortest-horizontal")),
        ("cluster", Value::Null),
        ("tree", json!("invalid")),
    ] {
        let bytes = serde_json::to_vec(
            &json!({"kind":kind,"nodes":[{"id":"root"}],"branchPlacement":policy}),
        )
        .unwrap();
        assert!(family_json(&bytes).is_err());
        assert!(semantic_frames_json(&bytes).is_err());
    }
}
#[test]
fn all_families_score_real_scenes_and_keep_authored_order_when_disabled() {
    for f in fixtures() {
        let mut input = f["input"].clone();
        let report = solve(&input);
        let candidates = report["candidates"].as_array().unwrap();
        assert!(candidates.len() > 1);
        let src = input["nodes"].as_array().unwrap();
        let ids = names(src);
        let weights = report["ranking"]["weights"].as_object().unwrap();
        for scene in candidates {
            assert_eq!(
                scene["metrics"]
                    .as_object()
                    .unwrap()
                    .keys()
                    .collect::<Vec<_>>(),
                weights.keys().collect::<Vec<_>>()
            );
            let marks = scene["scene"]["nodes"].as_array().unwrap();
            assert_eq!(names(marks), ids);
            assert_eq!(marks.len(), src.len());
            let edges = scene["scene"]["edges"].as_array().unwrap();
            assert_eq!(names(edges).len(), edges.len());
            for m in marks {
                assert!((0.0..=600.).contains(&number(m, "x")));
                assert!((0.0..=400.).contains(&number(m, "y")));
            }
        }
        input["goals"] = json!({});
        let authored = solve(&input);
        assert_eq!(authored["ranking"]["selected"], 0);
        assert_eq!(authored["candidates"], report["candidates"]);
        input["goals"] = json!({"keepOrder":true});
        assert_eq!(solve(&input)["ranking"]["selected"], 0);
    }
}
#[test]
fn graphs_preserve_original_records_including_reciprocals_parallel_rows_and_self_loops() {
    let mut input = json!({"kind":"matrix","nodes":[{"id":"a"},{"id":"b"},{"id":"x"}],"edges":[
        {"id":"p","source":"a","target":"b","value":7},{"id":"q","source":"a","target":"b","value":2},
        {"id":"back","source":"b","target":"a","value":3},{"id":"loop","source":"a","target":"a","value":5}]});
    for kind in ["matrix", "chord", "arc", "radial", "force"] {
        input["kind"] = json!(kind);
        let r = solve(&input);
        for c in r["candidates"].as_array().unwrap() {
            let edges = c["scene"]["edges"].as_array().unwrap();
            let mut seen = BTreeMap::new();
            for e in edges {
                let records = e["records"].as_array().unwrap();
                assert_eq!(
                    e["value"].as_u64().unwrap(),
                    records
                        .iter()
                        .map(|x| x["value"].as_u64().unwrap())
                        .sum::<u64>()
                );
                for row in records {
                    seen.insert(row["id"].as_str().unwrap(), row);
                }
            }
            for original in input["edges"].as_array().unwrap() {
                assert_eq!(seen[original["id"].as_str().unwrap()], original);
            }
            if kind == "matrix" {
                assert_eq!(edges.len(), 3);
            }
            if kind == "chord" {
                assert_eq!(edges.len(), 2);
            }
        }
    }
}
#[test]
fn leaves_keep_global_measure_scale_and_ancestors_contain_their_children() {
    for f in fixtures().into_iter().filter(|e| {
        matches!(
            e["id"].as_str(),
            Some("treemap" | "circlepack" | "partition")
        )
    }) {
        let kind = f["id"].as_str().unwrap();
        let r = solve(&f["input"]);
        for c in r["candidates"].as_array().unwrap() {
            let marks = c["scene"]["nodes"].as_array().unwrap();
            let by_id = marks
                .iter()
                .map(|m| (m["id"].as_str().unwrap(), m))
                .collect::<BTreeMap<_, _>>();
            let mut factor = None;
            for m in marks {
                let Some(pid) = m["parent"].as_str() else {
                    continue;
                };
                let parent = by_id[pid];
                if kind == "circlepack" {
                    assert!(distance(m, parent) + number(m, "r") <= number(parent, "r") + 0.002);
                } else {
                    assert!(number(m, "left") >= number(parent, "left") - 0.002);
                    assert!(
                        number(m, "left") + number(m, "width")
                            <= number(parent, "left") + number(parent, "width") + 0.002
                    );
                    if kind == "treemap" {
                        assert!(number(m, "top") >= number(parent, "top") - 0.002);
                        assert!(
                            number(m, "top") + number(m, "height")
                                <= number(parent, "top") + number(parent, "height") + 0.002
                        );
                    } else {
                        assert!(
                            number(m, "top")
                                >= number(parent, "top") + number(parent, "height") - 0.002
                        );
                    }
                }
                if !marks.iter().any(|c| c["parent"] == m["id"]) {
                    let measured = match kind {
                        "treemap" => number(m, "width") * number(m, "height"),
                        "circlepack" => number(m, "r").powi(2),
                        _ => number(m, "width"),
                    };
                    let ratio = measured / number(m, "value");
                    let start = *factor.get_or_insert(ratio);
                    assert!((ratio / start - 1.).abs() < 0.001);
                }
            }
            if kind == "circlepack" {
                for (j, a) in marks.iter().enumerate() {
                    for b in &marks[j + 1..] {
                        if a["parent"] == b["parent"] {
                            assert!(distance(a, b) + 0.003 >= number(a, "r") + number(b, "r"));
                        }
                    }
                }
            }
        }
    }
}
#[test]
fn invalid_and_positional_inputs_fail_instead_of_silently_changing_evidence() {
    let bad = [
        json!({"kind":"chord","nodes":[{"id":"a"},{"id":"a"}]}),
        json!({"kind":"arc","nodes":[["x"]]}),
        json!({"kind":"force","nodes":[{"id":"x"}],"edges":[{"id":"broken","source":"x","target":"missing"}]}),
        json!({"kind":"tree","nodes":[{"id":"x"},{"id":"y","parent":"z"},{"id":"z","parent":"y"}]}),
        json!({"kind":"treemap","nodes":[{"id":"r","value":12},{"id":"c","parent":"r","value":3}]}),
        json!({"kind":"matrix","nodes":[{"id":"a"}],"goals":{"avoidCrossings":false}}),
        json!({"kind":"orbit","nodes":[{"id":"x"}],"goals":{"keepOrder":101}}),
    ];
    for input in bad {
        assert!(
            family_json(&serde_json::to_vec(&input).unwrap()).is_err(),
            "{input}"
        );
    }
}
#[test]
fn rank_binds_shared_identifiers_values_and_record_provenance() {
    let example: Value = serde_json::from_str(include_str!(
        "../../../fixtures/network-author/dependency-matrix.json"
    ))
    .unwrap();
    let mut input = example["input"].clone();
    let run = |v: &Value| compare_supplied_json(&serde_json::to_vec(v).unwrap());
    input["goals"] = json!({"shortenLinks":true});
    let report = run(&input).unwrap();
    assert_eq!(
        report["candidates"][report["ranking"]["selected"].as_u64().unwrap() as usize]["id"],
        "supply"
    );
    input["goals"] = json!({});
    assert_eq!(run(&input).unwrap()["ranking"]["selected"], 0);
    for ptr in [
        "/candidates/1/scene/edges/0/contributors/0",
        "/candidates/1/scene/nodes/0/label",
        "/candidates/1/scene/edges/0/value",
        "/candidates/1/order/0",
        "/authored",
        "/candidates/1/metrics/shortenLinks",
    ] {
        let mut broken = input.clone();
        *broken.pointer_mut(ptr).unwrap() = json!("changed");
        assert!(run(&broken).is_err(), "{ptr}");
    }
}

#[test]
fn chord_preserves_a_one_way_connection_to_an_incoming_only_node() {
    let mut input = json!({"kind":"chord","nodes":[{"id":"target"},{"id":"source","value":99},{"id":"isolated"}],
        "edges":[{"id":"raw","source":"source","target":"target","value":8}],"goals":{"keepGroupsTogether":100}});
    let out = solve(&input);
    assert_eq!(
        out["ranking"]["ranges"]["keepGroupsTogether"],
        json!([0, 0])
    );
    assert_eq!(out["ranking"]["selected"], 0);
    for c in out["candidates"].as_array().unwrap() {
        let marks = &c["scene"];
        let by_id = marks["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|m| (m["id"].as_str().unwrap(), m))
            .collect::<BTreeMap<_, _>>();
        assert_eq!(by_id["target"]["incoming"], 8);
        assert_eq!(by_id["target"]["outgoing"], 0);
        assert_eq!(by_id["target"]["shape"], "circle");
        assert_eq!(by_id["source"]["value"], 8);
        assert_eq!(by_id["source"]["nodeValue"], 99);
        assert_eq!(by_id["isolated"]["value"], 0);
        assert_eq!(marks["edges"][0]["source"], "source");
        assert_eq!(marks["edges"][0]["target"], "target");
        assert_eq!(marks["edges"][0]["direction"], "directed");
    }
    input["edges"] = json!([]);
    let empty = solve(&input);
    for n in empty["candidates"][0]["scene"]["nodes"].as_array().unwrap() {
        assert_eq!(n["value"], 0);
        assert_eq!(n["shape"], "circle");
    }
    assert!(empty["candidates"][0]["scene"]["edges"]
        .as_array()
        .unwrap()
        .is_empty());
}
#[test]
fn positive_extreme_leaf_and_ribbon_values_retain_visible_geometry() {
    let mut nodes = vec![json!({"id":"root"})];
    for i in 0..63 {
        nodes.push(json!({"id":i.to_string(),"parent":"root","value":if i==0{1}else{1_000_000}}));
    }
    for k in ["partition", "treemap", "circlepack"] {
        let r = solve(&json!({"kind":k,"nodes":nodes}));
        let all = r["candidates"][0]["scene"]["nodes"].as_array().unwrap();
        let tiny = all.iter().find(|n| n["id"] == "0").unwrap();
        let large = all.iter().find(|n| n["id"] == "1").unwrap();
        let size = |m: &Value| match k {
            "partition" => number(m, "width"),
            "treemap" => number(m, "width") * number(m, "height"),
            _ => number(m, "r").powi(2),
        };
        assert!((size(tiny) / size(large) * 1_000_000. - 1.).abs() < 0.001);
    }
    let mut links = vec![json!({"id":"tiny","source":"a","target":"b","value":1})];
    links.extend(
        (1..256).map(|j| json!({"id":j.to_string(),"source":"b","target":"a","value":1_000_000})),
    );
    let r = solve(&json!({"kind":"chord","nodes":[{"id":"a"},{"id":"b"}],"edges":links}));
    let scene = &r["candidates"][0]["scene"];
    assert_eq!(scene["edges"][0]["direction"], "both");
    let path = scene["nodes"][0]["path"].as_str().unwrap();
    let coords = path.split_whitespace().collect::<Vec<_>>();
    // Test the literal SVG arc endpoints for the tiny segment. Rounded-together
    // points would turn its entire arc into an empty subpath.
    assert_ne!(&coords[0][1..], coords[5]);
}
