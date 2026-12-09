//! The chrome of a chart whose marks a host draws on Canvas: axis lines,
//! ticks, labels, titles and a legend, as one group a host swaps whole.
//!
//! Without a theme it is drawn in the page's own text color and font, as the
//! rect chrome is. Under a theme it also carries the backdrop, grid and zero
//! line. A chart with nothing around its plot has no chrome at all.
use crate::scene::frame::{Layout, Placed, Side};
use semiotic_chart_core::semantic::js_number;
use semiotic_chart_core::theme::ResolvedTheme;
use semiotic_chart_core::xml;
use std::fmt::Write;

/// A label as XML text. A character XML 1.0 cannot carry, such as a control
/// character in a category name, is written as the replacement character, so
/// that no label can make the chrome unreadable to a host's parser.
#[inline]
pub(crate) fn label(text: &str) -> String {
    let carried = |c: char| matches!(c, '\t' | '\n' | '\r' | '\u{20}'..='\u{d7ff}' | '\u{e000}'..='\u{fffd}' | '\u{10000}'..);
    if text.chars().all(carried) {
        return xml(text);
    }
    let kept: String = text
        .chars()
        .map(|c| if carried(c) { c } else { '\u{fffd}' })
        .collect();
    xml(&kept)
}

#[inline]
fn stroke_width(width: f64) -> String {
    if width == 1.0 {
        String::new()
    } else {
        format!(r#" stroke-width="{}""#, js_number(width))
    }
}

/// A line's color and width, when the look draws it.
type Line = Option<(String, f64)>;

/// The paints chrome is drawn in.
struct Ink {
    /// Tick labels and legend text.
    text: String,
    /// Axis titles.
    title: String,
    family: Option<String>,
    legend_family: Option<String>,
    legend_weight: Option<u16>,
    background: Option<String>,
    line: Line,
    tick: Line,
    grid: Line,
    grid_dash: Option<String>,
    baseline: Line,
}

impl Ink {
    #[inline]
    fn of(theme: Option<&ResolvedTheme>) -> Self {
        let Some(theme) = theme else {
            // The built-in look: the page's own text color and font.
            return Self {
                text: "currentColor".into(),
                title: "currentColor".into(),
                family: None,
                legend_family: None,
                legend_weight: None,
                background: None,
                line: Some(("currentColor".into(), 1.0)),
                tick: None,
                grid: None,
                grid_dash: None,
                baseline: None,
            };
        };
        let (mode, axis, type_) = (theme.paint, &theme.axis, &theme.typography);
        let family = type_.tick_font_family.attr(mode);
        let legend_family = type_.legend_font_family.attr(mode);
        Self {
            text: theme.colors.text_secondary.attr(mode),
            title: theme.colors.text.attr(mode),
            legend_family: (legend_family != family).then_some(legend_family),
            family: Some(family),
            legend_weight: (type_.legend_weight != 400).then_some(type_.legend_weight),
            background: theme
                .colors
                .background
                .as_ref()
                .map(|paint| paint.attr(mode)),
            line: axis
                .line
                .visible
                .then(|| (axis.line.color.attr(mode), axis.line.width)),
            tick: (axis.tick.visible && axis.tick.length > 0.0)
                .then(|| (axis.tick.color.attr(mode), axis.tick.width)),
            grid: axis
                .grid
                .visible
                .then(|| (axis.grid.color.attr(mode), axis.grid.width)),
            grid_dash: axis.grid.dash.as_ref().map(|dash| dash.attr()),
            baseline: axis
                .baseline
                .visible
                .then(|| (axis.baseline.color.attr(mode), axis.baseline.width)),
        }
    }
}

/// Where an axis sits across the plot: at its edge, or at its own offset.
#[inline]
fn edge(axis: &Placed, layout: &Layout) -> f64 {
    axis.offset.unwrap_or(match axis.side {
        Side::Left | Side::Top => 0.0,
        Side::Right => layout.plot.width,
        Side::Bottom => layout.plot.height,
    })
}

/// The `<g>` a host places under its Canvas, or nothing when the chart has
/// no furniture. `theme` is the theme the chrome is drawn in.
#[inline]
pub fn chrome(layout: &Layout, theme: Option<&ResolvedTheme>) -> String {
    let ink = Ink::of(theme);
    let Layout {
        plot,
        margin,
        metrics,
        ..
    } = layout;
    let bare = layout.axes.is_empty()
        && layout.notes.is_empty()
        && layout.keys.is_empty()
        && layout.ramp.is_none();
    if bare && ink.background.is_none() {
        return String::new();
    }
    let (w, h) = (js_number(plot.width), js_number(plot.height));
    let mut out = String::from(r#"<g xmlns="http://www.w3.org/2000/svg" aria-hidden="true""#);
    write!(
        out,
        r#" fill="{}" font-size="{}""#,
        xml(&ink.text),
        js_number(metrics.tick)
    )
    .expect("string write");
    if let Some(family) = &ink.family {
        write!(out, r#" font-family="{}""#, xml(family)).expect("string write");
    }
    out.push('>');
    if let Some(background) = &ink.background {
        write!(
            out,
            r#"<rect data-layer="background" x="{}" y="{}" width="{}" height="{}" fill="{}"/>"#,
            js_number(-margin.left),
            js_number(-margin.top),
            js_number(plot.width + margin.left + margin.right),
            js_number(plot.height + margin.top + margin.bottom),
            xml(background)
        )
        .expect("string write");
    }
    if let Some((color, width)) = &ink.grid {
        let lines: Vec<String> = layout
            .axes
            .iter()
            .filter(|axis| axis.grid)
            .flat_map(|axis| {
                let vertical = axis.side.vertical();
                axis.ticks.iter().map(move |tick| {
                    let at = js_number(tick.at);
                    if vertical {
                        format!(r#"<path d="M0 {at}H{}"/>"#, js_number(plot.width))
                    } else {
                        format!(r#"<path d="M{at} 0V{}"/>"#, js_number(plot.height))
                    }
                })
            })
            .collect();
        if !lines.is_empty() {
            write!(
                out,
                r#"<g data-layer="grid" fill="none" stroke="{}"{}"#,
                xml(color),
                stroke_width(*width)
            )
            .expect("string write");
            if let Some(dash) = &ink.grid_dash {
                write!(out, r#" stroke-dasharray="{}""#, xml(dash)).expect("string write");
            }
            out.push('>');
            out.extend(lines);
            out.push_str("</g>");
        }
    }
    if let Some((color, width)) = &ink.line {
        let mut path = String::new();
        let at_edge = |side: Side| {
            layout
                .axes
                .iter()
                .any(|axis| axis.side == side && axis.offset.is_none())
        };
        // The left and bottom lines are one stroke, as every other chart draws them.
        match (at_edge(Side::Left), at_edge(Side::Bottom)) {
            (true, true) => write!(path, "M0 0V{h}H{w}"),
            (true, false) => write!(path, "M0 0V{h}"),
            (false, true) => write!(path, "M0 {h}H{w}"),
            (false, false) => Ok(()),
        }
        .expect("string write");
        if at_edge(Side::Right) {
            write!(path, "M{w} 0V{h}").expect("string write");
        }
        if at_edge(Side::Top) {
            write!(path, "M0 0H{w}").expect("string write");
        }
        if !path.is_empty() {
            write!(
                out,
                r#"<path d="{path}" fill="none" stroke="{}"{}/>"#,
                xml(color),
                stroke_width(*width)
            )
            .expect("string write");
        }
    }
    let reach = metrics.length + metrics.gap;
    for axis in &layout.axes {
        let across = edge(axis, layout);
        // Outward from the plot: down and right are positive.
        let out_sign = match axis.side {
            Side::Left | Side::Top => -1.0,
            Side::Right | Side::Bottom => 1.0,
        };
        for tick in &axis.ticks {
            let at = js_number(tick.at);
            if let Some((color, width)) = &ink.tick {
                let length = js_number(out_sign * metrics.length);
                let mark = if axis.side.vertical() {
                    format!("M{} {at}h{length}", js_number(across))
                } else {
                    format!("M{at} {}v{length}", js_number(across))
                };
                write!(
                    out,
                    r#"<path d="{mark}" fill="none" stroke="{}"{}/>"#,
                    xml(color),
                    stroke_width(*width)
                )
                .expect("string write");
            }
            let label = label(&tick.label);
            match axis.side {
                Side::Left => write!(
                    out,
                    r#"<text data-axis="y" x="{}" y="{at}" text-anchor="end" dominant-baseline="middle">{label}</text>"#,
                    js_number(across - reach)
                ),
                Side::Right => write!(
                    out,
                    r#"<text data-axis="y" x="{}" y="{at}" text-anchor="start" dominant-baseline="middle">{label}</text>"#,
                    js_number(across + reach)
                ),
                Side::Bottom => write!(
                    out,
                    r#"<text data-axis="x" x="{at}" y="{}" text-anchor="{}" dominant-baseline="auto">{label}</text>"#,
                    js_number(across + reach + metrics.tick),
                    tick.anchor
                ),
                Side::Top => write!(
                    out,
                    r#"<text data-axis="x" x="{at}" y="{}" text-anchor="{}" dominant-baseline="auto">{label}</text>"#,
                    js_number(across - reach),
                    tick.anchor
                ),
            }
            .expect("string write");
        }
        if let Some(title) = &axis.title {
            // A title sits past the tick labels, centered on its axis.
            let far = axis.band + 4.0;
            let open = format!(
                r#"<text data-layer="axis-title" fill="{}" font-size="{}" text-anchor="middle""#,
                xml(&ink.title),
                js_number(metrics.label)
            );
            let middle = (js_number(plot.width / 2.0), js_number(plot.height / 2.0));
            match axis.side {
                Side::Bottom => write!(
                    out,
                    r#"{open} x="{}" y="{}">"#,
                    middle.0,
                    js_number(across + far + metrics.label - 2.0)
                ),
                Side::Top => write!(
                    out,
                    r#"{open} x="{}" y="{}">"#,
                    middle.0,
                    js_number(across - far)
                ),
                // Turned to read upward: the text's own x runs up the page.
                Side::Left => write!(
                    out,
                    r#"{open} transform="rotate(-90)" x="{}" y="{}">"#,
                    js_number(-plot.height / 2.0),
                    js_number(across - far)
                ),
                Side::Right => write!(
                    out,
                    r#"{open} transform="rotate(90)" x="{}" y="{}">"#,
                    middle.1,
                    js_number(-(across + far))
                ),
            }
            .expect("string write");
            write!(out, "{}</text>", label(title)).expect("string write");
        }
        if let (Some(zero), Some((color, width))) = (axis.zero, &ink.baseline) {
            let at = js_number(zero);
            let line = if axis.side.vertical() {
                format!("M0 {at}H{w}")
            } else {
                format!("M{at} 0V{h}")
            };
            write!(
                out,
                r#"<path data-layer="baseline" d="{line}" fill="none" stroke="{}"{}/>"#,
                xml(color),
                stroke_width(*width)
            )
            .expect("string write");
        }
    }
    for note in &layout.notes {
        write!(
            out,
            r#"<text data-layer="note" x="{}" y="{}" text-anchor="{}" dominant-baseline="{}">{}</text>"#,
            js_number(note.x),
            js_number(note.y),
            note.anchor,
            note.baseline,
            label(&note.text)
        )
        .expect("string write");
    }
    if !layout.keys.is_empty() || layout.ramp.is_some() {
        legend(&mut out, layout, &ink);
    }
    out.push_str("</g>");
    out
}

/// The legend rows above the plot.
#[inline]
fn legend(out: &mut String, layout: &Layout, ink: &Ink) {
    let metrics = &layout.metrics;
    let row = layout.row_height();
    // The rows sit above whatever the axes need over the plot.
    let top = -layout.margin.top + 1.0;
    let middle = |index: usize| top + index as f64 * row + row / 2.0;
    write!(
        out,
        r#"<g data-layer="legend" font-size="{}""#,
        js_number(metrics.legend)
    )
    .expect("string write");
    if let Some(family) = &ink.legend_family {
        write!(out, r#" font-family="{}""#, xml(family)).expect("string write");
    }
    if let Some(weight) = ink.legend_weight {
        write!(out, r#" font-weight="{weight}""#).expect("string write");
    }
    out.push('>');
    let size = metrics.swatch;
    for key in &layout.keys {
        let y = middle(key.row);
        let Some(fill) = &key.fill else {
            write!(
                out,
                r#"<text x="{}" y="{}" dominant-baseline="middle">{}</text>"#,
                js_number(key.x),
                js_number(y),
                label(&key.label)
            )
            .expect("string write");
            continue;
        };
        let fill = xml(fill);
        match layout.swatch {
            "circle" => write!(
                out,
                r#"<circle cx="{}" cy="{}" r="{}" fill="{fill}"/>"#,
                js_number(key.x + size / 2.0),
                js_number(y),
                js_number(size / 2.0)
            ),
            "line" => write!(
                out,
                r#"<path d="M{} {}h{}" fill="none" stroke="{fill}" stroke-width="2"/>"#,
                js_number(key.x),
                js_number(y),
                js_number(size)
            ),
            _ => write!(
                out,
                r#"<rect x="{}" y="{}" width="{}" height="{}" fill="{fill}"/>"#,
                js_number(key.x),
                js_number(y - size / 2.0),
                js_number(size),
                js_number(size)
            ),
        }
        .expect("string write");
        write!(
            out,
            r#"<text x="{}" y="{}" dominant-baseline="middle">{}</text>"#,
            js_number(key.x + size + 5.0),
            js_number(y),
            label(&key.label)
        )
        .expect("string write");
    }
    if let Some(ramp) = &layout.ramp {
        let y = middle(ramp.row);
        let low = metrics.legend_width(&ramp.low);
        let step = (layout.plot.width - low - 10.0).clamp(4.0, 14.0);
        write!(
            out,
            r#"<text x="0" y="{}" dominant-baseline="middle">{}</text>"#,
            js_number(y),
            label(&ramp.low)
        )
        .expect("string write");
        let start = low + 5.0;
        for (index, stop) in ramp.stops.iter().enumerate() {
            write!(
                out,
                r#"<rect data-layer="ramp" x="{}" y="{}" width="{}" height="{}" fill="{}"/>"#,
                js_number(start + index as f64 * step),
                js_number(y - size / 2.0),
                js_number(step),
                js_number(size),
                xml(stop)
            )
            .expect("string write");
        }
        write!(
            out,
            r#"<text x="{}" y="{}" dominant-baseline="middle">{}</text>"#,
            js_number(start + ramp.stops.len() as f64 * step + 5.0),
            js_number(y),
            label(&ramp.high)
        )
        .expect("string write");
    }
    out.push_str("</g>");
}
