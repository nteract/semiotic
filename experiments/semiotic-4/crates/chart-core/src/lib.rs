#![forbid(unsafe_code)]

#[cfg(feature = "feeds")]
pub mod collection_feed;
#[cfg(feature = "wire")]
pub mod object;
#[cfg(feature = "wire")]
mod wire;
#[cfg(feature = "wire")]
pub use wire::{num, tick_label, xml, BoundedOutput, MAX_OUTPUT_BYTES};

pub fn extend_domain(domain: &mut Option<[f64; 2]>, value: f64) {
    match domain {
        Some([lo, hi]) => {
            *lo = lo.min(value);
            *hi = hi.max(value);
        }
        None => *domain = Some([value, value]),
    }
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

// Endpoint text is anchored toward the plot. Admit a middle tick only when
// it leaves room for both neighbours. Vertical tick labels stack by line height.
pub fn ticks(
    domain: Option<[f64; 2]>,
    extent: f64,
    vertical: bool,
    label_chars: &impl Fn(f64) -> usize,
) -> Vec<Tick> {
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
    let width = |value| label_chars(value) as f64 * 7.5;
    let min_spacing = if vertical {
        20.0
    } else {
        width(lo) + width(hi) + 12.0
    };
    let mut result = vec![tick(lo)];
    if extent >= min_spacing {
        let span = hi - lo;
        let mid = if span.is_finite() {
            lo + span / 2.0
        } else {
            lo / 2.0 + hi / 2.0
        };
        if lo < mid && mid < hi {
            let middle = tick(mid);
            let space = if vertical {
                middle.pixel.min(extent - middle.pixel) >= min_spacing
            } else {
                let half = width(mid) / 2.0 + 8.0;
                middle.pixel >= width(lo) + half && extent - middle.pixel >= width(hi) + half
            };
            if space {
                result.push(middle);
            }
        }
        result.push(tick(hi));
    }
    result
}
