use semiotic4_network::returns_json;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::Write;
use std::process::{Command, Stdio};

fn request() -> Value {
    let nodes = (0..5)
        .flat_map(|c| {
            ["u", "d"]
                .into_iter()
                .map(move |row| json!({"id":format!("{row}{c}"),"layer":c}))
        })
        .collect::<Vec<_>>();
    json!({
        "graph":{"version":1,"kind":"circular","nodes":nodes,"edges":[
            {"id":"forward","source":"d0","target":"u1","value":4},
            {"id":"high","source":"u2","target":"u0","value":7},
            {"id":"parallel","source":"u2","target":"u0","value":3},
            {"id":"later","source":"u4","target":"u3","value":2},
            {"id":"wide","source":"d4","target":"d0","value":5},
            {"id":"loop","source":"d2","target":"d2","value":1},
            {"id":"same","source":"d3","target":"u3","value":2}
        ]},
        "order":(0..5).map(|c| vec![format!("u{c}"),format!("d{c}")]).collect::<Vec<_>>(),
        "routing":{}
    })
}
fn route(req: &Value) -> Value {
    returns_json(&serde_json::to_vec(req).unwrap()).unwrap()
}
fn marks(plan: &Value) -> HashMap<&str, &Value> {
    plan["returns"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| (r["id"].as_str().unwrap(), r))
        .collect()
}
fn cli(req: &Value) -> Value {
    let mut child = Command::new(env!("CARGO_BIN_EXE_semiotic4-network"))
        .arg("returns")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(req).unwrap())
        .unwrap();
    let result = child.wait_with_output().unwrap();
    assert!(result.status.success());
    serde_json::from_slice(&result.stdout).unwrap()
}
fn bounds(req: &Value, plan: &Value) {
    let mut totals = HashMap::new();
    for side in ["top", "bottom"] {
        let returns = plan["returns"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|r| r["side"] == side && r["mode"] == "full")
            .collect::<Vec<_>>();
        let by_col = (0..req["order"].as_array().unwrap().len())
            .map(|col| {
                returns
                    .iter()
                    .filter(|r| {
                        r["startColumn"].as_u64().unwrap() <= col as u64
                            && col as u64 <= r["endColumn"].as_u64().unwrap()
                    })
                    .count()
            })
            .max()
            .unwrap();
        let tracks = plan["tracks"][side].as_array().unwrap();
        assert_eq!(tracks.len(), by_col);
        let witness = &plan["witnesses"][side];
        assert_eq!(witness["ids"].as_array().unwrap().len(), tracks.len());
        let mut witnessed = std::collections::HashSet::new();
        for i in witness["ids"].as_array().unwrap() {
            assert!(
                witnessed.insert(i.as_str().unwrap()),
                "duplicate member of the track clique"
            );
            let r = returns.iter().find(|r| r["id"] == *i).unwrap();
            assert!(
                r["startColumn"].as_u64() <= witness["column"].as_u64()
                    && witness["column"].as_u64() <= r["endColumn"].as_u64()
            );
        }
        let mut outward = 0.0;
        for (index, t) in tracks.iter().enumerate() {
            let width = t["width"].as_f64().unwrap();
            let offset = t["offset"].as_f64().unwrap();
            assert!((offset - width / 2.0 - outward - plan["gap"].as_f64().unwrap()).abs() < 1e-8);
            outward = offset + width / 2.0;
            for (i, a) in returns
                .iter()
                .enumerate()
                .filter(|(_, r)| r["track"] == index)
            {
                assert_eq!(a["offset"], t["offset"]);
                assert!(a["width"].as_f64().unwrap() <= width);
                for b in returns.iter().skip(i + 1).filter(|r| r["track"] == index) {
                    assert!(
                        a["endColumn"].as_u64() < b["startColumn"].as_u64()
                            || b["endColumn"].as_u64() < a["startColumn"].as_u64()
                    );
                }
            }
        }
        totals.insert(side, returns.len());
    }
    assert_eq!(
        plan["counts"]["full"].as_u64().unwrap() as usize,
        totals.values().sum::<usize>()
    );
}

#[test]
fn routes_both_sides_shares_disjoint_tracks_and_honors_pins_via_cli() {
    let mut req = request();
    req["routing"] = json!({});
    assert_eq!(cli(&req)["counts"], json!({"full":4,"faded":2}));
    req["routing"] = json!({"maxFullLinks":6,"sides":{"high":"top","later":"top","wide":"bottom"},"gap":6,"nodeFlowHeight":48});
    let plan = cli(&req);
    let m = marks(&plan);
    assert_eq!(plan["counts"], json!({"full":6,"faded":0}));
    assert_eq!(m["high"]["side"], "top");
    assert_eq!(m["wide"]["side"], "bottom");
    assert_eq!(
        plan["returns"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["value"].as_u64().unwrap())
            .sum::<u64>(),
        20
    );
    assert_eq!(m["loop"]["source"], m["loop"]["target"]);
    assert_eq!(m["same"]["startColumn"], m["same"]["endColumn"]);
    bounds(&req, &plan);
    req["graph"]["edges"].as_array_mut().unwrap().reverse();
    let reversed = cli(&req);
    assert_eq!(m, marks(&reversed));
    assert_eq!(plan["witnesses"], reversed["witnesses"]);
    req["routing"] = json!({"side":"top","maxFullLinks":6});
    let fixed = route(&req);
    let m = marks(&fixed);
    assert_eq!(m["high"]["track"], m["same"]["track"]);
    assert_ne!(m["parallel"]["track"], m["high"]["track"]);
    bounds(&req, &fixed);
}

#[test]
fn fade_threshold_uses_volume_then_id_and_preserves_both_ports_and_mass() {
    let mut req = request();
    req["routing"] = json!({"maxFullLinks":4,"minValue":2,"sides":{"loop":"bottom"}});
    let plan = route(&req);
    let m = marks(&plan);
    assert_eq!(plan["counts"], json!({"full":4,"faded":2}));
    assert_eq!(m["later"]["mode"], "full");
    assert_eq!(m["same"]["fadeReason"], "fullLinkLimit");
    assert_eq!(m["loop"]["fadeReason"], "belowMinimumValue");
    assert_eq!(m["loop"]["side"], "bottom");
    for e in req["graph"]["edges"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e["id"] != "forward")
    {
        let r = m[e["id"].as_str().unwrap()];
        for field in ["source", "target", "value"] {
            assert_eq!(r[field], e[field]);
        }
        assert_eq!(
            r["width"].as_f64().unwrap(),
            r["value"].as_f64().unwrap() * plan["unit"].as_f64().unwrap()
        );
        if r["mode"] == "fade" {
            assert!(r["track"].is_null() && r["offset"].is_null());
        }
    }
    req["routing"] = json!({"maxFullLinks":0});
    let empty = route(&req);
    assert_eq!(empty["counts"], json!({"full":0,"faded":6}));
    assert!(empty["witnesses"]["top"]["column"].is_null());
    bounds(&req, &empty);
}

#[test]
fn detects_invalid_fields_orders_sides_and_modes_before_routing() {
    for opts in [
        json!({"side":"left"}),
        json!({"side":"bottom","sides":{"high":"top"}}),
        json!({"sides":{"missing":"top"}}),
        json!({"sides":{"forward":"top"}}),
        json!({"minValue":1000001}),
        json!({"maxFullLinks":257}),
        json!({"maxFullLinks":null}),
        json!({"nodeFlowHeight":0}),
        json!({"gap":65}),
        json!({"unknown":3}),
        json!([1]),
    ] {
        let mut req = request();
        req["routing"] = opts.clone();
        assert!(
            returns_json(&serde_json::to_vec(&req).unwrap()).is_err(),
            "{opts}"
        );
    }
    for wrong in [
        json!([]),
        json!([
            ["u0", "d0"],
            ["u1", "d1"],
            ["u2", "d2"],
            ["u3", "d3"],
            ["d4", "d4"]
        ]),
        json!([
            ["u0", "d0"],
            ["u1", "d1"],
            ["u2", "d2"],
            ["u3", "d3"],
            ["d4", "d3"]
        ]),
    ] {
        let mut req = request();
        req["order"] = wrong;
        assert!(returns_json(&serde_json::to_vec(&req).unwrap()).is_err());
    }
    let mut req = request();
    req["graph"]["kind"] = json!("process");
    assert!(returns_json(&serde_json::to_vec(&req).unwrap()).is_err());
    let s = serde_json::to_string(&request()).unwrap().replace(
        "\"routing\":{}",
        "\"routing\":{\"sides\":{\"high\":\"top\",\"high\":\"bottom\"}}",
    );
    assert!(returns_json(s.as_bytes())
        .unwrap_err()
        .contains("duplicate return side override"));
}

#[test]
fn every_admitted_side_and_visibility_limit_has_a_tight_track_lower_bound() {
    let mut req = request();
    for side in ["top", "bottom", "both"] {
        for limit in 0..=7 {
            for min in [0, 2, 4, 7] {
                req["routing"] = json!({"side":side,"maxFullLinks":limit,"minValue":min});
                bounds(&req, &route(&req));
            }
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
use proptest::prelude::*;
use semiotic4_network::circular_optimal;

struct ReturnLink {
    interval: std::ops::Range<usize>,
    pin: Option<usize>,
    cost: [u64; 2],
}

// The dual charges each occupied column. A link pays the cheaper permitted side.
// The sum lower-bounds any assignment's access cost plus cap times total prices.
fn prices(links: &[ReturnLink], prices: &Value, access: bool) -> Option<(u128, u128)> {
    let mut tolls = [Vec::new(), Vec::new()];
    let mut mass = 0u128;
    for (side, key) in ["top", "bottom"].iter().enumerate() {
        tolls[side] = prices[key]
            .as_array()?
            .iter()
            .map(|n| n.as_u64().map(u128::from))
            .collect::<Option<Vec<_>>>()?;
        if tolls[side].len() != 3 {
            return None;
        }
        mass += tolls[side].iter().sum::<u128>();
    }
    let floor = links
        .iter()
        .map(|link| {
            (0..2)
                .filter(|&side| link.pin.is_none_or(|pin| side == pin))
                .map(|side| {
                    tolls[side][link.interval.clone()].iter().sum::<u128>()
                        + if access {
                            u128::from(link.cost[side])
                        } else {
                            0
                        }
                })
                .min()
                .unwrap()
        })
        .sum();
    Some((floor, mass))
}

fn feasible(links: &[ReturnLink], sides: &[usize]) -> Option<(usize, u64)> {
    if sides.len() != links.len() {
        return None;
    }
    let mut used = [[0usize; 3]; 2];
    let mut access = 0;
    for (link, &side) in links.iter().zip(sides) {
        if link.pin.is_some_and(|p| p != side) {
            return None;
        }
        for col in link.interval.clone() {
            used[side][col] += 1
        }
        access += link.cost[side];
    }
    Some((*used.iter().flatten().max()?, access))
}

fn certified_return_prices(
    links: &[ReturnLink],
    chosen: &[usize],
    report: &Value,
    extra: usize,
) -> bool {
    let evidence = &report["evidence"];
    let side = |s: &Value| match s.as_str() {
        Some("top") => Some(0),
        Some("bottom") => Some(1),
        _ => None,
    };
    let Some(min_sides) = evidence["minimumSides"]
        .as_array()
        .and_then(|xs| xs.iter().map(side).collect::<Option<Vec<_>>>())
    else {
        return false;
    };
    let (Some((peak, access)), Some((min, _)), Some((floor, mass)), Some((priced, price_mass))) = (
        feasible(links, chosen),
        feasible(links, &min_sides),
        prices(links, &evidence["peakPrices"], false),
        prices(links, &evidence["accessPrices"], true),
    ) else {
        return false;
    };
    let density = (0..3)
        .map(|col| {
            links
                .iter()
                .filter(|link| link.interval.contains(&col))
                .count()
        })
        .max()
        .unwrap();
    let cap = density.min(min + extra);
    report["minimumPeak"] == min
        && report["trackCap"] == cap
        && report["peakTracks"] == peak
        && peak <= cap
        && (min == 0 || (min - 1) as u128 * mass < floor)
        && u128::from(access) + cap as u128 * price_mass == priced
        && report["lowerBound"] == access
        && report["upperBound"] == access
        && report["optimal"] == true
}

#[cfg(not(target_arch = "wasm32"))]
proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn circular_allocation_has_valid_primal_and_dual_witnesses(
        data in prop::collection::vec((0usize..6,0usize..6,1u64..12,0usize..3),0..=9),
        limit in 0usize..10, min_value in 0u64..12, extra in 0usize..6,
    ) {
        let mut pins = json!({});
        let mut edges = Vec::new();
        let mut records = Vec::new();
        for (i, (mut a, mut b, v, pin)) in data.into_iter().enumerate() {
            if a / 2 < b / 2 {
                std::mem::swap(&mut a, &mut b)
            }
            if pin < 2 {
                pins[i.to_string()] = json!(["top", "bottom"][pin])
            }
            edges.push(
                json!({"id":i.to_string(),"source":a.to_string(),"target":b.to_string(),"value":v}),
            );
            records.push((a, b, v, pin));
        }
        let nodes: Vec<_> = (0..6)
            .map(|i| json!({"id":i.to_string(),"layer":i/2}))
            .collect();
        let routing = json!({"sides":pins,"maxFullLinks":limit,"minValue":min_value});
        let request = json!({"kind":"circular-optimal","nodes":nodes,"edges":edges,"routing":routing,"extraTracks":extra});
        let mut report = circular_optimal::solve_json(&serde_json::to_vec(&request).unwrap()).unwrap();
        let plan = &report["routing"];
        bounds(&report, plan);
        let mut ranked: Vec<_> = (0..records.len()).collect();
        ranked.sort_by_key(|&i| (std::cmp::Reverse(records[i].2), i));
        let mut links = Vec::new();
        let mut chosen = Vec::new();
        for (i, mark) in plan["returns"].as_array().unwrap().iter().enumerate() {
            let (a, b, v, pin) = records[i];
            let full = v >= min_value && ranked[..limit.min(ranked.len())].contains(&i);
            prop_assert_eq!(&mark["id"], &json!(i.to_string()));
            prop_assert_eq!(&mark["startColumn"], &json!(b / 2));
            prop_assert_eq!(&mark["endColumn"], &json!(a / 2));
            prop_assert_eq!(&mark["mode"], &json!(if full { "full" } else { "fade" }));
            let y = (a % 2 + b % 2) as u64;
            links.push(ReturnLink {
                interval: if full { b / 2..a / 2 + 1 } else { 0..0 },
                pin: (pin < 2).then_some(pin),
                cost: [v * (2 + y), v * (4 - y)],
            });
            chosen.push(if mark["side"] == "top" { 0 } else { 1 });
        }
        prop_assert_eq!(links.len(), records.len());
        prop_assert!(certified_return_prices(&links, &chosen, &report, extra));
        report["evidence"]["accessPrices"]["top"] = json!([0, 0]);
        prop_assert!(!certified_return_prices(&links, &chosen, &report, extra));
    }
}
