use semiotic4_network::{layout_json, semantic_frames_json, Layout, Score, Side, MAX_INPUT_BYTES};
use serde_json::{json, Value};

fn solve(request: &Value) -> Layout {
    layout_json(&serde_json::to_vec(request).unwrap()).unwrap()
}

fn rejects(request: &Value, fragment: &str) {
    let error = layout_json(&serde_json::to_vec(request).unwrap()).unwrap_err();
    assert!(
        error.contains(fragment),
        "expected {fragment:?} in {error:?}"
    );
}

fn process() -> Value {
    json!({
        "version":1, "kind":"process",
        "nodes":[{"id":"A","label":"Alpha","group":"x"},{"id":"B"},{"id":"C","group":"x"},{"id":"D"}],
        "edges":[
            {"id":"ad","source":"A","target":"D","value":3,"startTime":0,"endTime":5},
            {"id":"bc","source":"B","target":"C","value":2,"startTime":4,"endTime":8}
        ]
    })
}

#[test]
fn semantic_frames_distinguish_transfer_edges_and_categorical_nodes() {
    let report = solve(&process()).semantic_frames().unwrap();
    assert_eq!(
        report
            .shared_layers(&["measurements", "connections", "flows"])
            .unwrap(),
        ["edges"]
    );
    assert_eq!(report.shared_layers(&["groups"]).unwrap(), ["nodes"]);
    assert_eq!(
        report.shared_layers(&["sequences", "flows"]).unwrap(),
        ["edges"]
    );
    assert!(report
        .shared_layers(&["groups", "flows"])
        .unwrap()
        .is_empty());
    let dag = json!({"version":1,"kind":"dag","nodes":[{"id":"a"},{"id":"b"}],
        "edges":[{"id":"ab","source":"a","target":"b","value":7}]});
    let directed = solve(&dag).semantic_frames().unwrap();
    assert_eq!(directed.shared_layers(&["connections"]).unwrap(), ["edges"]);
    assert!(directed.shared_layers(&["flows"]).unwrap().is_empty());
    let empty = json!({"version":1,"kind":"process","nodes":[{"id":"a"}],"edges":[]});
    assert!(solve(&empty).semantic_frames().unwrap().matches.is_empty());
}

#[test]
fn direct_frame_inspection_shares_layout_admission_and_witnesses() {
    for input in [
        include_bytes!("../../../fixtures/network/process.json").as_slice(),
        include_bytes!("../../../fixtures/network/circular.json").as_slice(),
        include_bytes!("../../../fixtures/network/dag.json").as_slice(),
    ] {
        let from_layout = layout_json(input).unwrap().semantic_frames().unwrap();
        assert_eq!(
            serde_json::to_value(semantic_frames_json(input).unwrap()).unwrap(),
            serde_json::to_value(from_layout).unwrap()
        );
    }
    let invalid = json!({"version":1,"kind":"circular",
        "nodes":[{"id":"a","layer":0},{"id":"b","layer":1},{"id":"c","layer":2}],
        "edges":[{"id":"ac","source":"a","target":"c","value":1}]});
    let bytes = serde_json::to_vec(&invalid).unwrap();
    assert_eq!(
        semantic_frames_json(&bytes).unwrap_err(),
        layout_json(&bytes).unwrap_err()
    );
}

#[test]
fn author_flow_frames_follow_the_drawn_profile_and_original_validation() {
    use semiotic4_network::author::author_json;
    let fixtures: Vec<Value> = serde_json::from_slice(include_bytes!(
        "../../../fixtures/network-author/flows.json"
    ))
    .unwrap();
    for fixture in fixtures {
        let input = fixture["input"].clone();
        let kind = input["kind"].as_str().unwrap();
        let data = serde_json::to_vec(&input).unwrap();
        let report = semantic_frames_json(&data).unwrap();
        assert_eq!(report.shared_layers(&["connections"]).unwrap(), ["edges"]);
        assert_eq!(
            report.shared_layers(&["flows"]).unwrap().is_empty(),
            kind == "dag"
        );
        assert_eq!(
            report.shared_layers(&["sequences"]).unwrap().is_empty(),
            kind != "process"
        );
        let mut bad = input;
        bad["routing"] = json!({"sides":{"nonexistent":"top"}});
        let data = serde_json::to_vec(&bad).unwrap();
        assert_eq!(
            semantic_frames_json(&data).unwrap_err(),
            author_json(&data).unwrap_err()
        );
    }
    let invalid = json!({"version":null, "kind":"sankey","nodes":[{"id":"a"}], "edges":[]});
    assert!(semantic_frames_json(&serde_json::to_vec(&invalid).unwrap()).is_err());
    let versioned = json!({"version":1,"kind":"dag","goals":{},"nodes":[{"id":"a"}],"edges":[]});
    let data = serde_json::to_vec(&versioned).unwrap();
    assert_eq!(
        semantic_frames_json(&data).unwrap_err(),
        layout_json(&data).unwrap_err()
    );
}

#[test]
fn process_matches_temporal_inversions_and_flow_weighted_span() {
    let mut r = process();
    let result = solve(&r);
    assert_eq!(
        result.authored.score,
        Score {
            crossings: 1,
            grouping: 1,
            obstructions: 0,
            span: 11
        }
    );
    assert_eq!(
        result.optimized.score,
        Score {
            crossings: 0,
            grouping: 0,
            obstructions: 0,
            span: 5
        }
    );
    assert_eq!(
        result.local.score,
        Score {
            crossings: 0,
            grouping: 0,
            obstructions: 0,
            span: 10
        }
    );
    assert_eq!(result.local_evaluated, 4);
    assert_eq!(result.evaluated, 24);
    assert_eq!(result.search_space, Some(24));
    assert_eq!(result.status, "exhaustive");
    assert_eq!(result.graph.nodes[0].label, "Alpha");
    assert_eq!(result.graph.nodes[0].outgoing, 3);
    assert_eq!(result.graph.nodes[3].incoming, 3);
    assert_eq!(result.graph.edges[0].route, "transfer");

    r["edges"][1]["startTime"] = json!(5);
    assert_eq!(
        solve(&r).authored.score.crossings,
        0,
        "merely touching intervals"
    );
    r["edges"][1]["startTime"] = json!(4);
    r["edges"][1]["target"] = json!("A");
    assert_eq!(solve(&r).authored.score.crossings, 0, "shared endpoints");
    r["edges"][1]["target"] = json!("B");
    rejects(&r, "self-loop");
}

#[test]
fn authored_order_wins_ties_even_for_unsorted_ids() {
    let result =
        solve(&json!({"version":1,"kind":"process","nodes":[{"id":"z"},{"id":"a"}],"edges":[]}));
    assert_eq!(result.local.order, result.authored.order);
    assert_eq!(result.optimized.order, result.authored.order);
    assert_eq!(result.evaluated, 2);
    assert_eq!(result.optimized.score, Score::default());
}

fn circular() -> Value {
    json!({
        "version":1, "kind":"circular", "budget":1,
        "nodes":[{"id":"a","layer":0,"group":"one"},{"id":"b","layer":0},{"id":"c","layer":0},
            {"id":"d","layer":1},{"id":"e","layer":1,"group":"one"}],
        "edges":[{"id":"ae","source":"a","target":"e","value":5},
                 {"id":"cd","source":"c","target":"d","value":2},
                 {"id":"da","source":"d","target":"a","value":7},
                 {"id":"aa","source":"a","target":"a","value":3}]
    })
}

#[test]
fn circular_keeps_full_return_flows_and_measures_each_column_to_its_rail() {
    let mut r = circular();
    let top = solve(&r);
    assert_eq!(
        top.authored.score,
        Score {
            crossings: 1,
            grouping: 1,
            obstructions: 0,
            span: 29
        }
    );
    assert_eq!(top.graph.overflow_side, Some(Side::Top));
    assert_eq!(top.graph.overflow_gap, Some(12));
    assert_eq!(top.search_space, Some(12));
    assert_eq!(top.status, "budget-limited");
    assert_eq!(top.optimized.order, top.authored.order);
    assert_eq!(top.graph.nodes[0].incoming, 10);
    assert_eq!(top.graph.nodes[0].outgoing, 8);
    assert_eq!(top.graph.edges[0].route, "forward");
    assert_eq!(top.graph.edges[2].route, "return");
    assert_eq!(top.graph.edges[3].route, "return");
    r["overflowSide"] = json!("bottom");
    let bottom = solve(&r);
    assert_eq!(
        bottom.authored.score,
        Score {
            crossings: 1,
            grouping: 1,
            obstructions: 0,
            span: 62
        }
    );
    r["overflowGap"] = json!(48);
    let wider = solve(&r);
    assert_eq!(bottom.authored.score, wider.authored.score);
    assert_eq!(wider.graph.overflow_gap, Some(48));

    r["budget"] = json!(12);
    let exact = solve(&r);
    assert_eq!(exact.evaluated, 12);
    assert_eq!(exact.local_evaluated, 4);
    assert_eq!(exact.optimized.score.crossings, 0);
}

#[test]
fn inferred_dag_layers_match_explicit_layers_with_parallel_edges_and_isolates() {
    let mut r = json!({
        "version":1,"kind":"dag",
        "nodes":[{"id":"tail"},{"id":"root"},{"id":"middle"},{"id":"isolate"}],
        "edges":[{"id":"rm","source":"root","target":"middle","value":2},
                 {"id":"rm2","source":"root","target":"middle","value":3},
                 {"id":"mt","source":"middle","target":"tail","value":1}]
    });
    let automatic = solve(&r);
    assert_eq!(
        automatic.blocks,
        vec![vec!["root", "isolate"], vec!["middle"], vec!["tail"]]
    );
    assert_eq!(automatic.graph.nodes[2].incoming, 5);
    assert_eq!(automatic.graph.nodes[2].outgoing, 1);
    for (node, layer) in r["nodes"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .zip([2, 0, 1, 0])
    {
        node["layer"] = json!(layer);
    }
    assert_eq!(
        serde_json::to_value(&automatic).unwrap(),
        serde_json::to_value(solve(&r)).unwrap()
    );
    r["edges"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"rt","source":"root","target":"tail","value":1}));
    assert_eq!(solve(&r).graph.edges[3].route, "forward");
    r["nodes"][2].as_object_mut().unwrap().remove("layer");
    rejects(&r, "every layer");
    for node in r["nodes"].as_array_mut().unwrap() {
        node.as_object_mut().unwrap().remove("layer");
    }
    assert_eq!(solve(&r).blocks, automatic.blocks);
    r["edges"][2]["target"] = json!("root");
    rejects(&r, "directed cycle");
}

#[test]
fn malformed_requests_are_rejected_at_the_public_json_boundary() {
    for (field, value, expected) in [
        ("version", json!(2), "version"),
        ("priority", json!("clearance"), "requires a DAG"),
        ("budget", json!(0), "budget"),
        ("overflowSide", json!("top"), "circular"),
        ("overflowGap", json!(null), "null"),
        ("edges", json!([["ad", "A", "D", 1, 0, 1]]), "named fields"),
        ("nodes", json!([]), "1..128"),
        ("noSuchField", json!("field"), "unknown field"),
    ] {
        let mut r = process();
        r[field] = value;
        rejects(&r, expected);
    }
    for (field, value, expected) in [
        ("startTime", json!(5), "startTime < endTime"),
        ("startTime", json!(-1), "u32"),
        ("startTime", json!(4294967296u64), "u32"),
        ("value", json!(1.5), "u32"),
        ("value", json!(1_000_001), "value"),
        ("source", json!("missing"), "unknown source"),
        ("id", json!("bc"), "duplicate edge"),
    ] {
        let mut r = process();
        r["edges"][0][field] = value;
        rejects(&r, expected);
    }
    for (field, value, expected) in [
        ("label", json!(""), "invalid label"),
        ("group", json!("line\nbreak"), "invalid label"),
        ("group", json!(null), "null"),
        ("id", json!("B"), "duplicate node"),
        ("layer", json!(0), "process graphs"),
    ] {
        let mut r = process();
        r["nodes"][0][field] = value;
        rejects(&r, expected);
    }
    let mut r = circular();
    r["priority"] = json!("clearance");
    rejects(&r, "requires a DAG");
    let mut r = circular();
    r["overflowGap"] = json!(65);
    rejects(&r, "1..64");
    let mut r = circular();
    r["nodes"][4]["layer"] = json!(4_000_000_000u32);
    rejects(&r, "contiguous");
    assert!(layout_json(br#"{"version":1,"version":1}"#)
        .unwrap_err()
        .contains("duplicate field"));
    assert!(layout_json(&vec![b' '; MAX_INPUT_BYTES + 1])
        .unwrap_err()
        .contains("512 KiB"));
}

#[test]
fn long_dag_edges_count_only_proper_intersections_inside_their_shared_interval() {
    let nodes: Vec<_> = (0..=4)
        .flat_map(|layer| {
            (0..=3).map(move |row| json!({"id":format!("{layer}.{row}"), "layer":layer}))
        })
        .collect();
    let mut r = json!({"version":1,"kind":"dag","budget":1,"nodes":nodes,"edges":[]});
    for (a, b, c, d, expected) in [
        ("0.0", "3.2", "1.2", "2.0", 1), // strict inversion over the overlap
        ("0.0", "3.2", "1.1", "2.1", 1), // 2/3 < 1 < 4/3
        ("0.0", "2.2", "1.1", "3.0", 0), // touches at left boundary
        ("0.0", "2.2", "1.1", "3.3", 0), // collinear segment
        ("0.0", "2.2", "2.0", "4.0", 0), // no overlapping interior
        ("0.0", "4.3", "1.2", "2.2", 0), // endpoint order inverts only outside overlap
        ("0.0", "4.2", "0.0", "3.3", 0), // shared endpoint
    ] {
        r["edges"] = json!([
            {"id":"a","source":a,"target":b,"value":1},
            {"id":"b","source":c,"target":d,"value":1}
        ]);
        assert_eq!(
            solve(&r).authored.score.crossings,
            expected,
            "{a}->{b} and {c}->{d}"
        );
    }
    r["kind"] = json!("circular");
    rejects(&r, "adjacent ascending");
}

#[test]
fn bounded_seeds_improve_crossings_and_group_contiguity_under_the_same_budget() {
    let mut r: Value = serde_json::from_str(include_str!(
        "../../../fixtures/network/process-limited.json"
    ))
    .unwrap();
    for priority in ["crossings", "groups"] {
        r["priority"] = json!(priority);
        let x = solve(&r);
        assert_eq!(x.status, "budget-limited");
        assert_eq!(x.local_evaluated, 10);
        assert!(x.evaluated <= 64);
        let key = |s: Score| {
            if priority == "groups" {
                [s.grouping, s.crossings, s.span]
            } else {
                [s.crossings, s.grouping, s.span]
            }
        };
        assert!(key(x.optimized.score) <= key(x.local.score));
        assert!(key(x.local.score) <= key(x.authored.score));
        if priority == "groups" {
            // Three compact groups of sizes 3, 3 and 4 incur 1 + 1 + 4 internal gaps.
            assert_eq!(x.optimized.score.grouping, 6);
        } else {
            assert!(x.optimized.score.crossings <= 1);
        }
    }
}

#[test]
fn work_bound_accounts_for_dense_scores_and_large_factorials() {
    let nodes: Vec<_> = (0..128)
        .map(|i| json!({"id":i.to_string(), "group":"set"}))
        .collect();
    let edges: Vec<_> = (0..256)
        .map(|i| {
            json!({
                "id":i.to_string(),"source":(i%64).to_string(),"target":(127-i%64).to_string(),
                "value":1_000_000,"startTime":0,"endTime":10
            })
        })
        .collect();
    let r = json!({"version":1,"kind":"process","budget":100_000,"nodes":nodes,"edges":edges});
    let result = solve(&r);
    assert_eq!(result.status, "budget-limited");
    assert_eq!(result.search_space, None);
    assert!((1..1000).contains(&result.effective_budget));
    assert!(result.evaluated <= result.effective_budget);
    assert_eq!(result.local_evaluated, 128);
    assert!(result.optimized.score.crossings <= result.authored.score.crossings);
}

#[test]
fn dense_long_dag_caps_interpolations_and_interior_column_checks() {
    let nodes: Vec<_> = (0..128)
        .map(|i| json!({"id":i.to_string(),"layer":i/2}))
        .collect();
    let edges: Vec<_> = (0..256)
        .map(|i| {
            json!({"id":i.to_string(),"source":(i%32).to_string(),
        "target":(96+(13*i+i/32)%32).to_string(),"value":1})
        })
        .collect();
    let request = json!({"version":1,"kind":"dag","priority":"clearance","budget":100_000,
        "nodes":nodes, "edges":edges});
    let result = solve(&request);
    assert_eq!(result.search_space, None); // 2^64 legal orders.
    assert_eq!(result.status, "budget-limited");
    assert!((1..50).contains(&result.effective_budget));
    assert_eq!(result.evaluated, result.effective_budget);
    assert!(result.optimized.score.obstructions <= result.authored.score.obstructions);
}
