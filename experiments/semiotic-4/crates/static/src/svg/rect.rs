//! The chrome of a rect presentation, and the whole chart as one SVG.
//!
//! A host draws and animates the rectangles itself. Everything around them
//! (the axis line, tick labels and, under a theme, the backdrop, grid and
//! zero line) arrives as one group that is swapped whole when it changes.
use crate::scene::frame::{fit, place_legend, Key, Metrics};
use crate::scene::rect::{Look, Margin, Mark, Scene, Size, Ticks};
use crate::svg::frame::label;
use semiotic_chart_core::semantic::js_number;
use semiotic_chart_core::xml;
use std::fmt::Write;

/// The height a legend row takes above the plot in `look`.
#[inline]
pub fn legend_height(look: &Look) -> f64 {
    Metrics::of(look.theme()).row_height()
}

/// A swatch's paint as an SVG attribute every host admits. The built-in
/// look colors a category `hsl(h s% l%)` and a heatmap cell `rgb(r g b)`,
/// which a Canvas paints as written and a host's SVG allowlist does not
/// pass, so both are written as hex.
#[inline]
fn swatch(fill: &str) -> String {
    let rgb = || {
        let inner = fill.strip_prefix("rgb(")?.strip_suffix(')')?;
        let mut parts = inner.split_whitespace();
        let mut channel = || -> Option<u8> {
            let part: f64 = parts.next()?.parse().ok()?;
            Some(part.round().clamp(0.0, 255.0) as u8)
        };
        let (red, green, blue) = (channel()?, channel()?, channel()?);
        Some(format!("#{red:02x}{green:02x}{blue:02x}"))
    };
    let hex = || {
        let inner = fill.strip_prefix("hsl(")?.strip_suffix(')')?;
        let mut parts = inner.split_whitespace();
        let hue: f64 = parts.next()?.parse().ok()?;
        let mut share = || -> Option<f64> {
            let part: f64 = parts.next()?.strip_suffix('%')?.parse().ok()?;
            Some(part / 100.0)
        };
        let (saturation, light) = (share()?, share()?);
        let spread = saturation * light.min(1.0 - light);
        let channel = |offset: f64| {
            let at = (offset + hue / 30.0) % 12.0;
            let value = light - spread * (at - 3.0).min(9.0 - at).clamp(-1.0, 1.0);
            (value * 255.0).round().clamp(0.0, 255.0) as u8
        };
        Some(format!(
            "#{:02x}{:02x}{:02x}",
            channel(0.0),
            channel(8.0),
            channel(4.0)
        ))
    };
    hex().or_else(rgb).unwrap_or_else(|| fill.to_owned())
}

/// One row of `(label, fill)` legend entries above the plot, as the last
/// layer of the chrome. Entries that do not fit are counted, not dropped
/// in silence.
#[inline]
fn legend(out: &mut String, frame: &Frame) {
    if frame.legend.is_empty() {
        return;
    }
    let theme = frame.look.theme();
    let metrics = Metrics::of(theme);
    let entries: Vec<(&str, &str)> = frame
        .legend
        .iter()
        .map(|(label, fill)| (label.as_str(), fill.as_str()))
        .collect();
    let (keys, _) = place_legend(&entries, &metrics, frame.plot.width, 1);
    let y = -frame.margin.top + 1.0 + metrics.row_height() / 2.0;
    write!(
        out,
        r#"<g data-layer="legend" font-size="{}""#,
        js_number(metrics.legend)
    )
    .expect("string write");
    if let Some(theme) = theme {
        let (mode, type_) = (theme.paint, &theme.typography);
        write!(
            out,
            r#" font-family="{}""#,
            xml(&type_.legend_font_family.attr(mode))
        )
        .expect("string write");
        if type_.legend_weight != 400 {
            write!(out, r#" font-weight="{}""#, type_.legend_weight).expect("string write");
        }
    }
    out.push('>');
    let size = metrics.swatch;
    for Key {
        x,
        label: text,
        fill,
        ..
    } in &keys
    {
        // Widths are estimates; a hundredth of a pixel is all a place needs.
        let mut at = (*x * 100.0).round() / 100.0;
        if let Some(fill) = fill {
            write!(
                out,
                r#"<rect x="{}" y="{}" width="{}" height="{}" fill="{}"/>"#,
                js_number(at),
                js_number(y - size / 2.0),
                js_number(size),
                js_number(size),
                xml(&swatch(fill))
            )
            .expect("string write");
            at += size + 5.0;
        }
        write!(
            out,
            r#"<text x="{}" y="{}" dominant-baseline="middle">{}</text>"#,
            js_number(at),
            js_number(y),
            label(text)
        )
        .expect("string write");
    }
    out.push_str("</g>");
}

/// What a writer needs besides the marks.
pub struct Frame<'a> {
    pub look: &'a Look,
    pub plot: Size,
    pub margin: Margin,
    pub ticks: &'a Ticks,
    /// Whether value grid lines suit this chart. A heatmap's cells are its grid.
    pub grid: bool,
    /// A categorical histogram's `(label, fill)` entries, in palette order.
    /// The margin's top already holds their row.
    pub legend: &'a [(String, String)],
    /// Whether the bottom and the left axis are drawn.
    pub axes: (bool, bool),
    /// The bottom and the left axis's title, each with the room its tick
    /// labels take before it. The margin already holds the title.
    pub titles: [Option<(&'a str, f64)>; 2],
}

/// The room an axis title takes past the tick labels in `look`.
#[inline]
pub fn title_room(look: &Look) -> f64 {
    Metrics::of(look.theme()).label + 6.0
}

/// The axis line: the left and bottom edges of the plot, as far as each
/// axis is drawn.
#[inline]
fn axis_path(frame: &Frame) -> Option<String> {
    let (w, h) = (js_number(frame.plot.width), js_number(frame.plot.height));
    match frame.axes {
        (true, true) => Some(format!("M0 0V{h}H{w}")),
        (true, false) => Some(format!("M0 {h}H{w}")),
        (false, true) => Some(format!("M0 0V{h}")),
        (false, false) => None,
    }
}

/// The titles of the axes that are drawn, past their tick labels.
#[inline]
fn titles(out: &mut String, frame: &Frame) {
    let theme = frame.look.theme();
    let metrics = Metrics::of(theme);
    let fill = theme.map_or_else(
        || "currentColor".to_owned(),
        |theme| theme.colors.text.attr(theme.paint),
    );
    let open = format!(
        r#"<text data-layer="axis-title" fill="{}" font-size="{}" text-anchor="middle""#,
        xml(&fill),
        js_number(metrics.label)
    );
    let Size { width, height } = frame.plot;
    if let (true, Some((title, band))) = (frame.axes.0, frame.titles[0]) {
        write!(
            out,
            r#"{open} x="{}" y="{}">{}</text>"#,
            js_number(width / 2.0),
            js_number(height + band + metrics.label - 2.0),
            label(&fit(title, metrics.label, false, width))
        )
        .expect("string write");
    }
    if let (true, Some((title, band))) = (frame.axes.1, frame.titles[1]) {
        // Turned to read upward: the text's own x runs up the page.
        write!(
            out,
            r#"{open} transform="rotate(-90)" x="{}" y="{}">{}</text>"#,
            js_number(-height / 2.0),
            js_number(-(band + 4.0)),
            label(&fit(title, metrics.label, false, height))
        )
        .expect("string write");
    }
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
        axes,
        ..
    } = frame;
    let (w, h) = (js_number(plot.width), js_number(plot.height));
    let line = axis_path(frame);
    // An axis that is not drawn has no ticks either.
    let none = Vec::new();
    let across = if axes.0 { &ticks.x } else { &none };
    let along = if axes.1 { &ticks.y } else { &none };
    let mut out = String::from(r#"<g xmlns="http://www.w3.org/2000/svg" aria-hidden="true""#);
    let Some(theme) = look.theme() else {
        // The built-in look: the page's own text color and font.
        out.push_str(r#" fill="currentColor" font-size="11">"#);
        if let Some(line) = &line {
            write!(
                out,
                r#"<path d="{line}" fill="none" stroke="currentColor"/>"#
            )
            .expect("string write");
        }
        for tick in across {
            write!(
                out,
                r#"<text x="{}" y="{}" text-anchor="middle" dominant-baseline="auto">{}</text>"#,
                js_number(tick.at),
                js_number(plot.height + 17.0),
                label(&tick.label)
            )
            .expect("string write");
        }
        for tick in along {
            write!(
                out,
                r#"<text x="-5" y="{}" text-anchor="end" dominant-baseline="middle">{}</text>"#,
                js_number(tick.at),
                label(&tick.label)
            )
            .expect("string write");
        }
        titles(&mut out, frame);
        legend(&mut out, frame);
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
        for tick in along {
            write!(out, r#"<path d="M0 {}H{w}"/>"#, js_number(tick.at)).expect("string write");
        }
        out.push_str("</g>");
    }
    if let Some(line) = line.filter(|_| axis.line.visible) {
        write!(
            out,
            r#"<path d="{line}" fill="none" stroke="{}"{}/>"#,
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
    for tick in across {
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
            label(&tick.label)
        )
        .expect("string write");
    }
    for tick in along {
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
            label(&tick.label)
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
    titles(&mut out, frame);
    legend(&mut out, frame);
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
    scene: &Scene,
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
    let mut connectors = scene.waterfall_connectors().peekable();
    if connectors.peek().is_some() {
        out.push_str(r##"<g data-layer="connectors" aria-hidden="true" pointer-events="none" stroke="#355c66" stroke-width="1">"##);
        for (x1, x2, balance) in connectors {
            let y = js_number(balance);
            write!(
                out,
                r#"<line x1="{}" x2="{}" y1="{y}" y2="{y}"/>"#,
                js_number(x1),
                js_number(x2)
            )
            .expect("string write");
        }
        out.push_str("</g>");
    }
    out.push_str(r#"<g data-layer="marks">"#);
    for mark in scene.marks() {
        let tile = mark
            .paint
            .as_ref()
            .and_then(|style| style.tile.as_ref())
            .map(|tile| tile.svg_in(&mut out, &mark.fill, mark.y, mark.height));
        write!(
            out,
            r#"<rect role="img" tabindex="0" data-source-id="{}" x="{}" y="{}" width="{}" height="{}" fill="{}""#,
            xml(&mark.id),
            js_number(mark.x),
            js_number(mark.y),
            js_number(mark.width),
            js_number(mark.height),
            xml(tile.as_deref().unwrap_or(&mark.fill))
        )
        .expect("string write");
        let corner = frame.look.theme().map_or(0., |t| t.marks.bar.corner_radius);
        if corner > 0. {
            write!(
                out,
                r#" rx="{}""#,
                js_number(corner.min(mark.width / 2.).min(mark.height / 2.))
            )
            .unwrap();
        }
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
                (
                    "fill-opacity",
                    if tile.is_some() {
                        paint.tile_opacity
                    } else {
                        paint.fill_opacity
                    },
                ),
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
