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
    let request = match compact::request(input) {
        Some(request) => request,
        None => {
            let text = std::str::from_utf8(input).map_err(|_| AxisLabelError::InvalidInput)?;
            let crate::object::Object(request) =
                serde_json::from_str(text).map_err(|_| AxisLabelError::InvalidInput)?;
            request
        }
    };
    let result = solve(&request)?;
    Ok(serde_json::to_vec(&result).expect("integer axis-label result is serializable"))
}

#[cfg(feature = "wire")]
mod compact {
    //! Read the compact named records emitted by the axis author. Matching whole
    //! field tokens avoids decoding four JSON strings per measured interval.
    //! Any other spelling or field order goes through the regular Serde decoder.

    use super::{
        AxisLabelRequest, LabelInterval, LabelPlan, MAX_LABELS_PER_PLAN, MAX_PLANS,
        MAX_TOTAL_LABELS,
    };

    #[derive(Clone, Copy)]
    struct Cursor<'a>(&'a [u8]);

    impl Cursor<'_> {
        // Expose token lengths to the WASM optimizer. Each interval has
        // several fixed keys and one-byte punctuation checks.
        #[inline(always)]
        fn take<const N: usize>(&mut self, token: &[u8; N]) -> Option<()> {
            if self.0.first_chunk::<N>()? != token {
                return None;
            }
            self.0 = &self.0[N..];
            Some(())
        }

        #[inline(always)]
        fn unsigned(&mut self) -> Option<u32> {
            // A JSON integer beginning with zero ends after that digit.
            if self.take(b"0").is_some() {
                return Some(0);
            }
            let (&first, mut rest) = self.0.split_first()?;
            if !(b'1'..=b'9').contains(&first) {
                return None;
            }
            let mut n = u32::from(first - b'0');
            while let [digit @ b'0'..=b'9', tail @ ..] = rest {
                n = n.checked_mul(10)?.checked_add(u32::from(*digit - b'0'))?;
                rest = tail;
            }
            self.0 = rest;
            Some(n)
        }

        #[inline(always)]
        fn signed(&mut self) -> Option<i32> {
            let negative = self.take(b"-").is_some();
            let n = i64::from(self.unsigned()?);
            // Serde JSON treats -0 as a float. Leave that spelling to Serde.
            if negative && n == 0 {
                return None;
            }
            i32::try_from(if negative { -n } else { n }).ok()
        }

        fn array<T>(
            &mut self,
            limit: usize,
            mut item: impl FnMut(&mut Self) -> Option<T>,
        ) -> Option<Vec<T>> {
            let mut values = Vec::new();
            if self.take(b"]").is_some() {
                return Some(values);
            }
            loop {
                if values.len() == limit {
                    return None;
                }
                values.push(item(self)?);
                if self.take(b"]").is_some() {
                    return Some(values);
                }
                self.take(b",")?;
            }
        }

        fn label(&mut self) -> Option<LabelInterval> {
            let mut trial = *self;
            if let Some(label) = trial.compact_label() {
                *self = trial;
                return Some(label);
            }
            // A caller may reorder fields on just one label in a long axis.
            // Decode that record in place and keep the intervals already read.
            let mut records = serde_json::Deserializer::from_slice(self.0)
                .into_iter::<crate::object::Object<LabelInterval>>();
            let crate::object::Object(label) = records.next()?.ok()?;
            self.0 = &self.0[records.byte_offset()..];
            Some(label)
        }

        fn compact_label(&mut self) -> Option<LabelInterval> {
            self.take(br#"{"start":"#)?;
            let start = self.signed()?;
            self.take(br#","end":"#)?;
            let end = self.signed()?;
            self.take(br#","weight":"#)?;
            let weight = self.unsigned()?;
            let required = if self.take(br#","required":"#).is_some() {
                if self.take(b"true").is_some() {
                    true
                } else {
                    self.take(b"false")?;
                    false
                }
            } else {
                false
            };
            self.take(b"}")?;
            Some(LabelInterval {
                start,
                end,
                weight,
                required,
            })
        }
    }

    pub(super) fn request(input: &[u8]) -> Option<AxisLabelRequest> {
        let mut cursor = Cursor(input);
        cursor.take(br#"{"gap":"#)?;
        let gap = cursor.unsigned()?;
        cursor.take(br#","plans":["#)?;
        let mut remaining = MAX_TOTAL_LABELS;
        let plans = cursor.array(MAX_PLANS, |cursor| {
            cursor.take(br#"{"penalty":"#)?;
            let penalty = cursor.unsigned()?;
            cursor.take(br#","labels":["#)?;
            let labels = cursor.array(remaining.min(MAX_LABELS_PER_PLAN), Cursor::label)?;
            remaining -= labels.len();
            cursor.take(b"}")?;
            Some(LabelPlan { penalty, labels })
        })?;
        (cursor.0 == b"}").then_some(AxisLabelRequest { gap, plans })
    }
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

    // On an axis with both endpoints in order, input order already breaks
    // equal-finish ties by start and index. No permutation is needed.
    let ordered = labels
        .windows(2)
        .all(|p| p[0].start <= p[1].start && p[0].end <= p[1].end);
    let order = (!ordered).then(|| {
        let mut indices: Vec<_> = (0..labels.len()).collect();
        indices.sort_unstable_by_key(|&i| (labels[i].end, labels[i].start, i));
        indices
    });
    let index = |i: usize| order.as_ref().map_or(i, |indices| indices[i]);
    let required = labels.iter().filter(|label| label.required).count();
    if required == 0 && labels.iter().all(|label| label.weight == labels[0].weight) {
        // Earliest finish leaves the largest compatible suffix. For equal
        // weights this maximizes count and reproduces the DP's skip-on-tie
        // witness. The flat category axis uses this path when labels collide.
        let mut selected = Vec::new();
        let mut previous = None;
        for i in (0..labels.len()).map(index) {
            if previous.is_none_or(|left| precedes(left, labels[i], gap)) {
                selected.push(i);
                previous = Some(labels[i]);
            }
        }
        let weight = selected.len() as u64 * u64::from(labels[0].weight);
        if !ordered {
            selected.sort_unstable();
        }
        return Some((weight, selected));
    }
    let mut prefixes = Vec::with_capacity(labels.len() + 1);
    prefixes.push((Prefix::default(), None));
    let mut prior = 0;
    for i in 0..labels.len() {
        let label = labels[index(i)];
        if let Some(indices) = &order {
            prior = indices[..i].partition_point(|&j| precedes(labels[j], label, gap));
        } else {
            // Starts never decrease, so a compatible prefix stays compatible.
            // The cursor advances at most labels.len() times across the plan.
            while prior < i && precedes(labels[prior], label, gap) {
                prior += 1;
            }
        }
        let included = prefixes[prior].0.with(label);
        let excluded = prefixes[i].0;
        prefixes.push(if included > excluded {
            (included, Some(prior))
        } else {
            (excluded, None)
        });
    }
    let best = prefixes[labels.len()].0;
    if best.required < required {
        return None;
    }
    let mut selected = Vec::with_capacity(best.count);
    let mut i = labels.len();
    while i > 0 {
        if let Some(prior) = prefixes[i].1 {
            selected.push(index(i - 1));
            i = prior;
        } else {
            i -= 1;
        }
    }
    if ordered {
        selected.reverse();
    } else {
        selected.sort_unstable();
    }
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
