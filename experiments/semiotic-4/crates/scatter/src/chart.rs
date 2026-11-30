//! Deterministic layout for the portable, single-series linear scatterplot.
//! The plot is the inner clipping rectangle; axes and text occupy the margins.
use crate::{project, Scene};

#[derive(Debug, PartialEq)]
pub struct Tick {
    pub value: f64,
    pub pixel: f64,
}

pub struct Layout {
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
    pub x_ticks: Vec<Tick>,
    pub y_ticks: Vec<Tick>,
}

// Endpoint text is anchored toward the plot. Admit a middle tick only when
// it leaves room for both neighbours. Vertical tick labels stack by line height.
fn ticks(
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

/// Text widths use deterministic layout reservations. The paint host resolves
/// the font. These budgets keep headlines and the legend visible on small plots.
pub fn layout(
    scene: &Scene,
    title_len: usize,
    x_len: usize,
    y_len: usize,
    legend_len: usize,
    label_chars: impl Fn(f64) -> usize,
) -> Layout {
    let x_ticks = ticks(scene.x_domain, scene.plot.width, false, &label_chars);
    let y_ticks = ticks(scene.y_domain, scene.plot.height, true, &label_chars);
    let digits = y_ticks
        .iter()
        .map(|t| label_chars(t.value))
        .max()
        .unwrap_or(0);
    let x_tick_width = x_ticks
        .iter()
        .map(|t| label_chars(t.value))
        .max()
        .unwrap_or(0) as f64
        * 7.5;
    // A singleton tick is centered, even when its label is wider than the plot.
    let left = (22.0 + digits as f64 * 7.5).max(8.0 + (x_tick_width - scene.plot.width) / 2.0);
    let top = 68.0;
    let text_width = (title_len * 19)
        .max(x_len * 14)
        .max(y_len * 14)
        .max(legend_len * 14 + 21);
    let width = left + scene.plot.width.max(text_width as f64).max(x_tick_width) + 16.0;
    let height = top + scene.plot.height + 82.0;
    Layout {
        left,
        top,
        width,
        height,
        x_ticks,
        y_ticks,
    }
}
