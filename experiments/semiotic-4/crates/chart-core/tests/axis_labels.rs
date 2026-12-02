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

#[test]
fn agrees_with_all_subsets_on_unsorted_seeded_inputs() {
    let mut seed = 0xe1f9e828672du64;
    let mut sample = |bound: u64| -> u32 {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
        ((seed >> 32) % bound) as u32
    };
    for _ in 0..512 {
        let gap = sample(3);
        let mut plans = Vec::new();
        for _ in 0..1 + sample(4) {
            let mut labels = Vec::new();
            for _ in 0..sample(10) {
                let start = sample(20) as i32 - 10;
                let mut item = label(start, start + sample(8) as i32, sample(6));
                item.required = sample(5) == 0;
                labels.push(item);
            }
            plans.push(plan(labels, sample(8)));
        }
        let request = AxisLabelRequest { gap, plans };
        let result = solve(&request);
        match exhaustive(&request) {
            None => assert_eq!(result, Err(AxisLabelError::RequiredLabelsCannotFit)),
            Some(expected) => {
                let result = result.unwrap();
                assert_eq!((result.score, result.count, result.plan), expected);
                assert!(result.selected.windows(2).all(|p| p[0] < p[1]));
                let plan = &request.plans[result.plan];
                let mut displayed = Vec::new();
                let mut weight = 0;
                for (i, &label) in plan.labels.iter().enumerate() {
                    if result.selected.contains(&i) {
                        assert!(displayed.iter().all(|&other| compatible(label, other, gap)));
                        weight += u64::from(label.weight);
                        displayed.push(label);
                    } else {
                        assert!(!label.required);
                    }
                }
                assert_eq!((displayed.len(), weight), (result.count, result.weight));
                assert_eq!(weight as i64 - i64::from(plan.penalty), result.score);
            }
        }
    }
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
