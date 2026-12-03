use semiotic4_static::annotation_placement::solve_json;
use serde_json::{json, Value};

fn rect(x: i32, y: i32, width: i32, height: i32) -> Value {
    json!({ "x":x, "y":y, "width":width, "height":height })
}

fn label(id: &str, x: i32, y: i32) -> Value {
    json!({ "id":id, "x":x, "y":y, "width":12, "height":8 })
}

fn request() -> Value {
    json!({"bounds":rect(0,0,100,100), "obstacles":[], "labels":[label("alarm",50,50)]})
}

fn solve(req: &Value) -> Value {
    let bytes = solve_json(&serde_json::to_vec(req).unwrap()).unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

#[test]
fn retained_label_moves_on_occlusion_and_stays_on_equally_clear_updates() {
    let mut req = request();
    let initial = solve(&req);
    assert_eq!(initial["placements"][0]["slot"], "ne");
    assert_eq!(initial["placements"][0]["rect"], rect(54, 38, 12, 8));
    assert_eq!(initial["work"]["candidates"], 1);
    req["labels"][0]["previous"] = json!("ne");
    req["obstacles"] = json!([rect(56, 40, 3, 3)]);
    let pushed = solve(&req);
    assert_eq!(pushed["placements"][0]["slot"], "nw");
    assert_eq!(pushed["placements"][0]["score"], json!([0, 0, 0, 1, 1]));
    assert_eq!(pushed["work"]["candidates"], 8);
    req["labels"][0]["previous"] = json!("nw");
    req["obstacles"] = json!([]);
    let stable = solve(&req);
    assert_eq!(stable["placements"][0]["slot"], "nw");
    assert_eq!(stable["work"]["candidates"], 1);
    req["audit"] = json!(true);
    let audit = solve(&req);
    assert_eq!(audit["placements"][0]["slot"], "nw");
    assert_eq!(audit["work"]["candidates"], 8);
}

#[test]
fn data_overlap_budget_keeps_the_slot_until_accumulated_area_exceeds_it() {
    let mut req = request();
    req["labels"][0]["previous"] = json!("ne");
    req["labels"][0]["allowedDataOverlap"] = json!(6);
    for (width, expected) in [(2, 4), (3, 6)] {
        req["obstacles"] = json!([rect(54, 38, width, 2)]);
        let out = solve(&req);
        assert_eq!(out["placements"][0]["slot"], "ne");
        assert_eq!(out["placements"][0]["dataOverlap"], expected);
        assert_eq!(out["placements"][0]["score"], json!([0, 0, 0, 0, 0]));
        assert_eq!(out["work"]["candidates"], 1);
    }
    req["audit"] = json!(true);
    req["obstacles"] = json!([rect(54, 38, 3, 2), rect(57, 38, 1, 1)]);
    let moved = solve(&req);
    assert_eq!(moved["placements"][0]["slot"], "nw");
    assert_eq!(moved["placements"][0]["dataOverlap"], 0);
    assert_eq!(moved["placements"][0]["candidates"][0]["dataOverlap"], 7);
    assert_eq!(moved["placements"][0]["candidates"][0]["score"][2], 1);
    for invalid in [json!(-1), json!(0.25), json!(9_007_199_254_740_992u64)] {
        req["labels"][0]["allowedDataOverlap"] = invalid;
        assert!(solve_json(&serde_json::to_vec(&req).unwrap()).is_err());
    }
}

#[test]
fn early_exit_and_exhaustive_selection_agree_for_every_previous_and_preferred_slot() {
    let options = ["ne", "nw", "se", "sw", "e", "w", "n", "s"];
    for previous in options.into_iter().map(Some).chain([None]) {
        for preferred in options.into_iter().map(Some).chain([None]) {
            let mut req = request();
            req["labels"][0]["previous"] = json!(previous);
            req["labels"][0]["preferred"] = json!(preferred);
            for obstacles in [json!([]), json!([rect(53, 43, 6, 7), rect(38, 54, 9, 6)])] {
                req["obstacles"] = obstacles;
                req["audit"] = json!(false);
                let fast = solve(&req);
                req["audit"] = json!(true);
                let full = solve(&req);
                let scored = full["placements"][0]["candidates"].as_array().unwrap();
                let best = scored
                    .iter()
                    .min_by_key(|c| serde_json::from_value::<[u64; 5]>(c["score"].clone()).unwrap())
                    .unwrap();
                assert_eq!(fast["placements"][0]["slot"], best["slot"]);
                assert_eq!(fast["placements"][0]["score"], best["score"]);
            }
        }
    }
}

#[test]
fn priority_owns_the_clear_slot_and_author_preference_breaks_remaining_ties() {
    let mut req = request();
    let mut important = label("z", 50, 50);
    important["priority"] = json!(0.25);
    important["preferred"] = json!("sw");
    let mut secondary = label("a", 50, 50);
    secondary["preferred"] = json!("sw");
    req["labels"] = json!([secondary, important]);
    req["audit"] = json!(true);
    let result = solve(&req);
    let placed = result["placements"].as_array().unwrap();
    assert_eq!(placed[0]["id"], "z");
    assert_eq!(placed[0]["slot"], "sw");
    assert_eq!(placed[1]["id"], "a");
    assert_eq!(placed[1]["slot"], "ne");
    assert_eq!(placed[1]["candidates"][3]["score"], json!([0, 96, 0, 0, 0]));
    req["labels"].as_array_mut().unwrap().reverse();
    assert_eq!(solve(&req), result);
    req["labels"][0]["priority"] = json!(0.0);
    req["labels"][1]["priority"] = json!(-0.0);
    assert_eq!(solve(&req)["placements"][0]["id"], "a");
}

#[test]
fn pinned_captions_occupy_label_space_even_when_covering_data_is_allowed() {
    let mut req = request();
    req["labels"][0]["previous"] = json!("ne");
    req["labels"][0]["allowedDataOverlap"] = json!(100);
    req["obstacles"] = json!([rect(54, 38, 4, 5)]);
    let original = solve(&req);
    assert_eq!(original["placements"][0]["slot"], "ne");
    req["reservedLabels"] = req["obstacles"].clone();
    req["audit"] = json!(true);
    let next = solve(&req);
    assert_eq!(
        next["placements"][0]["candidates"][0]["score"],
        json!([0, 20, 0, 0, 0])
    );
    assert_eq!(next["placements"][0]["slot"], "nw");
}

fn covers(rect: &Value, x: i64, y: i64) -> bool {
    let x0 = rect["x"].as_i64().unwrap();
    let y0 = rect["y"].as_i64().unwrap();
    x >= x0
        && y >= y0
        && x < x0 + rect["width"].as_i64().unwrap()
        && y < y0 + rect["height"].as_i64().unwrap()
}

#[test]
fn all_indexed_area_scores_match_an_independent_pixel_oracle() {
    let mut req = request();
    req["audit"] = json!(true);
    req["bounds"] = rect(0, 0, 48, 40);
    req["labels"] = json!([label("a", 3, 6), label("b", 19, 11), label("c", 29, 24)]);
    req["labels"][1]["allowedDataOverlap"] = json!(3);
    let mut marks: Vec<_> = (0..140)
        .map(|i| rect((i * 31) % 53 - 6, (i * 17) % 47 - 5, i % 9, i % 11))
        .collect();
    marks.extend([rect(0, 0, 5, 5), rect(0, 0, 5, 5), rect(18, 12, 0, 6)]);
    req["obstacles"] = json!(marks);
    let out = solve(&req);
    assert!(out["work"]["dataNodeVisits"].as_u64().unwrap() > 0);
    let placed = out["placements"].as_array().unwrap();
    for (i, p) in placed.iter().enumerate() {
        let candidates = p["candidates"].as_array().unwrap();
        assert_eq!(candidates.len(), 8);
        let mut min = None;
        for (rank, c) in candidates.iter().enumerate() {
            let r = &c["rect"];
            let (left, top) = (r["x"].as_i64().unwrap(), r["y"].as_i64().unwrap());
            let mut score = [0u64, 0, 0, 0, rank as u64];
            for x in left..left + r["width"].as_i64().unwrap() {
                for y in top..top + r["height"].as_i64().unwrap() {
                    score[0] += u64::from(!covers(&req["bounds"], x, y));
                    score[1] += placed[..i]
                        .iter()
                        .filter(|p| covers(&p["rect"], x, y))
                        .count() as u64;
                    score[2] += marks.iter().filter(|m| covers(m, x, y)).count() as u64;
                }
            }
            assert_eq!(c["dataOverlap"], score[2]);
            score[2] = score[2]
                .saturating_sub(req["labels"][i]["allowedDataOverlap"].as_u64().unwrap_or(0));
            assert_eq!(c["score"], json!(score));
            if min.is_none_or(|previous| score < previous) {
                min = Some(score);
            }
        }
        assert_eq!(p["score"], json!(min.unwrap()));
    }
}

#[test]
fn prunes_distant_obstacles_and_counts_contained_subtrees_in_bulk() {
    let mut req = request();
    req["labels"] = json!([label("a", 50, 50), label("b", 50, 50)]);
    let mut marks = vec![rect(55, 39, 1, 1); 1024];
    marks.extend(vec![rect(900, 900, 1, 1); 1024]);
    req["obstacles"] = json!(marks);
    req["audit"] = json!(true);
    let out = solve(&req);
    assert_eq!(out["placements"][0]["candidates"][0]["score"][2], 1024);
    assert_eq!(out["work"]["indexedObstacles"], 1024);
    assert_eq!(out["work"]["dataNodeVisits"], 16);
    assert_eq!(out["work"]["dataRectTests"], 0);
}

#[test]
fn rejects_ambiguous_geometry_and_ids_before_layout() {
    fn error(req: &Value) -> &'static str {
        solve_json(&serde_json::to_vec(req).unwrap()).unwrap_err()
    }
    let mut req = request();
    req["labels"] = json!([label("x", 10, 10), label("x", 20, 20)]);
    assert_eq!(error(&req), "invalidAnnotationId");
    req["labels"] = json!([]);
    req["obstacles"] = json!([rect(0, 0, -5, 2)]);
    assert_eq!(error(&req), "invalidAnnotationGeometry");
    req["obstacles"] = json!([[0, 0, 1, 1]]);
    assert_eq!(error(&req), "invalidInput");
    req["obstacles"] = json!([]);
    req["gap"] = json!(131073);
    assert_eq!(error(&req), "invalidAnnotationGeometry");
    req["gap"] = json!(4);
    assert_eq!(solve(&req)["placements"], json!([]));
    req["labels"] = json!(vec![label("x", 0, 0); 513]);
    assert_eq!(error(&req), "annotationLimit");
}
