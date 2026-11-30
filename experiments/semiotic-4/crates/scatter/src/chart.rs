//! Deterministic layout for the portable, single-series linear scatterplot.
//! The plot is the inner clipping rectangle; axes and text occupy the margins.
use crate::Scene;

use semiotic_chart_core::ticks;
pub use semiotic_chart_core::Tick;

pub struct Layout {
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
    pub x_ticks: Vec<Tick>,
    pub y_ticks: Vec<Tick>,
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
