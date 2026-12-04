//! The chrome of a rect presentation, and the whole chart as one SVG.
//!
//! A host draws and animates the rectangles itself. Everything around them
//! (the axis line, tick labels and, under a theme, the backdrop, grid and
//! zero line) arrives as one group that is swapped whole when it changes.
use crate::scene::rect::{Look, Margin, Mark, Size, Ticks};
use semiotic_chart_core::semantic::js_number;
use semiotic_chart_core::xml;
use std::fmt::Write;

/// What a writer needs besides the marks.
pub struct Frame<'a> {
    pub look: &'a Look,
    pub plot: Size,
    pub margin: Margin,
    pub ticks: &'a Ticks,
    /// Whether value grid lines suit this chart. A heatmap's cells are its grid.
    pub grid: bool,
}

#[inline]
fn stroke_width(width: f64) -> String {
    if width == 1.0 {
        String::new()
    } else {
        format!(r#" stroke-width="{}""#, js_number(width))
    }
}

/// The `<g>` a host places under its marks.
#[inline]
pub fn chrome(frame: &Frame) -> String {
    let Frame {
        look,
        plot,
        margin,
        ticks,
        grid,
    } = frame;
    let (w, h) = (js_number(plot.width), js_number(plot.height));
    let mut out = String::from(r#"<g xmlns="http://www.w3.org/2000/svg" aria-hidden="true""#);
    let Some(theme) = look.theme() else {
        // The built-in look: the page's own text color and font.
        write!(
            out,
            r#" fill="currentColor" font-size="11"><path d="M0 0V{h}H{w}" fill="none" stroke="currentColor"/>"#
        )
        .expect("string write");
        for tick in &ticks.x {
            write!(
                out,
                r#"<text x="{}" y="{}" text-anchor="middle" dominant-baseline="auto">{}</text>"#,
                js_number(tick.at),
                js_number(plot.height + 17.0),
                xml(&tick.label)
            )
            .expect("string write");
        }
        for tick in &ticks.y {
            write!(
                out,
                r#"<text x="-5" y="{}" text-anchor="end" dominant-baseline="middle">{}</text>"#,
                js_number(tick.at),
                xml(&tick.label)
            )
            .expect("string write");
        }
        out.push_str("</g>");
        return out;
    };
    let (mode, axis, type_) = (theme.paint, &theme.axis, &theme.typography);
    let length = if axis.tick.visible {
        axis.tick.length
    } else {
        0.0
    };
    write!(
        out,
        r#" fill="{}" font-size="{}" font-family="{}">"#,
        xml(&theme.colors.text_secondary.attr(mode)),
        js_number(type_.tick_size),
        xml(&type_.tick_font_family.attr(mode))
    )
    .expect("string write");
    if let Some(background) = &theme.colors.background {
        write!(
            out,
            r#"<rect data-layer="background" x="{}" y="{}" width="{}" height="{}" fill="{}"/>"#,
            js_number(-margin.left),
            js_number(-margin.top),
            js_number(plot.width + margin.left + margin.right),
            js_number(plot.height + margin.top + margin.bottom),
            xml(&background.attr(mode))
        )
        .expect("string write");
    }
    if axis.grid.visible && *grid {
        write!(
            out,
            r#"<g data-layer="grid" fill="none" stroke="{}"{}"#,
            xml(&axis.grid.color.attr(mode)),
            stroke_width(axis.grid.width)
        )
        .expect("string write");
        if let Some(dash) = &axis.grid.dash {
            write!(out, r#" stroke-dasharray="{}""#, dash.attr()).expect("string write");
        }
        out.push('>');
        for tick in &ticks.y {
            write!(out, r#"<path d="M0 {}H{w}"/>"#, js_number(tick.at)).expect("string write");
        }
        out.push_str("</g>");
    }
    if axis.line.visible {
        write!(
            out,
            r#"<path d="M0 0V{h}H{w}" fill="none" stroke="{}"{}/>"#,
            xml(&axis.line.color.attr(mode)),
            stroke_width(axis.line.width)
        )
        .expect("string write");
    }
    let tick_stroke = format!(
        r#"fill="none" stroke="{}"{}"#,
        xml(&axis.tick.color.attr(mode)),
        stroke_width(axis.tick.width)
    );
    for tick in &ticks.x {
        let at = js_number(tick.at);
        if length > 0.0 {
            write!(
                out,
                r#"<path d="M{at} {h}v{}" {tick_stroke}/>"#,
                js_number(length)
            )
            .expect("string write");
        }
        write!(
            out,
            r#"<text x="{at}" y="{}" text-anchor="middle" dominant-baseline="auto">{}</text>"#,
            js_number(plot.height + length + 3.0 + type_.tick_size),
            xml(&tick.label)
        )
        .expect("string write");
    }
    for tick in &ticks.y {
        let at = js_number(tick.at);
        if length > 0.0 {
            write!(
                out,
                r#"<path d="M0 {at}h{}" {tick_stroke}/>"#,
                js_number(-length)
            )
            .expect("string write");
        }
        write!(
            out,
            r#"<text x="{}" y="{at}" text-anchor="end" dominant-baseline="middle">{}</text>"#,
            js_number(-(length + 3.0)),
            xml(&tick.label)
        )
        .expect("string write");
    }
    if let Some(zero) = ticks.zero.filter(|_| axis.baseline.visible) {
        write!(
            out,
            r#"<path data-layer="baseline" d="M0 {}H{w}" fill="none" stroke="{}"{}/>"#,
            js_number(zero),
            xml(&axis.baseline.color.attr(mode)),
            stroke_width(axis.baseline.width)
        )
        .expect("string write");
    }
    out.push_str("</g>");
    out
}

/// The accessible name a host gives a mark.
#[inline]
pub fn name(mark: &Mark, columns: &[String]) -> String {
    mark.label.clone().unwrap_or_else(|| {
        let parts: Vec<_> = columns
            .iter()
            .zip(&mark.cells)
            .map(|(column, cell)| format!("{column} {cell}"))
            .collect();
        parts.join(", ")
    })
}

/// The chart as a standalone SVG: the same chrome and the same rectangles a
/// browser host draws, with each mark's accessible name.
#[inline]
pub fn document(
    frame: &Frame,
    title: &str,
    description: &str,
    columns: &[String],
    marks: &[&Mark],
) -> String {
    let Frame { plot, margin, .. } = frame;
    let (width, height) = (
        js_number(plot.width + margin.left + margin.right),
        js_number(plot.height + margin.top + margin.bottom),
    );
    let mut out = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" role="group" aria-label="{}" width="{width}" height="{height}" viewBox="{} {} {width} {height}"><title>{}</title><desc>{}</desc>"#,
        xml(title),
        js_number(-margin.left),
        js_number(-margin.top),
        xml(title),
        xml(description)
    );
    out.push_str(&chrome(frame).replacen(r#" xmlns="http://www.w3.org/2000/svg""#, "", 1));
    out.push_str(r#"<g data-layer="marks">"#);
    for mark in marks {
        write!(
            out,
            r#"<rect role="img" tabindex="0" data-source-id="{}" x="{}" y="{}" width="{}" height="{}" fill="{}""#,
            xml(&mark.id),
            js_number(mark.x),
            js_number(mark.y),
            js_number(mark.width),
            js_number(mark.height),
            xml(&mark.fill)
        )
        .expect("string write");
        if let Some(paint) = &mark.paint {
            let text = [("stroke", &paint.stroke), ("stroke-dasharray", &paint.dash)];
            for (attribute, value) in text {
                if let Some(value) = value {
                    write!(out, r#" {attribute}="{}""#, xml(value)).expect("string write");
                }
            }
            let numbers = [
                ("stroke-width", paint.stroke_width),
                ("stroke-opacity", paint.stroke_opacity),
                ("fill-opacity", paint.fill_opacity),
            ];
            for (attribute, value) in numbers {
                if let Some(value) = value {
                    write!(out, r#" {attribute}="{}""#, js_number(value)).expect("string write");
                }
            }
            if let Some(state) = paint.state {
                write!(out, r#" data-state="{state}""#).expect("string write");
            }
        }
        write!(out, r#" aria-label="{}"/>"#, xml(&name(mark, columns))).expect("string write");
    }
    out.push_str("</g></svg>");
    out
}
