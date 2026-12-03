//! Select labels for a single straight axis from measured one-dimensional intervals.
//! Each plan supplies one complete presentation choice, such as a format and angle.
//! Coordinates and the required gap share the caller's fixed-point unit.

use crate::layout_kernel::{finish, LayoutKernel, LayoutResult};

pub const MAX_INPUT_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_PLANS: usize = 64;
pub const MAX_LABELS_PER_PLAN: usize = 50_000;
pub const MAX_TOTAL_LABELS: usize = 65_536;

#[derive(Clone, Copy, Debug)]
#[cfg_attr(
    feature = "wire",
    derive(serde::Serialize, serde::Deserialize),
    serde(deny_unknown_fields)
)]
pub struct LabelInterval {
    pub start: i32,
    pub end: i32,
    pub weight: u32,
    #[cfg_attr(feature = "wire", serde(default))]
    pub required: bool,
}

#[derive(Clone, Debug)]
#[cfg_attr(
    feature = "wire",
    derive(serde::Serialize, serde::Deserialize),
    serde(deny_unknown_fields)
)]
pub struct LabelPlan {
    pub penalty: u32,
    #[cfg_attr(feature = "wire", serde(deserialize_with = "crate::object::objects"))]
    pub labels: Vec<LabelInterval>,
}

#[derive(Clone, Debug)]
#[cfg_attr(
    feature = "wire",
    derive(serde::Serialize, serde::Deserialize),
    serde(deny_unknown_fields)
)]
pub struct AxisLabelRequest {
    pub gap: u32,
    #[cfg_attr(feature = "wire", serde(deserialize_with = "crate::object::objects"))]
    pub plans: Vec<LabelPlan>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
#[cfg_attr(feature = "wire", derive(serde::Serialize))]
pub struct AxisLabelResult {
    /// Index in the supplied plan order.
    pub plan: usize,
    /// Indices in this plan, returned in original input order.
    pub selected: Vec<usize>,
    /// Total retained weight less this plan's penalty. Can be negative.
    pub score: i64,
    pub weight: u64,
    pub count: usize,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum AxisLabelError {
    InvalidInput,
    RequiredLabelsCannotFit,
}

impl AxisLabelError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::InvalidInput => "invalidInput",
            Self::RequiredLabelsCannotFit => "requiredLabelsCannotFit",
        }
    }
}

impl std::fmt::Display for AxisLabelError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.code())
    }
}

impl std::error::Error for AxisLabelError {}

#[cfg(feature = "wire")]
pub fn solve_json(input: &[u8]) -> Result<Vec<u8>, AxisLabelError> {
    if input.len() > MAX_INPUT_BYTES {
        return Err(AxisLabelError::InvalidInput);
    }
    let crate::object::Object(request) =
        serde_json::from_slice(input).map_err(|_| AxisLabelError::InvalidInput)?;
    let result = solve(&request)?;
    Ok(serde_json::to_vec(&result).expect("integer axis-label result is serializable"))
}

fn precedes(left: LabelInterval, right: LabelInterval, gap: u32) -> bool {
    i64::from(left.end) + i64::from(gap) <= i64::from(right.start)
}

// Field order defines the lexicographic objective within a plan. A feasible
// solution with all mandatory labels always beats a solution that misses one.
#[derive(Clone, Copy, Debug, Default, Eq, Ord, PartialEq, PartialOrd)]
struct Prefix {
    required: usize,
    weight: u64,
    count: usize,
}

impl Prefix {
    fn with(self, label: LabelInterval) -> Self {
        Self {
            required: self.required + usize::from(label.required),
            weight: self.weight + u64::from(label.weight),
            count: self.count + 1,
        }
    }
}

fn select(plan: &LabelPlan, gap: u32) -> Option<(u64, Vec<usize>)> {
    let labels = &plan.labels;
    // Common case for sparse scales, including vertical and reversed axes.
    // All weights are nonnegative and a tie favors retaining more labels.
    if labels
        .windows(2)
        .all(|pair| precedes(pair[0], pair[1], gap))
        || labels
            .windows(2)
            .all(|pair| precedes(pair[1], pair[0], gap))
    {
        let weight = labels.iter().map(|label| u64::from(label.weight)).sum();
        return Some((weight, (0..labels.len()).collect()));
    }

    let mut order: Vec<_> = (0..labels.len()).collect();
    order.sort_unstable_by_key(|&index| (labels[index].end, labels[index].start, index));
    let required = labels.iter().filter(|label| label.required).count();
    if required == 0 && labels.iter().all(|label| label.weight == labels[0].weight) {
        // Earliest finish leaves the largest compatible suffix. For equal
        // weights this maximizes count and reproduces the DP's skip-on-tie
        // witness. The flat category axis uses this path when labels collide.
        let mut selected = Vec::new();
        let mut previous = None;
        for i in order {
            if previous.is_none_or(|left| precedes(left, labels[i], gap)) {
                selected.push(i);
                previous = Some(labels[i]);
            }
        }
        let weight = selected.len() as u64 * u64::from(labels[0].weight);
        selected.sort_unstable();
        return Some((weight, selected));
    }
    let mut prefixes = Vec::with_capacity(order.len() + 1);
    prefixes.push(Prefix::default());
    let mut take = Vec::with_capacity(order.len());
    for (i, &index) in order.iter().enumerate() {
        let label = labels[index];
        // Every earlier interval that fits before this label belongs to this
        // prefix, even when starts are unsorted or several end at the same pixel.
        let prior = order[..i].partition_point(|&j| precedes(labels[j], label, gap));
        let included = prefixes[prior].with(label);
        let excluded = prefixes[i];
        if included > excluded {
            prefixes.push(included);
            take.push(Some(prior));
        } else {
            prefixes.push(excluded);
            take.push(None);
        }
    }
    let best = prefixes[order.len()];
    if best.required < required {
        return None;
    }
    let mut selected = Vec::with_capacity(best.count);
    let mut i = order.len();
    while i > 0 {
        i -= 1;
        if let Some(prior) = take[i] {
            selected.push(order[i]);
            i = prior;
        }
    }
    selected.sort_unstable();
    Some((best.weight, selected))
}

/// Maximize (retained weight minus plan penalty, retained count) over feasible
/// plans. On a complete tie the first plan wins. Within one plan prefer skipping
/// the latest interval in (end, start, input index) order on an exact tie.
pub fn solve(request: &AxisLabelRequest) -> Result<AxisLabelResult, AxisLabelError> {
    request.layout().map(|(geometry, _, _)| geometry)
}

impl LayoutKernel for &AxisLabelRequest {
    type Geometry = AxisLabelResult;
    type Error = AxisLabelError;

    fn layout(self) -> Result<LayoutResult<AxisLabelResult>, AxisLabelError> {
        let request = self;
        if request.plans.is_empty() || request.plans.len() > MAX_PLANS {
            return Err(AxisLabelError::InvalidInput);
        }
        let mut total = 0;
        let mut best: Option<AxisLabelResult> = None;
        for (index, plan) in request.plans.iter().enumerate() {
            if plan.labels.len() > MAX_LABELS_PER_PLAN {
                return Err(AxisLabelError::InvalidInput);
            }
            total += plan.labels.len();
            if total > MAX_TOTAL_LABELS || plan.labels.iter().any(|label| label.start > label.end) {
                return Err(AxisLabelError::InvalidInput);
            }
            if let Some((weight, selected)) = select(plan, request.gap) {
                let count = selected.len();
                // At most MAX_LABELS_PER_PLAN u32 weights fit well within i64 and
                // JavaScript's exact integer range.
                let score = weight as i64 - i64::from(plan.penalty);
                if best
                    .as_ref()
                    .is_none_or(|b| (score, count) > (b.score, b.count))
                {
                    best = Some(AxisLabelResult {
                        plan: index,
                        selected,
                        score,
                        weight,
                        count,
                    });
                }
            }
        }
        let best = best.ok_or(AxisLabelError::RequiredLabelsCannotFit)?;
        Ok(finish(best, |winner| {
            // Place all plans on one minimization scale. Dropping the separation
            // constraints gives an independently computable admissible lower bound.
            let sums = request.plans.iter().map(|p| {
                let weight = p
                    .labels
                    .iter()
                    .map(|label| i64::from(label.weight))
                    .sum::<i64>();
                (weight, weight - i64::from(p.penalty))
            });
            let (offset, relaxed) =
                sums.fold((0, i64::MIN), |(a, b), (w, score)| (a.max(w), b.max(score)));
            let plan = &request.plans[winner.plan];
            let mut selected: Vec<_> = winner.selected.iter().map(|&i| plan.labels[i]).collect();
            selected.sort_unstable_by_key(|label| (label.end, label.start));
            let conflicts = selected
                .windows(2)
                .filter(|pair| !precedes(pair[0], pair[1], request.gap))
                .count();
            let missing = plan
                .labels
                .iter()
                .enumerate()
                .filter(|(i, label)| label.required && winner.selected.binary_search(i).is_err())
                .count();
            (
                conflicts + missing,
                Some(((offset - winner.score) as u64).into()),
                ((offset - relaxed) as u64).into(),
                total,
            )
        }))
    }
}
