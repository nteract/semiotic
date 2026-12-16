use semiotic_chart_core::axis_labels::{
    solve, AxisLabelError, AxisLabelRequest, AxisLabelResult, LabelInterval, LabelPlan,
    MAX_LABELS_PER_PLAN, MAX_PLANS, MAX_TOTAL_LABELS,
};

fn label(start: i32, end: i32, weight: u32) -> LabelInterval {
    LabelInterval {
        start,
        end,
        weight,
        required: false,
    }
}

fn required(mut label: LabelInterval) -> LabelInterval {
    label.required = true;
    label
}

fn plan(labels: Vec<LabelInterval>, penalty: u32) -> LabelPlan {
    LabelPlan { labels, penalty }
}

#[test]
fn protects_required_endpoints_against_high_priority_competitors() {
    let plain = plan(
        vec![
            required(label(2, 7, 1)),
            label(4, 6, 9000),
            label(8, 10, 0),
            required(label(11, 12, 1)),
        ],
        0,
    );
    let request = AxisLabelRequest {
        gap: 1,
        plans: vec![plain],
    };
    assert_eq!(solve(&request).unwrap().selected, [0, 2, 3]);
}

#[test]
fn count_then_earlier_plan_break_score_ties_even_with_penalties() {
    let one = plan(vec![label(0, 10, 12)], 11);
    let two = plan(vec![label(0, 3, 1), label(4, 5, 0)], 0);
    let tied = plan(vec![label(0, 3, 2), label(4, 5, 1)], 2);
    let request = AxisLabelRequest {
        gap: 1,
        plans: vec![one, two, tied],
    };
    let expected = AxisLabelResult {
        plan: 1,
        selected: vec![0, 1],
        count: 2,
        score: 1,
        weight: 1,
    };
    assert_eq!(solve(&request).unwrap(), expected);
    let request = AxisLabelRequest {
        gap: 0,
        plans: vec![plan(Vec::new(), u32::MAX)],
    };
    assert_eq!(solve(&request).unwrap().score, -i64::from(u32::MAX));
}

#[test]
fn identical_labels_prefer_earlier_input_and_preserve_original_display_order() {
    let labels = vec![label(8, 10, 1), label(1, 4, 1), label(1, 4, 1)];
    let request = AxisLabelRequest {
        gap: 0,
        plans: vec![plan(labels, 0)],
    };
    assert_eq!(solve(&request).unwrap().selected, [0, 1]);
}

#[test]
fn skips_infeasible_plans_and_reports_an_impossible_request() {
    let pins = plan(vec![required(label(0, 5, 0)), required(label(5, 8, 0))], 0);
    let mut request = AxisLabelRequest {
        gap: 1,
        plans: vec![pins],
    };
    assert_eq!(
        solve(&request),
        Err(AxisLabelError::RequiredLabelsCannotFit)
    );
    request.plans.push(plan(vec![label(0, 8, 0)], 12));
    assert_eq!(solve(&request).unwrap().plan, 1);
    request.gap = 0;
    assert_eq!(solve(&request).unwrap().plan, 0);
}

#[test]
fn exact_clearance_including_coincident_points_and_extreme_values() {
    let labels = vec![
        label(i32::MAX, i32::MAX, u32::MAX),
        label(i32::MIN, i32::MIN, u32::MAX),
    ];
    let request = AxisLabelRequest {
        gap: u32::MAX,
        plans: vec![plan(labels, 0)],
    };
    assert_eq!(solve(&request).unwrap().weight, 2 * u64::from(u32::MAX));

    // The point at an endpoint can touch both neighboring nonzero labels.
    // A point strictly inside one of them is incompatible with it.
    let labels = vec![
        label(2, 2, 1),
        label(2, 5, 10),
        label(0, 2, 10),
        label(1, 1, 1),
        label(2, 2, 1),
    ];
    let request = AxisLabelRequest {
        gap: 0,
        plans: vec![plan(labels, 0)],
    };
    assert_eq!(solve(&request).unwrap().selected, [0, 1, 2, 4]);
}

#[test]
fn ordered_axis_and_permuted_axis_choose_the_same_weighted_labels() {
    // Both middle alternatives touch the first required label at the exact
    // gap. The earlier finish wins the tie, even if input order changes.
    let labels = [
        required(label(0, 4, 0)),
        label(3, 6, 100),
        label(5, 8, 4),
        label(5, 9, 4),
        label(10, 13, 3),
        required(label(14, 16, 0)),
    ];
    for indices in [[0, 1, 2, 3, 4, 5], [3, 1, 4, 0, 5, 2]] {
        let request = AxisLabelRequest {
            gap: 1,
            plans: vec![plan(indices.map(|i| labels[i]).to_vec(), 0)],
        };
        let result = solve(&request).unwrap();
        let mut picked: Vec<_> = result.selected.iter().map(|&i| indices[i]).collect();
        picked.sort_unstable();
        assert_eq!(picked, [0, 2, 4, 5]);
        assert_eq!(result.weight, 7);
        assert!(result.selected.windows(2).all(|p| p[0] < p[1]));
    }
}

#[test]
fn an_earlier_start_can_shrink_the_compatible_prefix() {
    // End positions alone are ordered. The last interval overlaps the first.
    let request = AxisLabelRequest {
        gap: 1,
        plans: vec![plan(
            vec![required(label(0, 3, 1)), label(4, 6, 3), label(1, 7, 100)],
            0,
        )],
    };
    assert_eq!(solve(&request).unwrap().selected, [0, 1]);
}

#[test]
fn rejects_invalid_intervals_and_size_limits() {
    let single = label(0, 0, 1);
    for plans in [
        Vec::new(),
        vec![plan(vec![], 0); MAX_PLANS + 1],
        vec![plan(vec![single; MAX_LABELS_PER_PLAN + 1], 0)],
        vec![
            plan(vec![single; MAX_LABELS_PER_PLAN], 0);
            MAX_TOTAL_LABELS / MAX_LABELS_PER_PLAN + 1
        ],
        vec![plan(vec![], 0), plan(vec![label(3, 2, 0)], 0)],
    ] {
        assert_eq!(
            solve(&AxisLabelRequest { gap: 0, plans }),
            Err(AxisLabelError::InvalidInput)
        );
    }
}

#[test]
fn handles_fifty_thousand_labels_without_precision_loss() {
    let mut labels = Vec::new();
    for i in 0..(MAX_LABELS_PER_PLAN as i32) {
        labels.push(label(i, i + 2, u32::MAX));
    }
    let result = solve(&AxisLabelRequest {
        gap: 0,
        plans: vec![plan(labels, 0)],
    })
    .unwrap();
    assert_eq!(result.count, MAX_LABELS_PER_PLAN / 2);
    assert_eq!(result.weight, u64::from(u32::MAX) * result.count as u64);
}

fn compatible(a: LabelInterval, b: LabelInterval, gap: u32) -> bool {
    let distance =
        (i64::from(b.start) - i64::from(a.end)).max(i64::from(a.start) - i64::from(b.end));
    distance >= i64::from(gap)
}

fn exhaustive(request: &AxisLabelRequest) -> Option<(i64, usize, usize)> {
    let mut best = None;
    for (plan_index, plan) in request.plans.iter().enumerate() {
        for mask in 0..(1u32 << plan.labels.len()) {
            let mut selected = Vec::new();
            let mut weight = 0;
            let mut feasible = true;
            for (index, &label) in plan.labels.iter().enumerate() {
                let keep = mask & (1 << index) != 0;
                if keep {
                    feasible &= selected
                        .iter()
                        .all(|&other| compatible(label, other, request.gap));
                    selected.push(label);
                    weight += i64::from(label.weight);
                } else {
                    feasible &= !label.required;
                }
            }
            let key = (
                weight - i64::from(plan.penalty),
                selected.len(),
                usize::MAX - plan_index,
            );
            if feasible && best.is_none_or(|previous| key > previous) {
                best = Some(key);
            }
        }
    }
    best.map(|(score, count, reversed)| (score, count, usize::MAX - reversed))
}

// Independently verify the selected witness and compare against every feasible subset.
fn certified(request: &AxisLabelRequest, result: &AxisLabelResult) -> bool {
    let Some(plan) = request.plans.get(result.plan) else {
        return false;
    };
    if !result.selected.windows(2).all(|p| p[0] < p[1])
        || result
            .selected
            .iter()
            .any(|&index| index >= plan.labels.len())
    {
        return false;
    }
    let mut displayed = Vec::new();
    let mut weight = 0;
    for (i, &label) in plan.labels.iter().enumerate() {
        if result.selected.contains(&i) {
            if !displayed
                .iter()
                .all(|&other| compatible(label, other, request.gap))
            {
                return false;
            }
            displayed.push(label);
            weight += u64::from(label.weight);
        } else if label.required {
            return false;
        }
    }
    weight == result.weight
        && displayed.len() == result.count
        && weight as i64 - i64::from(plan.penalty) == result.score
        && exhaustive(request) == Some((result.score, result.count, result.plan))
}

#[cfg(not(target_arch = "wasm32"))]
use proptest::prelude::*;
use semiotic_chart_core::layout_kernel::LayoutKernel;

#[cfg(not(target_arch = "wasm32"))]
proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn certificate_agrees_with_all_subsets(
        gap in 0u32..4,
        inputs in prop::collection::vec((
            prop::collection::vec((-10i32..11, 0i32..9, prop_oneof![0u32..9, Just(u32::MAX)], any::<bool>()), 0..=7),
            0u32..12), 1..=3),
    ) {
        let plans = inputs
            .into_iter()
            .map(|(labels, penalty)| {
                let labels = labels
                    .into_iter()
                    .map(|(start, width, weight, required)| LabelInterval {
                        start,
                        end: start + width,
                        weight,
                        required,
                    })
                    .collect();
                plan(labels, penalty)
            })
            .collect();
        let request = AxisLabelRequest { gap, plans };
        #[cfg(feature = "wire")]
        {
            let expected = solve(&request).map(|r| serde_json::to_vec(&r).unwrap());
            for bytes in [serde_json::to_vec(&request).unwrap(), serde_json::to_vec_pretty(&request).unwrap()] {
                prop_assert_eq!(semiotic_chart_core::axis_labels::solve_json(&bytes), expected.clone());
            }
        }
        match request.layout() {
            Ok((mut result, _status, _telemetry)) => {
                #[cfg(debug_assertions)]
                {
                    let offset = request
                        .plans
                        .iter()
                        .map(|plan| {
                            plan.labels
                                .iter()
                                .map(|label| i64::from(label.weight))
                                .sum::<i64>()
                        })
                        .max()
                        .unwrap();
                    let cost = ((offset - result.score) as u64).into();
                    prop_assert_eq!(_telemetry.objective_cost, Some(cost));
                    prop_assert!(_telemetry.certified_lower_bound <= cost);
                    prop_assert_eq!(_status.hard_violations, 0);
                }
                prop_assert!(certified(&request, &result));
                result.weight += 1;
                prop_assert!(!certified(&request, &result));
            }
            Err(error) => {
                prop_assert_eq!(error, AxisLabelError::RequiredLabelsCannotFit);
                prop_assert!(exhaustive(&request).is_none());
            }
        }
    }
}

#[cfg(feature = "wire")]
#[test]
fn compact_wire_matches_serde_at_integer_limits_and_on_damaged_input() {
    use semiotic_chart_core::axis_labels::solve_json;
    use semiotic_chart_core::object::Object;

    fn reference(input: &[u8]) -> Result<Vec<u8>, AxisLabelError> {
        let Object(request) = serde_json::from_slice::<Object<AxisLabelRequest>>(input)
            .map_err(|_| AxisLabelError::InvalidInput)?;
        solve(&request).map(|r| serde_json::to_vec(&r).unwrap())
    }

    let compact = br#"{"gap":4294967295,"plans":[{"penalty":0,"labels":[]},{"penalty":4294967295,"labels":[{"start":-2147483648,"end":-2147483648,"weight":4294967295},{"start":2147483647,"end":2147483647,"weight":4294967295,"required":true}]}]}"#;
    let reordered = br#"{ "plans":[{"labels":[],"penalty":0},{"labels":[{"end":-2147483648,"start":-2147483648,"weight":4294967295},{"required":true,"weight":4294967295,"end":2147483647,"start":2147483647}],"penalty":4294967295}],"g\u0061p":4294967295 }"#;
    let optional = br#"{"gap":1,"plans":[{"penalty":0,"labels":[{"start":0,"end":1,"weight":1,"required":false}]}]}"#;
    assert_eq!(solve_json(optional), reference(optional));
    let expected = reference(compact).unwrap();
    assert_eq!(solve_json(compact).unwrap(), expected);
    assert_eq!(solve_json(reordered).unwrap(), expected);
    let mixed = std::str::from_utf8(compact).unwrap().replace(
        r#"{"start":2147483647,"end":2147483647"#,
        r#"{ "end":2147483647, "st\u0061rt":2147483647"#,
    );
    assert_eq!(solve_json(mixed.as_bytes()).unwrap(), expected);

    for i in 0..compact.len() {
        assert_eq!(solve_json(&compact[..i]), reference(&compact[..i]));
        for byte in [0xff, b'0', b'9', b',', b'+', b'-', b'"'] {
            let mut input = compact.to_vec();
            input[i] = byte;
            assert_eq!(solve_json(&input), reference(&input), "byte {i} = {byte}");
        }
    }
    for number in [
        "-0",
        "01",
        "+1",
        "1e0",
        "1.0",
        "-2147483649",
        "2147483648",
        "4294967296",
    ] {
        let input = format!(
            r#"{{"gap":0,"plans":[{{"penalty":0,"labels":[{{"start":{number},"end":0,"weight":0}}]}}]}}"#
        );
        assert_eq!(
            solve_json(input.as_bytes()),
            reference(input.as_bytes()),
            "{number}"
        );
    }
    let trailing = [compact.as_slice(), b"{}"].concat();
    assert_eq!(solve_json(&trailing), Err(AxisLabelError::InvalidInput));
}

#[cfg(feature = "wire")]
#[test]
fn wire_accepts_named_records_and_rejects_ambiguous_input() {
    use semiotic_chart_core::axis_labels::solve_json;
    let expected = br#"{"plan":0,"selected":[0],"score":0,"weight":0,"count":1}"#;
    assert_eq!(
        solve_json(
            br#"{"gap":0,"plans":[{"penalty":0,"labels":[{"start":0,"end":0,"weight":0}]}]}"#
        )
        .unwrap(),
        expected
    );
    for bad in [
        r#"[0,[{"penalty":0,"labels":[]}]]"#,
        r#"{"gap":0,"plans":[[0,[]]]}"#,
        r#"{"gap":0,"plans":[{"penalty":0,"labels":[[0,0,1,false]]}]}"#,
        r#"{"gap":0,"gap":0,"plans":[]}"#,
        r#"{"gap":0.2,"plans":[]}"#,
        r#"{"gap":0,"plans":[{"penalty":0,"labels":[{"start":0,"end":0,"weight":1,"priority":true}]}]}"#,
        r#"{"gap":0,"plans":[{"penalty":0,"labels":[{"start":0,"end":0,"weight":-1}]}]}"#,
        r#"{"gap":0,"plans":[{"penalty":0,"labels":[{"start":0,"end":0,"weight":1,"required":null}]}]}"#,
    ] {
        assert_eq!(
            solve_json(bad.as_bytes()),
            Err(AxisLabelError::InvalidInput)
        );
    }
}

#[test]
fn default_numeric_ticks_preserve_endpoint_anchors_and_clearance_at_every_plot_size() {
    use semiotic_chart_core::ticks;
    let domain = Some([0.0, 2.0]);
    let values = |width, vertical| {
        ticks(domain, width, vertical, &|_| 1)
            .into_iter()
            .map(|t| t.value)
            .collect::<Vec<_>>()
    };
    // Two inward-facing single-character labels reserve 7.5px each plus 12px.
    assert_eq!(values(27.0, false), [0.0, 2.0]);
    assert_eq!(values(26.999, false), [0.0]);
    // The centered midpoint needs 8px of space on each side.
    assert_eq!(values(38.5, false), [0.0, 1.0, 2.0]);
    assert_eq!(values(38.499, false), [0.0, 2.0]);
    assert_eq!(values(40.0, true), [0.0, 1.0, 2.0]);
    assert_eq!(values(39.999, true), [0.0, 2.0]);
    assert_eq!(values(19.999, true), [0.0]);
    for vertical in [false, true] {
        assert_eq!(values(f64::MAX, vertical), [0.0, 1.0, 2.0]);
        assert_eq!(values(f64::from_bits(1), vertical), [0.0]);
        let singleton = ticks(Some([123.0, 123.0]), 1.0, vertical, &|_| 20);
        assert_eq!((singleton[0].value, singleton[0].pixel), (123.0, 0.5));
        assert!(ticks(None, 10.0, vertical, &|_| 1).is_empty());
    }
}

#[test]
fn the_midpoint_tick_reads_as_the_decimal_its_endpoints_imply() {
    use semiotic_chart_core::{project, ticks};
    let chars = |v: f64| format!("{v}").len();
    for (lo, hi, expected) in [
        // The computed centres are 3.4499999999999997, 0.09999999999999987,
        // 0.6000000000000001, 1.6500000000000001 and 0.10000000000000053.
        (1.1, 5.8, 3.45),
        (-1.3, 1.5, 0.1),
        (0.3, 0.9, 0.6),
        (1.1, 2.2, 1.65),
        (-5.7, 5.9, 0.1),
        // Centres that are already the short decimal are left alone.
        (0.0, 2.0, 1.0),
        (100.1, 200.4, 150.25),
        (0.001, 0.0025, 0.00175),
        (1e20, 2e20, 1.5e20),
        (1e-7, 3e-7, 2e-7),
    ] {
        for vertical in [false, true] {
            let all = ticks(Some([lo, hi]), 640.0, vertical, &chars);
            let values: Vec<_> = all.iter().map(|t| t.value).collect();
            assert_eq!(values, [lo, expected, hi], "{lo}..{hi}");
            // The label moves by at most a rounding error. The mark does not.
            let (from, to) = if vertical { (hi, lo) } else { (lo, hi) };
            let centre = lo + (hi - lo) / 2.0;
            assert_eq!(all[1].pixel, project(centre, from, to, 640.0));
        }
    }
    // Neighbouring doubles have no decimal between them to prefer, and an
    // unbounded tolerance settles nothing.
    let tight = ticks(Some([1.0, 1.0000000000000004]), 640.0, false, &|_| 1);
    assert_eq!(tight[1].value, 1.0000000000000002);
    let wide = ticks(Some([-f64::MAX, f64::MAX]), 640.0, false, &|_| 1);
    assert_eq!(wide[1].value, 0.0);
}
