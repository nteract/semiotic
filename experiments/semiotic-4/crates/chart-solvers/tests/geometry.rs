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
fn a_plain_gauge_leaves_the_full_semicircle_to_the_geometry_caller() {
    let mut data = json!({"rows":[{"id":"level","value":2.5}],"domain":[-5,5]});
    let bare = scene("gauge", data.clone());
    assert!(bare.get("gauge").is_none());
    assert_eq!(bare["marks"][0]["center"], json!([120., 160.]));
    assert_eq!(bare["marks"][0]["outer"], 120.);
    assert_eq!(bare["marks"][1]["end"], std::f64::consts::PI * 1.75);
    data["showNeedle"] = json!(true);
    let dial = scene("gauge", data);
    assert!(dial["gauge"]["needle"].as_f64().unwrap() > 0.);
    assert!(dial["gauge"]["valueY"].as_f64().unwrap() < 160.);
    assert_eq!(bare["marks"][1]["end"], dial["marks"][1]["end"]);
}

#[test]
fn gauge_uses_one_scale_for_readings_ticks_and_reference_needles() {
    for sweep in [180., 240., 360.] {
        for value in [-40., 0., 40.] {
            let data = json!({"rows":[{"id":"temp","value":value}], "domain":[-40,40],
                "sweep":sweep, "arcWidth":0.25, "centerLabel":"Temperature",
                "annotations":[{"type":"needle","value":value,"label":"Reference"},
                               {"value":0,"label":"Freezing"}]});
            let result = scene("gauge", data);
            let measured = &result["marks"][1];
            let x = measured["center"][0].as_f64().unwrap();
            let y = measured["center"][1].as_f64().unwrap();
            let outer = measured["outer"].as_f64().unwrap();
            assert!((measured["inner"].as_f64().unwrap() - outer * 0.75).abs() < 1e-9);
            let angle = (270.0_f64 + sweep * value / 80.).to_radians();
            assert!((angle - measured["end"].as_f64().unwrap()).abs() < 1e-9);
            let layout = &result["gauge"];
            assert!(layout["valueY"].as_f64().unwrap() > y + layout["hub"].as_f64().unwrap());
            let guides = &layout["annotations"];
            assert_eq!(guides[0]["from"], measured["center"]);
            assert!(
                (guides[0]["to"][0].as_f64().unwrap() - x - outer * 1.06 * angle.cos()).abs()
                    < 1e-9
            );
            assert!(
                (guides[0]["to"][1].as_f64().unwrap() - y - outer * 1.06 * angle.sin()).abs()
                    < 1e-9
            );
            assert!((guides[1]["at"][0].as_f64().unwrap() - x).abs() < 1e-9);
            for note in guides.as_array().unwrap() {
                assert!((0.0..240.).contains(&note["at"][0].as_f64().unwrap()));
                assert!((0.0..160.).contains(&note["at"][1].as_f64().unwrap()));
            }
        }
    }
}

#[test]
fn invalid_gauge_options_are_rejected_before_drawing() {
    for (key, bad) in [
        ("sweep", json!(0)),
        ("sweep", json!(361)),
        ("arcWidth", json!(1)),
        ("cornerRadius", json!(-1)),
        ("needleColor", json!("url(#other)")),
        ("annotations", json!([{"value":101,"label":"Over"}])),
        (
            "annotations",
            json!([{"value":5,"label":"Bad","color":"blue"}]),
        ),
        (
            "annotations",
            json!([{"value":25,"type":"other","label":"Bad"}]),
        ),
        ("annotations", json!([{"value":25,"label":""}])),
    ] {
        let mut data = json!({"rows":[{"id":"a","value":30}]});
        data[key] = bad;
        assert!(solve(&request("gauge", data)).is_err(), "{key}");
    }
}

#[test]
fn sparse_box_whiskers_never_turn_inside_the_box() {
    for sign in [-1, 1] {
        let samples: Vec<_> = [20, 26, 28, 80]
            .into_iter()
            .map(|v| json!({"id":v.to_string(),"value":v * sign}))
            .collect();
        let result = scene("box", json!({"groups":[{"id":"A","samples":samples}]}));
        let marks = &result["marks"];
        let top = marks[1]["y"].as_f64().unwrap();
        let bottom = top + marks[1]["height"].as_f64().unwrap();
        let low = marks[2]["points"][0][1].as_f64().unwrap();
        let high = marks[3]["points"][0][1].as_f64().unwrap();
        assert!(high <= top + 1e-9 && low >= bottom - 1e-9);
        assert_eq!(marks[5]["role"], "outlier");
    }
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
fn an_edge_on_the_date_line_has_no_twin_in_the_next_world() {
    let boxed = |west: i32, east: i32| {
        json!([[[west, 10], [east, 10], [east, 60], [west, 60], [west, 10]]])
    };
    for (rings, pieces) in [
        (boxed(100, 180), 1),
        (boxed(-180, -100), 1),
        (boxed(170, -170), 2),
        // An edge takes the short way, so a band around the world names places on its way.
        (
            json!([[
                [-180, 10],
                [-90, 10],
                [0, 10],
                [90, 10],
                [180, 10],
                [180, 60],
                [90, 60],
                [0, 60],
                [-90, 60],
                [-180, 60],
                [-180, 10]
            ]]),
            1,
        ),
    ] {
        let s = scene("choropleth", json!([{"id":"edge","value":1,"rings":rings}]));
        let marks = s["marks"].as_array().unwrap();
        assert_eq!(marks.len(), pieces, "{rings}");
        for mark in marks {
            let xs: Vec<f64> = mark["rings"][0]
                .as_array()
                .unwrap()
                .iter()
                .map(|p| p[0].as_f64().unwrap())
                .collect();
            let width = xs.iter().cloned().fold(f64::MIN, f64::max)
                - xs.iter().cloned().fold(f64::MAX, f64::min);
            assert!(width > 1., "{rings}");
        }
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

#[test]
fn projected_distributions_preserve_bounds_identities_and_empty_bands() {
    let groups = json!([{"id":"A","samples":[{"id":"low","value":-1},{"id":"high","value":1}]},
        {"id":"empty","samples":[]}]);
    for chart in ["dot", "swarm", "box", "violin"] {
        let mut data = json!({"groups":groups,"valueExtent":[-2,2],"orientation":"horizontal"});
        let across = scene(chart, data.clone());
        let marks = across["marks"].as_array().unwrap();
        assert!(marks.iter().all(|m| m["key"][0] == "A"));
        assert_eq!(across["scales"][0]["domain"], json!([-2., 2.]));
        if chart == "dot" || chart == "swarm" {
            assert_eq!(marks[0]["x"], 61.5);
            assert_eq!(marks[0]["y"], 40.);
            assert_eq!(marks[1]["x"], 178.5);
        }
        data["orientation"] = json!("radial");
        let polar = scene(chart, data.clone());
        assert_eq!(polar["marks"].as_array().unwrap().len(), marks.len());
        for (i, m) in marks.iter().enumerate() {
            assert_eq!(polar["marks"][i]["key"], m["key"]);
            assert_eq!(polar["marks"][i]["role"], m["role"]);
        }
        if chart == "box" {
            assert_eq!(polar["marks"][1]["shape"], "sector");
            assert_eq!(polar["marks"][1]["inner"], 42.5);
            assert_eq!(polar["marks"][1]["outer"], 57.5);
        }
        data["groups"] = json!([]);
        assert_eq!(scene(chart, data.clone())["scales"], polar["scales"]);
        data["groups"] = groups.clone();
        for bad in [
            json!([0, 1]),
            json!([2, 2]),
            json!([2, 0]),
            json!([-1e110, 1]),
        ] {
            data["valueExtent"] = bad;
            assert!(solve(&request(chart, data.clone())).is_err());
        }
    }
}

#[test]
fn wide_radial_violin_closes_along_both_value_arcs() {
    let samples = json!([{"id":"lo","value":0},{"id":"hi","value":10}]);
    for bins in [2, 64, 128] {
        let data = json!({"groups":[{"id":"A","samples":samples}],"orientation":"radial",
            "bins":bins,"bandwidth":100});
        let violin = scene("violin", data);
        let points = violin["marks"][0]["points"].as_array().unwrap();
        // Both bounds of the filled distribution should cross the upward
        // category ray at their respective radii, leaving the center empty.
        let mut crossings = Vec::new();
        for (a, b) in points.iter().zip(points.iter().cycle().skip(1)) {
            let (x, y) = (a[0].as_f64().unwrap(), a[1].as_f64().unwrap());
            let (u, v) = (b[0].as_f64().unwrap(), b[1].as_f64().unwrap());
            if (x < 120.) != (u < 120.) {
                let radius = 80. - (y + (120. - x) / (u - x) * (v - y));
                if radius > 0. {
                    crossings.push(radius);
                }
            }
        }
        crossings.sort_by(f64::total_cmp);
        assert_eq!(crossings.len(), 2);
        assert!((crossings[0] - 20.).abs() < 0.05);
        assert!((crossings[1] - 80.).abs() < 0.05);
    }
}

#[test]
fn radial_swarm_cannot_collide_across_the_seam() {
    let groups:Vec<Value>=(0..4).map(|i|json!({"id":i.to_string(),"samples":[
        {"id":"a","value":0},{"id":"b","value":0},{"id":"c","value":0},{"id":"d","value":0.01}
    ]})).collect();
    let data = json!({"groups":groups,"orientation":"radial","valueExtent":[0,1],"radius":2});
    let swarm = scene("swarm", data);
    let points: Vec<_> = swarm["marks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| (m["x"].as_f64().unwrap(), m["y"].as_f64().unwrap()))
        .collect();
    assert_eq!(points.len(), 16);
    for (i, &(x, y)) in points.iter().enumerate() {
        let r = if i % 4 == 3 { 22.56 } else { 22. };
        assert!(((x - 120.).hypot(y - 80.) - r).abs() < 1e-8);
        assert!(points[..i]
            .iter()
            .all(|&(a, b)| (a - x).hypot(b - y) >= 4. - 1e-8));
    }
}

#[test]
fn violin_ranks_and_outlier_options_stay_local_to_their_chart() {
    let samples: Vec<_> = [1, 2, 3, 4, 80]
        .iter()
        .map(|n| json!({"id":n.to_string(),"value":n}))
        .collect();
    let mut data = json!({"groups":[{"id":"A","samples":samples}],"bins":25,"showIQR":true});
    let result = scene("violin", data.clone());
    assert_eq!(result["marks"][0]["points"].as_array().unwrap().len(), 52);
    assert_eq!(result["marks"][1]["role"], "quartiles");
    assert_eq!(result["marks"][2]["role"], "median");
    assert!(solve(&request("box", data.clone())).is_err());
    for bins in [0, 1, 129] {
        data["bins"] = json!(bins);
        assert!(solve(&request("violin", data.clone())).is_err());
    }
    let mut data = json!({"groups":[{"id":"A","samples":samples}],"outlierRadius":7.});
    assert_eq!(scene("box", data.clone())["marks"][5]["radius"], 7.);
    assert!(solve(&request("dot", data.clone())).is_err());
    data["showOutliers"] = json!(false);
    let hidden = scene("box", data);
    assert_eq!(hidden["marks"].as_array().unwrap().len(), 5);
    assert_eq!(hidden["scales"][0]["domain"], json!([1., 80.]));
}

#[test]
fn ridges_share_a_density_scale_and_stay_inside_the_plot() {
    let group = |id: &str, values: &[f64]| {
        let samples: Vec<_> = values
            .iter()
            .enumerate()
            .map(|(i, v)| json!({"id":i.to_string(),"value":v}))
            .collect();
        json!({"id":id,"samples":samples})
    };
    let wide: Vec<f64> = (0..40).map(f64::from).collect();
    let narrow: Vec<f64> = (0..40).map(|n| 10. + f64::from(n) / 4.).collect();
    let mut data = json!({"orientation":"horizontal","ridge":1.5,"bandwidth":1.,"groups":[
        group("wide", &wide), group("narrow", &narrow), group("none", &[]), group("same", &[7., 7.])]});
    let area = |mark: &Value| {
        let points: Vec<_> = mark["points"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| [p[0].as_f64().unwrap(), p[1].as_f64().unwrap()])
            .collect();
        let foot = points[0][1];
        assert_eq!(points.last().unwrap()[1], foot);
        assert!(points.iter().all(|p| p[1] >= -1e-9 && p[1] <= foot));
        let top = points.iter().map(|p| p[1]).fold(foot, f64::min);
        let area: f64 = points
            .windows(2)
            .map(|w| (w[1][0] - w[0][0]) * (2. * foot - w[0][1] - w[1][1]) / 2.)
            .sum();
        (area, foot, foot - top)
    };
    let result = scene("violin", data.clone());
    let marks = result["marks"].as_array().unwrap();
    assert_eq!(marks.len(), 3, "an empty group draws nothing");
    let (a, b) = (area(&marks[0]), area(&marks[1]));
    // Both hold 40 samples smoothed alike, so what lies between their extremes
    // covers nearly the same area whatever the spread.
    assert!((a.0 / b.0 - 1.).abs() < 0.12, "{} against {}", a.0, b.0);
    // The narrow group is about four times as dense and stands that much taller.
    assert!((3.0..4.5).contains(&(b.2 / a.2)), "{} over {}", b.2, a.2);
    // The first ridge has the same room above it as the tallest one takes.
    let band = result["height"].as_f64().unwrap() / 4.65;
    assert!((a.1 - 1.5 * band).abs() < 1e-9 && (b.1 - 2.5 * band).abs() < 1e-9);
    assert!(
        (b.2 - 1.5 * band).abs() < 1e-9,
        "the tallest covers the bands asked for"
    );
    assert_eq!(
        marks[2]["closed"], false,
        "equal readings have no width to share"
    );
    // Order changes neither the scale nor how far the tallest may reach.
    data["groups"] = json!([group("narrow", &narrow), group("wide", &wide)]);
    let result = scene("violin", data.clone());
    let marks = result["marks"].as_array().unwrap();
    let (a, b) = (area(&marks[0]), area(&marks[1]));
    assert!(
        (a.2 - a.1).abs() < 1e-9,
        "the tallest reaches the top and no further"
    );
    assert!((3.0..4.5).contains(&(a.2 / b.2)));
    data["showIQR"] = json!(true);
    let ranked = scene("violin", data.clone());
    let foot =
        ranked["marks"][1]["y"].as_f64().unwrap() + ranked["marks"][1]["height"].as_f64().unwrap();
    assert!((foot - a.1).abs() < 1e-9, "quartiles stand on the baseline");
    for bad in [json!(0), json!(-1), json!(8.5), json!("tall")] {
        data["ridge"] = bad;
        assert!(solve(&request("violin", data.clone())).is_err());
    }
    data["ridge"] = json!(2);
    assert!(solve(&request("violin", data.clone())).is_ok());
    for (chart, orientation) in [
        ("violin", "vertical"),
        ("violin", "radial"),
        ("dot", "horizontal"),
    ] {
        let mut other = data.clone();
        other["orientation"] = json!(orientation);
        other.as_object_mut().unwrap().remove("showIQR");
        other.as_object_mut().unwrap().remove("bandwidth");
        assert!(
            solve(&request(chart, other)).is_err(),
            "{chart} {orientation}"
        );
    }
}

#[test]
fn a_category_never_moves_a_point_and_is_given_on_every_row_or_on_none() {
    for (chart, plain) in [
        (
            "bubble",
            json!({"rows":[{"id":"a","x":0,"y":1,"size":1},{"id":"b","x":2,"y":3,"size":4}]}),
        ),
        (
            "quadrant",
            json!({"rows":[{"id":"a","x":-1,"y":1},{"id":"b","x":2,"y":3}]}),
        ),
        (
            "scatterplot-matrix",
            json!({"series":["x","y"],"rows":[{"id":"a","values":[0,1]},{"id":"b","values":[2,3]}]}),
        ),
    ] {
        let mut named = plain.clone();
        named["rows"][0]["category"] = "East".into();
        assert!(
            solve(&request(chart, named.clone())).is_err(),
            "{chart} mixed"
        );
        named["rows"][1]["category"] = "West".into();
        assert_eq!(scene(chart, named.clone()), scene(chart, plain));
        named["rows"][1]["category"] = "".into();
        assert!(solve(&request(chart, named)).is_err(), "{chart} empty");
    }
    let many: Vec<_> = (0..33)
        .map(|i| json!({"id":i.to_string(),"x":i,"y":i,"category":i.to_string()}))
        .collect();
    let refusal = solve(&request("quadrant", json!({"rows":many})));
    assert_eq!(refusal.err().map(|e| e.refusal()), Some(Refusal::Limit));
    for chart in ["area", "grouped-bar"] {
        let data = json!({"series":["s"],"rows":[{"id":"a","values":[1],"category":"East"}]});
        assert!(solve(&request(chart, data)).is_err(), "{chart}");
    }
}
#[test]
fn region_names_and_center_lines_belong_to_the_quadrant_chart() {
    let rows = json!([{"id":"a","x":1,"y":1}]);
    let named = json!({"rows":rows,"quadrants":{"topLeft":"Watch"},"centerLines":true});
    assert_eq!(
        scene("quadrant", named),
        scene("quadrant", json!({"rows":rows}))
    );
    for quadrants in [
        json!({"topLeft":" "}),
        json!({"middle":"A"}),
        json!({"topLeft":3}),
    ] {
        assert!(solve(&request(
            "quadrant",
            json!({"rows":rows,"quadrants":quadrants})
        ))
        .is_err());
    }
    let bubble = json!([{"id":"a","x":1,"y":1,"size":1}]);
    for (key, value) in [
        ("quadrants", json!({"topLeft":"A"})),
        ("centerLines", json!(false)),
    ] {
        let mut data = json!({"rows":bubble});
        data[key] = value;
        assert!(solve(&request("bubble", data)).is_err(), "{key}");
    }
}
#[test]
fn rows_without_an_open_and_a_close_are_ranges() {
    let s = scene(
        "candlestick",
        json!([{"id":"b","x":1,"high":4,"low":0},{"id":"a","x":0,"high":2,"low":2}]),
    );
    assert_eq!(
        s["marks"],
        json!([
            {"role":"range","key":["a"],"shape":"path","points":[[60.,80.],[60.,80.]],"closed":false},
            {"role":"range","key":["b"],"shape":"path","points":[[180.,160.],[180.,0.]],"closed":false}
        ])
    );
    for data in [
        json!([{"id":"a","x":0,"high":2,"low":1,"open":1}]),
        json!([{"id":"a","x":0,"high":2,"low":1},{"id":"b","x":1,"open":1,"close":2,"high":2,"low":1}]),
        json!([{"id":"a","x":0,"high":1,"low":2}]),
    ] {
        assert!(solve(&request("candlestick", data)).is_err());
    }
}
