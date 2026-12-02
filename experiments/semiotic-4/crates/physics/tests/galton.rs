use semiotic4_physics::{charts, galton};
use serde_json::{json, Value};

#[test]
fn known_seed_replays_each_turn_and_compiles_into_ordinary_galton_source() {
    let source = include_bytes!("../../../fixtures/physics/galton-sample.json");
    let result = galton::sample_json(source).unwrap();
    assert_eq!(result["threshold"], 2_684_354_560_u64);
    assert_eq!(result["balls"][0]["turns"], json!([true, true, true, true]));
    assert_eq!(
        result["balls"][1]["turns"],
        json!([false, true, true, true])
    );
    assert_eq!(
        result["balls"][2]["turns"],
        json!([true, true, true, false])
    );
    assert_eq!(
        result["balls"][3]["turns"],
        json!([true, false, false, true])
    );
    assert_eq!(result["balls"][0]["bin"], 4);
    assert_eq!(result["balls"][3]["side"], "center");
    let canonical = charts::compile_json(result["source"].to_string().as_bytes()).unwrap();
    assert_eq!(canonical["bodies"].as_array().unwrap().len(), 4);
    for p in [0.0, 1.0] {
        let r = galton::sample_json(
            json!({"version":1,"bins":3,"branchProbability":p})
                .to_string()
                .as_bytes(),
        )
        .unwrap();
        assert_eq!(r["pegRows"], 2);
        assert_eq!(r["count"], 64);
        assert_eq!(r["balls"][0]["pathRights"], if p == 0.0 { 0 } else { 2 });
    }
    for (k, v) in [
        ("seed", json!(-1)),
        ("pegRows", Value::Null),
        ("pegRows", json!(0)),
        ("count", json!(65)),
        ("bins", json!(9)),
        ("branchProbability", json!(1.01)),
        ("budget", json!(0)),
    ] {
        let mut r = json!({"version":1,"bins":4});
        r[k] = v;
        assert!(
            galton::sample_json(r.to_string().as_bytes()).is_err(),
            "{k}"
        );
    }
}
