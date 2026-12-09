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

/// What is drawn around the plot, and the room a side with nothing drawn on
/// it keeps for the points that touch it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Around {
    pub x: bool,
    pub y: bool,
    pub legend: bool,
    pub title: bool,
    pub edge: f64,
}

impl Default for Around {
    fn default() -> Self {
        Self {
            x: true,
            y: true,
            legend: true,
            title: true,
            edge: 0.0,
        }
    }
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
    layout_with_chrome(
        scene,
        Around::default(),
        title_len,
        x_len,
        y_len,
        legend_len,
        label_chars,
    )
}

/// Measure the chart with only the axes, title and legend selected by `around`.
pub fn layout_with_chrome(
    scene: &Scene,
    around: Around,
    title_len: usize,
    x_len: usize,
    y_len: usize,
    legend_len: usize,
    label_chars: impl Fn(f64) -> usize,
) -> Layout {
    let mut x_ticks = ticks(scene.x_domain, scene.plot.width, false, &label_chars);
    let mut y_ticks = ticks(scene.y_domain, scene.plot.height, true, &label_chars);
    // An axis that is not drawn has no ticks to label.
    if !around.x {
        x_ticks.clear();
    }
    if !around.y {
        y_ticks.clear();
    }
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
    let centred = if around.x {
        8.0 + (x_tick_width - scene.plot.width) / 2.0
    } else {
        0.0
    };
    let left = if around.y {
        22.0 + digits as f64 * 7.5
    } else {
        around.edge
    }
    .max(centred);
    // The title sits above the y axis's label; either needs the room above the plot.
    let top = if around.title {
        68.0
    } else if around.y {
        30.0
    } else {
        around.edge
    };
    let drawn = |shown: bool, width: usize| if shown { width } else { 0 };
    let text_width = drawn(around.title, title_len * 19)
        .max(drawn(around.x, x_len * 14))
        .max(drawn(around.y, y_len * 14))
        .max(drawn(around.legend, legend_len * 14 + 21));
    let right = if around.x { 16.0 } else { around.edge };
    let width = left + scene.plot.width.max(text_width as f64).max(x_tick_width) + right;
    let bottom = if around.legend {
        82.0
    } else if around.x {
        49.0
    } else {
        around.edge
    };
    let height = top + scene.plot.height + bottom;
    Layout {
        left,
        top,
        width,
        height,
        x_ticks,
        y_ticks,
    }
}
