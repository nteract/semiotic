//! The ticks a request asks of a numeric axis: the values its author names,
//! or round values, about as many as a count. Every candidate is measured as
//! it will be drawn and the axis-label solver keeps the ones that fit. An
//! axis that asks for neither keeps the two ends and the settled middle.
//!
//! Only addition, multiplication, division, comparison and `floor` are used,
//! on exact powers of ten, so a native build and a WASM build choose the same
//! values to the bit.

use super::frame::{Metrics, Tick};
use crate::Error;
use semiotic_chart_core::axis_labels::{solve, AxisLabelRequest, LabelInterval, LabelPlan};
use semiotic_chart_core::{project, tick_label};
use serde_json::Value;

/// The most values a request may name for one axis, and the highest count it
/// may ask for.
pub const MAX_TICKS: usize = 256;
/// The most values one axis weighs across every spacing it tries. Round
/// values at a count never reach it; a host may word this many.
pub(super) const CANDIDATES: usize = 4 * MAX_TICKS;
/// The spacings tried from the one a count asks for up to the coarsest.
const RUNGS: usize = 16;
/// The clear space between neighboring labels along and down an axis.
const GAP_ACROSS: f64 = 8.0;
const GAP_DOWN: f64 = 6.0;

/// What a request asks of a numeric axis.
#[derive(Clone, Debug, PartialEq)]
pub enum Ticks {
    /// These values, in the order of the scale. One outside the domain is
    /// not drawn.
    Values(Vec<f64>),
    /// Round values, about this many.
    Count(usize),
}

impl Ticks {
    /// Read `ticks`: a whole number from 1, or a list of finite numbers.
    #[inline]
    pub fn parse(value: &Value) -> Result<Self, Error> {
        let error = "invalidAxis";
        match value {
            Value::Number(count) => match count.as_u64() {
                Some(count) if count > MAX_TICKS as u64 => Err("frameLimit"),
                Some(count) if count >= 1 => Ok(Self::Count(count as usize)),
                _ => Err(error),
            },
            Value::Array(items) if items.is_empty() => Err(error),
            Value::Array(items) if items.len() > MAX_TICKS => Err("frameLimit"),
            Value::Array(items) => {
                let mut values = items
                    .iter()
                    // Adding zero gives a negative zero the sign a label prints.
                    .map(|item| item.as_f64().filter(|n| n.is_finite()).map(|n| n + 0.0))
                    .collect::<Option<Vec<f64>>>()
                    .ok_or(error)?;
                values.sort_by(f64::total_cmp);
                values.dedup();
                Ok(Self::Values(values))
            }
            _ => Err(error),
        }
    }
}

/// Every power of ten a double holds exactly: 10^22 is the largest.
#[inline]
fn powers() -> [f64; 23] {
    let mut powers = [1.0f64; 23];
    for i in 1..powers.len() {
        powers[i] = powers[i - 1] * 10.0;
    }
    powers
}

/// The rung of the 1, 2, 5 ladder nearest a step: rung `3p + k` stands for
/// `[1, 2, 5][k]` times ten to the `p`. The nearest is chosen as d3's
/// `tickIncrement` chooses it, by the square of the step's leading figure.
#[inline]
fn rung(step: f64, powers: &[f64; 23]) -> Option<i32> {
    if !(step.is_finite() && step > 0.0) {
        return None;
    }
    let mut power = 0i32;
    if step >= 1.0 {
        while power < 21 && step >= powers[power as usize + 1] {
            power += 1;
        }
    } else {
        while power > -21 && step * powers[(-power) as usize] < 1.0 {
            power -= 1;
        }
    }
    let lead = if power >= 0 {
        step / powers[power as usize]
    } else {
        step * powers[(-power) as usize]
    };
    if !(1.0..10.0).contains(&lead) {
        return None;
    }
    let square = lead * lead;
    let above = if square >= 50.0 {
        3
    } else if square >= 10.0 {
        2
    } else if square >= 2.0 {
        1
    } else {
        0
    };
    Some(power * 3 + above)
}

/// The multiples of one rung's step inside a domain, rising. `None` when the
/// step is outside the powers of ten a double holds exactly.
#[inline]
fn multiples(rung: i32, [low, high]: [f64; 2], powers: &[f64; 23]) -> Option<Vec<f64>> {
    let power = rung.div_euclid(3);
    if !(-21..=21).contains(&power) {
        return None;
    }
    let factor = [1.0, 2.0, 5.0][rung.rem_euclid(3) as usize];
    // A step below one is held as its reciprocal, which is a whole number,
    // so each value is one correctly rounded division: 3 / 10 and not
    // 3 * 0.1. Its label is then the short decimal a reader expects.
    let whole = power >= 0;
    let unit = if whole {
        powers[power as usize] * factor
    } else {
        powers[(-power) as usize] / factor
    };
    let value = |index: f64| if whole { index * unit } else { index / unit };
    let index = |value: f64| (if whole { value / unit } else { value * unit } + 0.5).floor();
    let (mut first, mut last) = (index(low), index(high));
    if value(first) < low {
        first += 1.0;
    }
    if value(last) > high {
        last -= 1.0;
    }
    let steps = last - first;
    // A product past the largest double leaves a count that is not a number.
    if steps.is_nan() || steps < 0.0 {
        return Some(Vec::new());
    }
    if steps > (2 * MAX_TICKS) as f64 {
        return None;
    }
    let mut values: Vec<f64> = Vec::with_capacity(steps as usize + 1);
    for step in 0..=steps as usize {
        let next = value(first + step as f64) + 0.0;
        // Far from zero neighboring multiples can round to one double.
        if low <= next && next <= high && values.last().is_none_or(|last| *last < next) {
            values.push(next);
        }
    }
    Some(values)
}

/// The values an axis weighs, rising, and each complete choice among them as
/// indices into those values.
struct Candidates {
    values: Vec<f64>,
    plans: Vec<Vec<usize>>,
    /// Each plan is drawn whole or not at all, as round values are.
    whole: bool,
}

/// Round values at about `count`, then at each coarser step of the ladder
/// down to a single value, which always fits.
#[inline]
fn round(count: usize, domain: [f64; 2]) -> Option<Candidates> {
    let span = domain[1] - domain[0];
    if !(span.is_finite() && span > 0.0) {
        return None;
    }
    let powers = powers();
    let mut at = rung(span / count as f64, &powers)?;
    let mut values = multiples(at, domain, &powers)?;
    if values.is_empty() && count == 1 {
        // One step can straddle the whole domain. Half of it cannot.
        at = rung(span / 2.0, &powers)?;
        values = multiples(at, domain, &powers)?;
    }
    let mut sets: Vec<Vec<f64>> = Vec::new();
    let mut total = 0;
    for _ in 0..RUNGS {
        if values.is_empty() {
            break;
        }
        let single = values.len() == 1;
        if total + values.len() <= CANDIDATES {
            total += values.len();
            sets.push(values);
        }
        if single {
            break;
        }
        at += 1;
        values = match multiples(at, domain, &powers) {
            Some(values) => values,
            None => break,
        };
    }
    let last = sets.last()?;
    if last.len() > 1 {
        let alone = vec![last[0]];
        sets.push(alone);
    }
    let mut all: Vec<f64> = sets.iter().flatten().copied().collect();
    all.sort_by(f64::total_cmp);
    all.dedup();
    let plans = sets
        .iter()
        .map(|set| {
            set.iter()
                .map(|value| all.partition_point(|other| other < value))
                .collect()
        })
        .collect();
    Some(Candidates {
        values: all,
        plans,
        whole: true,
    })
}

/// Every value an axis weighs, for a host that words them, and the ticks that
/// are drawn.
pub type Chosen = (Vec<f64>, Vec<Tick>);

/// The ticks of a numeric axis whose request asks for them.
/// `labels` replace the engine's own text for those values, in their order.
/// `None` when round values cannot be had of this domain, which then keeps
/// its ends and its middle.
#[inline]
pub fn choose(
    ticks: &Ticks,
    [low, high]: [f64; 2],
    [from, to]: [f64; 2],
    vertical: bool,
    labels: Option<&[String]>,
    metrics: &Metrics,
) -> Result<Option<Chosen>, Error> {
    let candidates = match ticks {
        Ticks::Values(values) => {
            let values: Vec<f64> = values
                .iter()
                .copied()
                .filter(|value| low <= *value && *value <= high)
                .collect();
            let plans = vec![(0..values.len()).collect()];
            Candidates {
                values,
                plans,
                whole: false,
            }
        }
        Ticks::Count(count) => match round(*count, [low, high]) {
            Some(candidates) => candidates,
            None => return Ok(None),
        },
    };
    let Candidates {
        values,
        plans: sets,
        whole,
    } = candidates;
    if labels.is_some_and(|labels| labels.len() != values.len()) {
        return Err("invalidAxis");
    }
    if values.is_empty() {
        return Ok(Some((values, Vec::new())));
    }
    let extent = (to - from).abs();
    let (left, right) = (from.min(to), from.max(to));
    let drawn: Vec<Tick> = values
        .iter()
        .enumerate()
        .map(|(index, &value)| {
            let along = if low == high || extent <= 0.0 {
                0.5
            } else {
                project(value, low, high, extent) / extent
            };
            let at = from + along * (to - from);
            // A label at an end of a horizontal axis reads into the plot.
            let anchor = if vertical || left == right {
                "middle"
            } else if at == left {
                "start"
            } else if at == right {
                "end"
            } else {
                "middle"
            };
            Tick {
                at,
                label: labels.map_or_else(|| tick_label(value), |labels| labels[index].clone()),
                value: Some(value),
                anchor,
            }
        })
        .collect();
    // Where each label starts and where the next may begin.
    let reach = |tick: &Tick| -> (f64, f64) {
        if vertical {
            let half = metrics.tick * 0.6;
            (tick.at - half, tick.at + half + GAP_DOWN)
        } else {
            let width = metrics.tick_width(&tick.label);
            let (before, after) = match tick.anchor {
                "start" => (0.0, width),
                "end" => (width, 0.0),
                _ => (width / 2.0, width / 2.0),
            };
            (tick.at - before, tick.at + after + GAP_ACROSS)
        }
    };
    let plans: Vec<LabelPlan> = sets
        .iter()
        .map(|plan| {
            let reaches: Vec<(f64, f64)> = plan.iter().map(|&index| reach(&drawn[index])).collect();
            // The solver takes whole numbers. The rank of a boundary among
            // the boundaries of its plan keeps their order exactly, at any
            // plot size, where a rounded pixel would not.
            let mut bounds: Vec<f64> = reaches.iter().flat_map(|&(a, b)| [a, b]).collect();
            bounds.sort_by(f64::total_cmp);
            bounds.dedup();
            let rank = |bound: f64| bounds.partition_point(|other| *other < bound) as i32;
            LabelPlan {
                penalty: 0,
                labels: plan
                    .iter()
                    .zip(&reaches)
                    .map(|(&index, &(start, end))| {
                        let ends = values[index] == low || values[index] == high;
                        LabelInterval {
                            start: rank(start),
                            end: rank(end),
                            // Maximize label count first. At most two endpoint bonuses
                            // can distinguish plans that keep the same number.
                            weight: if ends && !whole { 4 } else { 3 },
                            required: whole,
                        }
                    })
                    .collect(),
            }
        })
        .collect();
    let chosen = solve(&AxisLabelRequest { gap: 0, plans }).map_err(|_| "invalidAxis")?;
    let shown = chosen
        .selected
        .iter()
        .map(|&label| drawn[sets[chosen.plan][label]].clone())
        .collect();
    Ok(Some((values, shown)))
}
