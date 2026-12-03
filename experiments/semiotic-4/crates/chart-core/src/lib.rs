#![forbid(unsafe_code)]

pub mod axis_labels;
#[cfg(feature = "feeds")]
pub mod collection_feed;
pub mod layout_kernel;
#[cfg(feature = "wire")]
pub mod publication;

#[cfg(feature = "frames")]
pub mod frames;
#[cfg(feature = "wire")]
pub mod object;
#[cfg(feature = "wire")]
mod wire;
#[cfg(feature = "wire")]
pub use wire::{num, tick_label, xml, BoundedOutput, MAX_OUTPUT_BYTES};

pub fn extend_bounds([lo, hi]: [f64; 2], value: f64) -> [f64; 2] {
    [lo.min(value), hi.max(value)]
}

pub fn extend_domain(domain: &mut Option<[f64; 2]>, value: f64) {
    *domain = Some(match *domain {
        Some(bounds) => extend_bounds(bounds, value),
        None => [value, value],
    });
}

// Both endpoints and the sample are finite. Reversing the endpoints measures
// distance from the top of the y-axis directly, including close to that end.
pub fn project(value: f64, from: f64, to: f64, pixels: f64) -> f64 {
    if from == to {
        return pixels * 0.5;
    }
    if value == from {
        return 0.0;
    }
    if value == to {
        return pixels;
    }
    project_length(from, value, [from, to], pixels)
}

/// Project the length of an interval contained in a finite linear domain.
/// Subtracting two projected pixel positions can erase a representable length
/// when both endpoints are close to the far end of a large plot.
pub fn project_length(start: f64, end: f64, domain: [f64; 2], pixels: f64) -> f64 {
    if start == end {
        return 0.0;
    }
    let [from, to] = domain;
    let mut span = (to - from).abs();
    let mut distance = (end - start).abs();
    let mut correction = 1.0;
    if span.is_infinite() {
        span = (to * 0.5 - from * 0.5).abs();
        if distance.is_infinite() {
            distance = (end * 0.5 - start * 0.5).abs();
        } else {
            correction = 0.5;
        }
    }

    let fraction = (distance / span) * correction;
    let position = if fraction < f64::MIN_POSITIVE && pixels > 1.0 {
        // The ratio may round to zero before a large viewport magnifies it.
        // Reorder the product and division while keeping intermediates finite.
        let scale = pixels / span;
        if scale.is_normal() {
            (distance * scale) * correction
        } else {
            ((distance * pixels) / span) * correction
        }
    } else {
        fraction * pixels
    };
    position.min(pixels)
}

#[derive(Debug, PartialEq)]
pub struct Tick {
    pub value: f64,
    pub pixel: f64,
}

// Fixed numeric presentation for scatter and static line/bar charts. The two
// endpoints are required together. When they cannot fit, keep the domain
// minimum, as required by the snapshot contract.
pub fn ticks(
    domain: Option<[f64; 2]>,
    extent: f64,
    vertical: bool,
    label_chars: &impl Fn(f64) -> usize,
) -> Vec<Tick> {
    use axis_labels::{solve, AxisLabelRequest, LabelInterval, LabelPlan};

    let Some([lo, hi]) = domain else {
        return Vec::new();
    };
    if lo == hi {
        return vec![Tick {
            value: lo,
            pixel: extent / 2.0,
        }];
    }
    let (from, to) = if vertical { (hi, lo) } else { (lo, hi) };
    let tick = |value| Tick {
        value,
        pixel: project(value, from, to, extent),
    };
    let span = hi - lo;
    let mid = if span.is_finite() {
        lo + span / 2.0
    } else {
        lo / 2.0 + hi / 2.0
    };
    let mut candidates = vec![tick(lo)];
    if lo < mid && mid < hi {
        candidates.push(tick(mid));
    }
    candidates.push(tick(hi));

    // Interior horizontal labels need eight pixels of clearance to either
    // endpoint; two endpoint labels need twelve. Reserving six extra pixels
    // per endpoint and two per interior label gives these pairwise clearances.
    let bounds: Vec<_> = candidates
        .iter()
        .map(|t| {
            let (left, right) = if vertical {
                (-10.0, 10.0)
            } else {
                let width = label_chars(t.value) as f64 * 7.5;
                if t.value == lo {
                    (-6.0, width + 6.0)
                } else if t.value == hi {
                    (-width - 6.0, 6.0)
                } else {
                    (-width / 2.0 - 2.0, width / 2.0 + 2.0)
                }
            };
            (t.pixel, left, right)
        })
        .collect();

    // Scatter accepts any finite positive viewport size. Rank these at most
    // six boundaries to obtain exact integer intervals without quantizing an
    // enormous viewport to i32 or adding away a small offset at its edge.
    let rank = |pixel: f64, offset: f64| -> i32 {
        bounds
            .iter()
            .map(|&(other, left, right)| {
                let distance = other - pixel;
                i32::from(distance < offset - left) + i32::from(distance < offset - right)
            })
            .sum()
    };
    let labels: Vec<_> = bounds
        .iter()
        .zip(&candidates)
        .map(|(&(pixel, left, right), t)| LabelInterval {
            start: rank(pixel, left),
            end: rank(pixel, right),
            weight: 1,
            required: t.value == lo || t.value == hi,
        })
        .collect();
    let fallback = LabelPlan {
        labels: vec![labels[0]],
        penalty: 0,
    };
    let selected = solve(&AxisLabelRequest {
        gap: 0,
        plans: vec![LabelPlan { labels, penalty: 0 }, fallback],
    })
    .expect("the minimum tick alone is feasible")
    .selected;
    candidates
        .into_iter()
        .enumerate()
        .filter_map(|(i, tick)| selected.contains(&i).then_some(tick))
        .collect()
}

#[cfg(feature = "wire")]
pub mod semantic;

pub mod interaction;
