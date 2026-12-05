//! Reader priorities on the charts that compare drawings. Intent chooses goal
//! weights and nothing else, so every claim here is about the same ranking an
//! author reaches with `goals`.
use proptest::prelude::*;
use semiotic4_network::author::author_json;
use semiotic4_network::goals::{rank, Goal, Goals, Metrics};
use serde_json::{json, Value};

fn solve(input: &Value) -> Value {
    author_json(input.to_string().as_bytes()).unwrap()
}

fn fixtures() -> Vec<Value> {
    ["families", "flows"]
        .iter()
        .flat_map(|name| {
            let path = format!(
                "{}/../../fixtures/network-author/{name}.json",
                env!("CARGO_MANIFEST_DIR")
            );
            let cases: Vec<Value> =
                serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
            cases.into_iter().map(|case| case["input"].clone())
        })
        .collect()
}

fn with(input: &Value, member: &str, value: Value) -> Value {
    let mut input = input.clone();
    input[member] = value;
    input
}

fn without_intent(mut report: Value) -> Value {
    report.as_object_mut().unwrap().remove("intent");
    report
}

fn orders() -> Vec<Value> {
    vec![
        json!(["groups", "connections"]),
        json!(["connections", "groups"]),
        json!(["separation", "sequences"]),
        json!(["flows", "hierarchies", "groups"]),
        json!([
            "parts",
            "measurements",
            "separation",
            "groups",
            "sequences",
            "connections"
        ]),
    ]
}

fn aim<'a>(report: &'a Value, id: &str) -> &'a Value {
    let aims = report["intent"]["aims"].as_array().unwrap();
    aims.iter().find(|entry| entry["aim"] == id).unwrap()
}

#[test]
fn groups_over_connections_is_a_different_drawing_from_the_reverse() {
    let force = &fixtures()[0];
    assert_eq!(force["kind"], "force");
    let groups = solve(&with(
        force,
        "intent",
        json!({ "priorities": ["groups", "connections"] }),
    ));
    let links = solve(&with(
        force,
        "intent",
        json!({ "priorities": ["connections", "groups"] }),
    ));
    assert_eq!(
        groups["ranking"]["weights"],
        json!({ "avoidCrossings": 50, "keepGroupsTogether": 100, "keepOrder": 3, "leaveRoom": 25, "shortenLinks": 33 })
    );
    assert_eq!(
        links["ranking"]["weights"],
        json!({ "avoidCrossings": 100, "keepGroupsTogether": 50, "keepOrder": 3, "leaveRoom": 25, "shortenLinks": 66 })
    );
    let measure = |report: &Value, name: &str| {
        let chosen =
            &report["candidates"][report["ranking"]["selected"].as_u64().unwrap() as usize];
        chosen["metrics"][name].as_u64().unwrap()
    };
    assert!(measure(&groups, "keepGroupsTogether") < measure(&links, "keepGroupsTogether"));
    assert!(measure(&links, "avoidCrossings") < measure(&groups, "avoidCrossings"));
    assert_eq!(aim(&groups, "groups")["outcome"], "best");
    assert_eq!(aim(&groups, "connections")["outcome"], "traded");
    assert_eq!(aim(&links, "connections")["outcome"], "best");
    assert_eq!(aim(&links, "groups")["outcome"], "traded");
    assert_eq!(
        aim(&groups, "groups")["levers"],
        json!([{ "setting": "goals.keepGroupsTogether", "value": 100 }])
    );
}

#[test]
fn the_weights_in_the_receipt_reproduce_the_drawing() {
    for input in fixtures() {
        for priorities in orders() {
            let stated = solve(&with(&input, "intent", json!({ "priorities": priorities })));
            let by_hand = solve(&with(&input, "goals", stated["ranking"]["weights"].clone()));
            assert_eq!(
                without_intent(stated),
                by_hand,
                "{} {priorities}",
                input["kind"]
            );
        }
    }
}

#[test]
fn goals_in_the_request_stand() {
    for input in fixtures() {
        let goals = json!({ "keepOrder": 100 });
        let authored = solve(&with(&input, "goals", goals.clone()));
        let both = solve(&with(
            &with(&input, "goals", goals),
            "intent",
            json!({ "priorities": ["groups", "connections", "sequences"] }),
        ));
        let entry = aim(&both, "sequences");
        assert_eq!(entry["status"], "overridden", "{}", input["kind"]);
        assert_eq!(
            entry["levers"],
            json!([{ "setting": "goals.keepOrder", "value": 100 }])
        );
        assert_eq!(without_intent(both), authored, "{}", input["kind"]);
    }
}

#[test]
fn an_intent_with_no_lever_on_the_chart_changes_nothing() {
    for input in fixtures() {
        let plain = solve(&input);
        for intent in [
            json!({}),
            json!({ "priorities": ["places", "distributions"] }),
            json!({ "purpose": { "intents": [{ "id": "geo" }, { "id": "team-health" }] } }),
            json!({ "audience": { "receptionModality": "screen-reader" } }),
        ] {
            let stated = solve(&with(&input, "intent", intent.clone()));
            assert_eq!(stated["intent"]["version"], 1);
            assert_eq!(without_intent(stated), plain, "{} {intent}", input["kind"]);
        }
    }
}

#[test]
fn a_reading_the_chart_cannot_show_is_absent_and_one_it_cannot_trade_is_fixed() {
    let all = fixtures();
    let kind = |kind: &str| all.iter().find(|input| input["kind"] == kind).unwrap();
    // A force layout draws connections and no transfers.
    let force = solve(&with(
        kind("force"),
        "intent",
        json!({ "priorities": ["flows", "connections"] }),
    ));
    assert_eq!(aim(&force, "flows")["status"], "absent");
    assert_eq!(aim(&force, "connections")["status"], "set");
    assert_eq!(force["ranking"]["weights"]["avoidCrossings"], 100);
    // A treemap shows the hierarchy by containment, with no goal that trades it.
    let treemap = solve(&with(
        kind("treemap"),
        "intent",
        json!({ "priorities": ["hierarchies", "parts"] }),
    ));
    assert_eq!(aim(&treemap, "hierarchies")["status"], "fixed");
    assert_eq!(
        aim(&treemap, "parts")["levers"][0]["setting"],
        "goals.balanceShapes"
    );
    assert_eq!(treemap["ranking"]["weights"]["balanceShapes"], 100);
    // Without groups the grouping goal has nothing to act on.
    let mut plain = kind("arc").clone();
    for node in plain["nodes"].as_array_mut().unwrap() {
        node.as_object_mut().unwrap().remove("group");
    }
    let ungrouped = solve(&with(&plain, "intent", json!({ "priorities": ["groups"] })));
    assert_eq!(aim(&ungrouped, "groups")["status"], "absent");
    assert_eq!(
        aim(&ungrouped, "groups")["reason"],
        "No node names a group."
    );
    assert_eq!(without_intent(ungrouped), solve(&plain));
}

#[test]
fn a_task_supplies_the_order_when_no_priority_is_stated() {
    let all = fixtures();
    let sankey = all.iter().find(|input| input["kind"] == "sankey").unwrap();
    let report = solve(&with(
        sankey,
        "intent",
        json!({ "purpose": { "intents": [{ "id": "flow", "source": "author" }] } }),
    ));
    let aims = report["intent"]["aims"].as_array().unwrap();
    let order: Vec<_> = aims
        .iter()
        .map(|entry| entry["aim"].as_str().unwrap())
        .collect();
    assert_eq!(order, ["flows", "connections"]);
    assert_eq!(aims[0]["from"], "task");
    assert_eq!(aims[0]["task"], "flow");
    assert_eq!(
        report["intent"]["act"],
        json!({ "value": "tracing", "source": "derived" })
    );
    assert_eq!(
        report["intent"]["purpose"]["intents"][0]["source"],
        "author"
    );
    assert!(report["intent"].get("fieldStatus").is_none());
}

#[test]
fn an_unknown_aim_or_member_is_refused() {
    let input = &fixtures()[0];
    for (intent, message) in [
        (
            json!({ "priorities": ["edges"] }),
            "unknownAim at intent.priorities[0]",
        ),
        (json!({ "goals": {} }), "unknownField at intent.goals"),
        (json!(null), "invalidField at intent"),
    ] {
        let error = author_json(with(input, "intent", intent).to_string().as_bytes()).unwrap_err();
        assert!(error.contains(message), "{error}");
    }
}

// The cases other surfaces check too: the WebAssembly build and the schema.
#[test]
fn the_published_cases_hold() {
    let path = format!(
        "{}/../../fixtures/intent-v1.json",
        env!("CARGO_MANIFEST_DIR")
    );
    let fixture: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let examples: Vec<Value> = ["families", "flows"]
        .iter()
        .flat_map(|name| {
            let path = format!(
                "{}/../../fixtures/network-author/{name}.json",
                env!("CARGO_MANIFEST_DIR")
            );
            serde_json::from_str::<Vec<Value>>(&std::fs::read_to_string(path).unwrap()).unwrap()
        })
        .collect();
    let example = |id: &Value| {
        let found = examples.iter().find(|entry| entry["id"] == *id);
        found.unwrap_or_else(|| panic!("no example {id}"))["input"].clone()
    };
    for case in fixture["network"].as_array().unwrap() {
        let mut input = with(&example(&case["example"]), "intent", case["intent"].clone());
        if let Some(goals) = case.get("goals") {
            input["goals"] = goals.clone();
        }
        let report = solve(&input);
        assert_eq!(report["intent"], case["receipt"], "{}", case["name"]);
        assert_eq!(
            report["ranking"]["weights"], case["weights"],
            "{}",
            case["name"]
        );
        assert_eq!(
            report["ranking"]["selected"], case["selected"],
            "{}",
            case["name"]
        );
    }
    let force = example(&json!("force"));
    for intent in fixture["accepted"].as_array().unwrap() {
        solve(&with(&force, "intent", intent.clone()));
    }
    for case in fixture["refused"].as_array().unwrap() {
        let input = with(&force, "intent", case["intent"].clone());
        let error = author_json(input.to_string().as_bytes()).unwrap_err();
        assert!(error.contains(case["error"].as_str().unwrap()), "{error}");
    }
}

fn goals(first: u32, second: u32) -> Goals {
    serde_json::from_value(json!({ "avoidCrossings": first, "keepGroupsTogether": second }))
        .unwrap()
}

fn normalised(pool: &[Metrics], goal: Goal, chosen: usize) -> u128 {
    let values = pool.iter().map(|row| row[&goal]);
    let (low, high) = (values.clone().min().unwrap(), values.max().unwrap());
    if high == low {
        return 0;
    }
    u128::from(pool[chosen][&goal] - low) * 10_000 / u128::from(high - low)
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(2_000))]

    // On a chart with two goals, moving an aim from second place to first
    // never worsens its normalised cost in the chosen drawing.
    #[test]
    fn promoting_one_of_two_goals_never_worsens_it(
        pool in prop::collection::vec((0u64..500, 0u64..500), 1..40)
    ) {
        let pool: Vec<Metrics> = pool
            .into_iter()
            .map(|(a, b)| Metrics::from([(Goal::AvoidCrossings, a), (Goal::KeepGroupsTogether, b)]))
            .collect();
        let second = rank(&goals(50, 100), &pool, &[]).unwrap().selected;
        let first = rank(&goals(100, 50), &pool, &[]).unwrap().selected;
        prop_assert!(
            normalised(&pool, Goal::AvoidCrossings, first) <= normalised(&pool, Goal::AvoidCrossings, second)
        );
        prop_assert!(
            normalised(&pool, Goal::KeepGroupsTogether, second) <= normalised(&pool, Goal::KeepGroupsTogether, first)
        );
    }
}

fn network_fixture(name: &str) -> Value {
    let path = format!(
        "{}/../../fixtures/network/{name}.json",
        env!("CARGO_MANIFEST_DIR")
    );
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

const EXACT: [&str; 16] = [
    "arc-optimal",
    "chord-optimal",
    "circlepack-optimal",
    "circular-optimal",
    "dag-optimal",
    "dag-optimal-columns",
    "dag-optimal-skips",
    "force-optimal",
    "hierarchy-optimal",
    "matrix-optimal",
    "orbit-optimal",
    "process-arrangement",
    "process-arrangement-large",
    "process-arrangement-timed",
    "radial-optimal",
    "treemap-optimal",
];

const EVERY_AIM: [&str; 11] = [
    "measurements",
    "groups",
    "sequences",
    "connections",
    "flows",
    "hierarchies",
    "places",
    "dynamics",
    "parts",
    "distributions",
    "separation",
];

#[test]
fn an_exact_profile_reports_intent_and_proves_the_same_result() {
    for name in EXACT {
        let request = network_fixture(name);
        let plain = solve(&request);
        assert!(plain.get("intent").is_none(), "{name}");
        let reported = solve(&with(
            &request,
            "intent",
            json!({ "priorities": EVERY_AIM }),
        ));
        let receipt = &reported["intent"];
        assert_eq!(without_intent(reported.clone()), plain, "{name}");
        assert_eq!(
            receipt["objective"],
            json!({ "value": plain["upperBound"], "bound": plain["lowerBound"], "proved": plain["optimal"] }),
            "{name}"
        );
        let stated_costs = request.get("costs").is_some();
        for entry in receipt["aims"].as_array().unwrap() {
            let status = entry["status"].as_str().unwrap();
            // Intent chooses nothing on an exact profile.
            assert!(
                ["manual", "fixed", "absent"].contains(&status),
                "{name}: {entry}"
            );
            if status != "manual" {
                assert!(entry.get("levers").is_none(), "{name}: {entry}");
                continue;
            }
            let reason = entry["reason"].as_str().unwrap();
            assert_eq!(
                reason.starts_with("The request sets costs"),
                stated_costs,
                "{name}"
            );
            // Every lever is a price the profile reports in force.
            for lever in entry["levers"].as_array().unwrap() {
                let price = lever["setting"]
                    .as_str()
                    .unwrap()
                    .strip_prefix("costs.")
                    .unwrap();
                assert_eq!(lever["value"], plain["costs"][price], "{name}: {price}");
            }
        }
    }
}

#[test]
fn the_priced_total_an_exact_profile_proves_is_the_sum_the_receipt_shows() {
    let mut priced = 0;
    for name in EXACT {
        let request = network_fixture(name);
        let reported = solve(&with(
            &request,
            "intent",
            json!({ "priorities": EVERY_AIM }),
        ));
        // Each price once, with the measure it multiplies.
        let mut terms = std::collections::BTreeMap::new();
        for entry in reported["intent"]["aims"].as_array().unwrap() {
            let (Some(levers), Some(measures)) =
                (entry["levers"].as_array(), entry["measures"].as_array())
            else {
                continue;
            };
            assert_eq!(levers.len(), measures.len(), "{name}: {entry}");
            for (lever, measure) in levers.iter().zip(measures) {
                let product = lever["value"].as_u64().unwrap() * measure["value"].as_u64().unwrap();
                terms.insert(lever["setting"].as_str().unwrap().to_owned(), product);
            }
        }
        let Some(costs) = reported["costs"].as_object() else {
            assert!(terms.is_empty(), "{name}");
            continue;
        };
        // Every price the profile reports is one an aim can reach.
        assert_eq!(terms.len(), costs.len(), "{name}: {terms:?}");
        assert_eq!(
            terms.values().sum::<u64>(),
            reported["upperBound"].as_u64().unwrap(),
            "{name}"
        );
        priced += 1;
    }
    assert_eq!(priced, 11);
}

#[test]
fn one_charged_price_makes_the_proved_total_a_bound_on_its_measure() {
    let mut request = network_fixture("dag-optimal");
    request.as_object_mut().unwrap().remove("costs");
    let reported = solve(&with(
        &request,
        "intent",
        json!({ "priorities": ["connections", "sequences"] }),
    ));
    let links = aim(&reported, "connections");
    assert_eq!(links["status"], "manual");
    assert!(links["reason"]
        .as_str()
        .unwrap()
        .starts_with("The profile's own prices"));
    let crossings = &links["measures"][0];
    assert_eq!(crossings["measure"], "crossings");
    assert_eq!(crossings["value"], reported["metrics"]["crossings"]);
    assert_eq!(crossings["best"], reported["lowerBound"]);
    assert_eq!(crossings["proved"], true);
    // The other measures are not charged, so nothing bounds them, and an aim
    // with an unbounded measure claims no outcome.
    assert_eq!(links["measures"][1]["measure"], "crossingFlow");
    assert!(links["measures"][1].get("best").is_none());
    assert!(links.get("outcome").is_none());
    assert!(aim(&reported, "sequences").get("outcome").is_none());
    // With two prices charged the bound belongs to the total alone.
    let two = solve(&with(
        &network_fixture("dag-optimal"),
        "intent",
        json!({ "priorities": ["connections"] }),
    ));
    assert!(aim(&two, "connections")["measures"][0]
        .get("best")
        .is_none());
    assert!(aim(&two, "connections").get("outcome").is_none());
}

#[test]
fn an_exact_profile_refuses_a_malformed_intent_before_it_searches() {
    for name in EXACT {
        let request = with(
            &network_fixture(name),
            "intent",
            json!({ "priorities": ["edges"] }),
        );
        let refused = author_json(request.to_string().as_bytes()).unwrap_err();
        assert!(
            refused.starts_with("unknownAim at intent.priorities[0]"),
            "{name}: {refused}"
        );
    }
}

fn layout(request: &Value) -> Value {
    let reported = semiotic4_network::reported_layout_json(request.to_string().as_bytes()).unwrap();
    serde_json::to_value(reported).unwrap()
}

#[test]
fn a_version_one_layout_takes_its_priority_from_the_first_aim_that_has_one() {
    for name in ["dag", "process", "circular", "process-limited"] {
        let mut request = network_fixture(name);
        request.as_object_mut().unwrap().remove("priority");
        let grouped = request["nodes"]
            .as_array()
            .unwrap()
            .iter()
            .any(|node| node.get("group").is_some());
        for (priorities, wanted) in [
            (
                json!(["groups", "connections"]),
                if grouped { "groups" } else { "crossings" },
            ),
            (
                json!(["separation", "groups"]),
                match (request["kind"].as_str(), grouped) {
                    (Some("dag"), _) => "clearance",
                    (_, true) => "groups",
                    _ => "crossings",
                },
            ),
            (json!(["connections", "separation"]), "crossings"),
            (json!(["parts", "places"]), "crossings"),
        ] {
            let chosen = layout(&with(
                &request,
                "intent",
                json!({ "priorities": priorities }),
            ));
            assert_eq!(chosen["priority"], wanted, "{name}: {priorities}");
            // The drawing is the one the same priority gives when stated.
            let stated = layout(&with(&request, "priority", json!(wanted)));
            assert!(stated.get("intent").is_none());
            assert_eq!(
                without_intent(chosen.clone()),
                stated,
                "{name}: {priorities}"
            );
            let aims = chosen["intent"]["aims"].as_array().unwrap();
            let set: Vec<_> = aims
                .iter()
                .filter(|entry| entry["status"] == "set")
                .collect();
            let served = aims
                .iter()
                .filter(|entry| entry.get("levers").is_some())
                .count();
            assert_eq!(set.len(), usize::from(served > 0), "{name}: {priorities}");
            if let [first] = set[..] {
                assert_eq!(
                    first["levers"],
                    json!([{ "setting": "priority", "value": wanted }])
                );
            }
        }
    }
}

#[test]
fn a_stated_priority_stands_and_a_layout_without_intent_is_unchanged() {
    let request = with(&network_fixture("dag"), "priority", json!("crossings"));
    let plain = semiotic4_network::layout_json(request.to_string().as_bytes()).unwrap();
    let reported = layout(&with(
        &request,
        "intent",
        json!({ "priorities": ["separation"] }),
    ));
    assert_eq!(reported["priority"], "crossings");
    assert_eq!(
        without_intent(reported.clone()),
        serde_json::to_value(&plain).unwrap()
    );
    let room = aim(&reported, "separation");
    assert_eq!(room["status"], "overridden");
    assert_eq!(
        room["levers"],
        json!([{ "setting": "priority", "value": "crossings" }])
    );
    // The flattened report writes the layout's own bytes when no intent is stated.
    let written = semiotic4_network::reported_layout_json(request.to_string().as_bytes()).unwrap();
    assert!(written.intent.is_none());
    assert_eq!(
        serde_json::to_string(&written).unwrap(),
        serde_json::to_string(&plain).unwrap()
    );
}

#[test]
fn an_exhaustive_search_proves_the_measure_its_priority_leads_with() {
    let mut request = network_fixture("dag");
    request.as_object_mut().unwrap().remove("priority");
    let reported = layout(&with(
        &request,
        "intent",
        json!({ "priorities": ["connections", "separation"] }),
    ));
    assert_eq!(reported["status"], "exhaustive");
    let links = aim(&reported, "connections");
    assert_eq!(
        links["measures"][0]["value"],
        reported["optimized"]["score"]["crossings"]
    );
    assert_eq!(links["measures"][0]["proved"], true);
    assert_eq!(links["outcome"], "best");
    let room = aim(&reported, "separation");
    assert_eq!(room["status"], "yielded");
    assert!(room["measures"][0].get("best").is_none());
}
