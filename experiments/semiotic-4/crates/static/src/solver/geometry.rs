//! Plot-relative geometry used by both accessible readings and SVG ink.
use super::*;
use crate::scene::frame::text_width;
use crate::svg::frame::{chrome, label};
use ir::{Rect, Shape as Anchor};
use semiotic_chart_core::theme::Painted;
use semiotic_chart_core::MAX_OUTPUT_BYTES;
use std::{f64::consts::FRAC_PI_2, fmt::Write};
use style::ink;

fn envelope(points: impl IntoIterator<Item = [f64; 2]>) -> Rect {
    let mut x = f64::INFINITY;
    let mut y = x;
    let mut right = -x;
    let mut bottom = right;
    for [a, b] in points {
        x = x.min(a);
        y = y.min(b);
        right = right.max(a);
        bottom = bottom.max(b);
    }
    Rect {
        x,
        y,
        width: right - x,
        height: bottom - y,
    }
}

pub(super) fn polar([x, y]: [f64; 2], r: f64, angle: f64) -> [f64; 2] {
    [x + r * angle.cos(), y + r * angle.sin()]
}

pub fn bounds(shape: &Shape) -> Rect {
    match *shape {
        Shape::Rect {
            x,
            y,
            width,
            height,
        } => Rect {
            x,
            y,
            width,
            height,
        },
        Shape::Point { x, y, radius: r } => Rect {
            x: x - r,
            y: y - r,
            width: 2. * r,
            height: 2. * r,
        },
        Shape::Path { ref points, .. } => envelope(points.iter().copied()),
        Shape::Polygon { ref rings } => envelope(rings[0].iter().copied()),
        Shape::Text {
            center: [x, y],
            width,
            height,
            ..
        } => Rect {
            x: x - width / 2.,
            y: y - height / 2.,
            width,
            height,
        },
        Shape::Sector {
            center,
            inner,
            outer,
            start,
            end,
        } => {
            let first = (start / FRAC_PI_2).ceil() as i32;
            let extrema = (first..first + 4)
                .map(|i| i as f64 * FRAC_PI_2)
                .take_while(|a| *a < end);
            // Match solver-geometry.mjs at the bounds only. Different sin/cos
            // implementations can otherwise disagree on the same reading.
            let coord = |v: f64| (v * 1e9 + 0.5).floor() / 1e9;
            envelope(
                [start, end]
                    .into_iter()
                    .chain(extrema)
                    .flat_map(|a| [polar(center, inner, a), polar(center, outer, a)])
                    .map(|point| point.map(coord)),
            )
        }
    }
}

/// A region's name, and how far it stands in from the plot's corner, in pixels.
const REGION_TEXT: f64 = 12.;
const REGION_PAD: f64 = 6.;

impl Drawing<'_> {
    pub fn shape(&self, m: &Mark) -> Option<Anchor> {
        let point = self.size("point");
        match m.shape {
            Shape::Point { x, y, radius } => {
                let r = match m.role {
                    "observation"
                        if self.chart == "quadrant" && self.data["pointRadius"].is_null() =>
                    {
                        radius.min(point * radius / 3.)
                    }
                    "observation" if self.chart == "scatterplot-matrix" => {
                        radius.min(point * 2. / 3.)
                    }
                    "outlier" if self.data["outlierRadius"].is_number() => radius,
                    "prefix" | "node" | "source" | "target" | "member" | "place" | "outlier" => {
                        radius.min(point)
                    }
                    "internal" | "boundary" => radius.min(point * 2. / 3.),
                    "symbol" => {
                        radius
                            * (self.size("symbol")
                                / (self.plot.width.min(self.plot.height) / 2.).min(16.))
                            .min(1.)
                    }
                    _ => radius,
                };
                return (r > 0. || self.chart == "bubble").then_some(Anchor::Point {
                    x,
                    y,
                    radius: r,
                });
            }
            Shape::Sector {
                start,
                end,
                outer,
                inner,
                ..
            } if start == end || outer <= inner => return None,
            _ => {}
        }
        let Rect {
            mut x,
            mut y,
            mut width,
            mut height,
        } = bounds(&m.shape);
        if matches!(m.role, "rise" | "fall") && height == 0. {
            height = self.size("edge").min(self.plot.height);
            y = (y - height / 2.).clamp(0., self.plot.height - height);
        }
        if let Shape::Path { ref points, .. } = m.shape {
            if points.len() == 1 {
                let r = point * 2. / 3.;
                x -= r;
                y -= r;
                width = 2. * r;
                height = 2. * r;
            }
        }
        if m.role == "tile" || matches!(&m.shape,Shape::Path{closed:false,points} if points.len()>1)
        {
            let pad = if m.role == "tile" {
                0.
            } else if m.role == "range" {
                point
            } else {
                self.size("stroke") / 2.
            };
            let right = (x + width + pad).min(self.plot.width);
            let bottom = (y + height + pad).min(self.plot.height);
            x = (x - pad).max(0.);
            y = (y - pad).max(0.);
            width = right - x;
            height = bottom - y;
        }
        Some(Anchor::Rect {
            x,
            y,
            width,
            height,
        })
    }

    pub fn color(
        &self,
        m: &Mark,
        index: usize,
        rows: &[Row],
        look: &Look,
        layout: &Layout,
    ) -> String {
        if let Some(theme) = look.theme() {
            match m.role {
                "quadrant" => {
                    return theme
                        .category(
                            usize::from(m.key[0] == "right") + 2 * usize::from(m.key[1] == "lower"),
                        )
                        .attr(theme.paint)
                }
                "observation" if self.chart == "quadrant" && !self.grouped => {
                    return ink(look, "text", "")
                }
                "distribution" => return ink(look, "grid", ""),
                "axis" => return ink(look, "edge", ""),
                "rise" | "fall" => return ink(look, m.role, ""),
                "wick" => return ink(look, "text", ""),
                "range" => return ink(look, "series", ""),
                "track" | "cost-ring" => return ink(look, "neutral", ""),
                "tile" => return ink(look, if index == 0 { "surface" } else { "grid" }, ""),
                _ => {
                    let slot = if m.role == "observation" && !self.grouped {
                        0
                    } else {
                        index
                    };
                    if let Some(color) = layout.series.get(slot) {
                        return color.clone();
                    }
                }
            }
        }
        match m.role {
            "quadrant" => match (m.key[0].as_str(), m.key[1].as_str()) {
                ("left", "upper") => "#c5ddd4",
                ("left", _) => "#d9c9b0",
                (_, "upper") => "#c9d4e4",
                _ => "#e4d0c9",
            },
            "observation" if !self.grouped => "#267582",
            "range" => "#267582",
            "distribution" => "#c5d5dc",
            "axis" => "#829da1",
            "rise" => "#1f7a4d",
            "fall" => "#a33b3b",
            "wick" => "#16323d",
            "track" | "cost-ring" => "#a9b7bc",
            "tile" => {
                if (m.key[1].parse::<i64>().unwrap() + m.key[2].parse::<i64>().unwrap()) % 2 == 0 {
                    "#adced0"
                } else {
                    "#cddfdd"
                }
            }
            "region" => {
                return frame::region_color(
                    layout,
                    index,
                    number(&rows[0].cells[1]),
                    self.region_domain.unwrap(),
                )
            }
            _ => frame::palette(self.chart, index, list(&self.data["series"]).len()),
        }
        .to_owned()
    }

    /// The lines where the four regions meet, and the name of each region in
    /// its outer corner. A name its region has no room for is left out.
    pub fn divide(&self, out: &mut String, look: &Look, layout: &Layout) {
        let Shape::Rect { width, height, .. } = self.scene.marks[0].shape else {
            return;
        };
        let Size {
            width: right,
            height: bottom,
        } = self.plot;
        if self.data["centerLines"].as_bool().unwrap_or(self.grouped) {
            write!(
                out,
                r#"<path data-role="center-lines" d="M{width} 0L{width} {bottom}M0 {height}L{right} {height}" fill="none" stroke="{}" stroke-width="{}"/>"#,
                ink(look, "edge", "#829da1"),
                self.size("stroke").min(1.)
            )
            .unwrap();
        }
        for (key, x, y, w, h, anchor, baseline) in [
            (
                "topLeft", REGION_PAD, REGION_PAD, width, height, "start", "hanging",
            ),
            (
                "topRight",
                right - REGION_PAD,
                REGION_PAD,
                right - width,
                height,
                "end",
                "hanging",
            ),
            (
                "bottomLeft",
                REGION_PAD,
                bottom - REGION_PAD,
                width,
                bottom - height,
                "start",
                "auto",
            ),
            (
                "bottomRight",
                right - REGION_PAD,
                bottom - REGION_PAD,
                right - width,
                bottom - height,
                "end",
                "auto",
            ),
        ] {
            let text = name(&self.data["quadrants"][key]);
            if text.is_empty()
                || h < REGION_TEXT + 2. * REGION_PAD
                || text_width(text, REGION_TEXT, layout.metrics.fixed_ticks) > w - 2. * REGION_PAD
            {
                continue;
            }
            write!(
                out,
                r#"<text data-role="quadrant-label" x="{x}" y="{y}" fill="{}" font-size="{REGION_TEXT}" text-anchor="{anchor}" dominant-baseline="{baseline}">{}</text>"#,
                ink(look, "text", "#182831"),
                label(text)
            )
            .unwrap();
        }
    }

    pub fn guides(&self, out: &mut String, look: &Look) {
        let color = ink(look, "text", "#182831");
        if let Some(layout) = &self.scene.gauge {
            if let Shape::Sector {
                center, end, outer, ..
            } = self.scene.marks[1].shape
            {
                gauge::draw(
                    out,
                    layout,
                    center,
                    end,
                    outer,
                    number(&self.data["rows"][0]["value"]),
                    &color,
                );
            }
        } else if self.chart == "funnel" && self.data["orientation"].is_string() {
            let vertical = self.data["orientation"] == "vertical";
            for (i, m) in self.scene.marks.iter().enumerate() {
                let Rect {
                    x,
                    y,
                    width: w,
                    height: h,
                } = bounds(&m.shape);
                if i > 0 {
                    let Rect {
                        x: a,
                        y: b,
                        width: c,
                        height: d,
                    } = bounds(&self.scene.marks[i - 1].shape);
                    if vertical && y > b {
                        write!(out,r#"<svg x="{x}" y="{b}" width="{w}" height="{}" overflow="hidden"><path stroke="{color}" opacity="0.32" d=""#,y-b).unwrap();
                        let mut at = b - y;
                        while at < w {
                            write!(out, "M{at} {}L{} 0", y - b, at + y - b).unwrap();
                            at += 6.;
                        }
                        out.push_str("\"/></svg>");
                    } else if !vertical {
                        write!(
                            out,
                            r#"<path d="M{a} {}h{c}L{} {y}H{x}Z" fill="{color}" opacity="0.22"/>"#,
                            b + d,
                            x + w
                        )
                        .unwrap();
                    }
                }
                let (cx, cy) = if vertical {
                    (x + w / 2., y + h + 12.)
                } else {
                    ((self.plot.width * 0.25).min(110.) / 2., y + h / 2.)
                };
                write!(out,r#"<text data-role="stage-label" x="{cx}" y="{cy}" font-size="13" text-anchor="middle" dominant-baseline="middle" fill="{color}">{}</text>"#,label(&m.key[0])).unwrap();
            }
        }
    }

    pub fn paint(
        &self,
        out: &mut String,
        m: &Mark,
        anchor: Option<Anchor>,
        paint: Paint,
        rows: &[Row],
        state: impl Fn(usize) -> Option<semiotic_chart_core::theme::DataState>,
        look: &Look,
    ) -> Result<()> {
        let Some(anchor) = anchor else { return Ok(()) };
        // A hue on the chart means a category, so the regions carry none.
        if m.role == "quadrant" && self.grouped {
            return Ok(());
        }
        let rule = paint.rule;

        let stroke = match m.role {
            "axis" => self.size("stroke").min(1.),
            "wick" => self.size("edge").min(self.candle_width),
            "range" => self.size("edge"),
            _ => self.size("stroke"),
        };
        let open = m.role == "cost-ring"
            || matches!(&m.shape,Shape::Path{points,closed:false} if points.len()>1);
        let outline = matches!(m.role, "tile" | "quartiles")
            || matches!(
                anchor,
                Anchor::Rect { width: 0., .. } | Anchor::Rect { height: 0., .. }
            );
        let alpha = if self.chart == "area" {
            0.65
        } else if m.role == "density" && self.data["showIQR"] == true && !open {
            0.35
        } else if m.role == "density" && !self.data["ridge"].is_null() && !open {
            // A ridge in front lets the one behind it show.
            0.7
        } else if m.role == "quartiles" {
            // Keep the median visible in the same series ink as the box.
            0.2
        } else if m.role == "quadrant" && look.theme().is_some() {
            0.22
        } else if m.role == "quadrant" && self.data["centerLines"] == true {
            0.32
        } else {
            1.
        };
        group(
            out,
            m.role,
            paint,
            open,
            outline.then(|| paint.fill()),
            stroke,
            alpha,
            &m.shape,
        );
        if rows.len() == 1 {
            write!(out, r#" data-source-id="{}""#, label(&rows[0].id)).unwrap();
            if let Some(trace) = paint.bar_trace {
                write!(
                    out,
                    r#" data-bar-trace="{}" data-value="{}""#,
                    label(&trace.to_string()),
                    rows[0].cells[1]
                )
                .unwrap();
            }
        }
        out.push('>');
        // Many authored readings can share a single painted path. Keep the
        // links on descriptions instead of adding phantom point marks.
        for (i, row) in rows.iter().enumerate() {
            let cell = |v: &Value| {
                label(
                    &v.as_f64()
                        .map(ir::js_number)
                        .unwrap_or_else(|| name(v).into()),
                )
            };
            let mut text = format!("{} · {}", cell(&row.cells[0]), cell(&row.cells[1]));
            if let Some(value) =
                state(i).filter(|s| *s != semiotic_chart_core::theme::DataState::Settled)
            {
                text.push_str(" · ");
                text.push_str(value.as_str());
            }
            if rows.len() == 1 {
                write!(out, "<title>{text}</title>").unwrap();
            } else {
                write!(
                    out,
                    r#"<desc data-source-id="{}">{text}</desc>"#,
                    label(&row.id)
                )
                .unwrap();
            }
        }
        match (&m.shape, anchor) {
            (_, Anchor::Point { x, y, radius }) => {
                let radius = if m.role == "observation" {
                    rule.and_then(|r| r.radius).unwrap_or(radius)
                } else {
                    radius
                };
                write!(out, r#"<circle cx="{x}" cy="{y}" r="{radius}"/>"#).unwrap()
            }
            (
                Shape::Rect { .. },
                Anchor::Rect {
                    x,
                    y,
                    width,
                    height,
                },
            ) => {
                let r = look
                    .theme()
                    .map_or(0., |t| t.marks.bar.corner_radius)
                    .min(width / 2.)
                    .min(height / 2.);
                let round = if r > 0. {
                    format!(r#" rx="{r}""#)
                } else {
                    String::new()
                };
                write!(
                    out,
                    r#"<rect x="{x}" y="{y}" width="{width}" height="{height}"{round}/>"#
                )
                .unwrap();
                if m.role == "tile" && width >= 75. && height >= 18. {
                    write!(out,r##"<text x="{}" y="{}" stroke="none" fill="{}" font-size="12" text-anchor="middle" dominant-baseline="central">{}</text>"##,x+width/2.,y+height/2.,ink(look,"text","#182831"),label(&m.key[..3].join("/"))).unwrap();
                }
            }
            (Shape::Path { points, .. }, _) if points.len() == 1 => {
                let [x, y] = points[0];
                write!(
                    out,
                    r#"<circle cx="{x}" cy="{y}" r="{}"/>"#,
                    self.size("point") * 2. / 3.
                )
                .unwrap();
            }
            (Shape::Path { points, closed }, _) => {
                out.push_str("<path d=\"");
                let corner = look.theme().map_or(0., |t| t.marks.bar.corner_radius);
                if *closed && corner > 0. && points.len() > 2 {
                    for (i, &[x, y]) in points.iter().enumerate() {
                        let toward = |[u, v]: [f64; 2]| {
                            let f = (corner / (u - x).hypot(v - y)).min(0.5);
                            [x + (u - x) * f, y + (v - y) * f]
                        };
                        let [a, b] = toward(points[(i + points.len() - 1) % points.len()]);
                        let [c, d] = toward(points[(i + 1) % points.len()]);
                        write!(
                            out,
                            "{}{a} {b}Q{x} {y} {c} {d}",
                            if i == 0 { "M" } else { "L" }
                        )
                        .unwrap();
                    }
                    out.push('Z');
                } else {
                    trace(out, points, *closed);
                }
                out.push_str("\"/>");
                if m.role == "range" {
                    // Each end is a dot, so an interval of no length is still seen.
                    let r = rule.and_then(|r| r.radius).unwrap_or(self.size("point"));
                    let color = paint.fill();
                    let tile = rule.and_then(|s| {
                        s.texture
                            .as_ref()
                            .filter(|_| !open && color != "none")
                            .map(|t| t.tile(s.fill_opacity).svg(out, color))
                    });
                    let fill = tile.as_deref().unwrap_or(color);
                    for [x, y] in points {
                        write!(
                            out,
                            r#"<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="none"/>"#
                        )
                        .unwrap();
                    }
                }
            }
            (Shape::Polygon { rings }, _) => {
                out.push_str("<path d=\"");
                for ring in rings {
                    trace(out, ring, true);
                }
                out.push_str("\"/>");
            }
            (Shape::Sector { start, end, .. }, _)
                if self
                    .scene
                    .gauge
                    .as_ref()
                    .is_some_and(|g| g.corner_radius > 0.)
                    && end - start < std::f64::consts::TAU - 1e-10 =>
            {
                let clip = (m.role == "reading").then(|| &self.scene.marks[0].shape);
                gauge::rounded(
                    out,
                    &m.shape,
                    self.scene.gauge.as_ref().unwrap().corner_radius,
                    clip,
                );
            }
            (
                Shape::Sector {
                    center,
                    inner,
                    outer,
                    start,
                    end,
                },
                _,
            ) => {
                let mid = (start + end) / 2.;
                let [cx, cy] = *center;
                let [x, y] = polar(*center, *outer, *start);
                write!(out, r#"<path d="M{x} {y}"#).unwrap();
                // Two arcs per rim also cover a complete one-slice circle.
                for a in [mid, *end] {
                    let [x, y] = polar(*center, *outer, a);
                    write!(out, "A{outer} {outer} 0 0 1 {x} {y}").unwrap();
                }
                if *inner > 0. {
                    let [x, y] = polar(*center, *inner, *end);
                    write!(out, "L{x} {y}").unwrap();
                    for a in [mid, *start] {
                        let [x, y] = polar(*center, *inner, a);
                        write!(out, "A{inner} {inner} 0 0 0 {x} {y}").unwrap();
                    }
                } else {
                    write!(out, "L{cx} {cy}").unwrap();
                }
                out.push_str("Z\"/>");
            }
            (
                Shape::Text { text, size, .. },
                Anchor::Rect {
                    x,
                    y,
                    width,
                    height,
                },
            ) => {
                // A server can substitute a different font. The measured rectangle
                // is authoritative even if a rasterizer ignores textLength.
                write!(out, r#"<svg x="{x}" y="{y}" width="{width}" height="{height}" overflow="hidden"><text x="{}" y="{}" font-size="{size}" text-anchor="middle" dominant-baseline="central" textLength="{width}" lengthAdjust="spacingAndGlyphs">{}</text></svg>"#,width/2.,height/2.,label(text)).unwrap();
            }
            _ => return Err("invalidInput"),
        }
        out.push_str("</g>");
        if out.len() > MAX_OUTPUT_BYTES {
            return Err("outputTooLarge");
        }
        Ok(())
    }
}

/// The series or role supplies the base ink. A rule can override each
/// channel independently without changing the source or the fitted layout.
#[derive(Clone, Copy)]
pub struct Paint<'a> {
    pub color: &'a str,
    pub rule: Option<&'a Painted>,
    pub bar_trace: Option<&'a Value>,
}

impl<'a> Paint<'a> {
    fn fill(self) -> &'a str {
        self.rule
            .and_then(|style| style.fill.as_deref())
            .unwrap_or(self.color)
    }
}

pub fn group(
    out: &mut String,
    role: &str,
    paint: Paint,
    open: bool,
    outline: Option<&str>,
    width: f64,
    alpha: f64,
    shape: &Shape,
) {
    let rule = paint.rule;
    let color = paint.fill();
    let tile = rule.and_then(|s| {
        s.texture
            .as_ref()
            .filter(|_| !open && color != "none")
            .map(|t| {
                let rect = bounds(shape);
                t.tile(s.fill_opacity)
                    .svg_in(out, color, rect.y, rect.height)
            })
    });
    let fill = tile.as_deref().unwrap_or(color);
    let stroke = rule
        .and_then(|s| {
            if s.stroke_from_mark {
                Some(paint.color)
            } else {
                s.stroke.as_deref()
            }
        })
        .or(if open { Some(fill) } else { outline });
    let width = rule.and_then(|s| s.stroke_width).unwrap_or(width);
    write!(
        out,
        r#"<g data-role="{role}" stroke-width="{width}" fill="{}""#,
        if open { "none" } else { fill }
    )
    .unwrap();
    if let Some(stroke) = stroke {
        write!(out, r#" stroke="{stroke}""#).unwrap();
    }
    let opacity = rule.and_then(|s| s.opacity).unwrap_or(1.);
    if let Some(s) = rule {
        use semiotic_chart_core::theme::DataState;
        if s.state != DataState::Settled {
            let state = if s.state == DataState::Pending {
                "pending"
            } else {
                "projected"
            };
            write!(out, r#" data-state="{state}""#).unwrap();
        }
    }
    let fa = if tile.is_some() {
        opacity
    } else {
        opacity * rule.and_then(|s| s.fill_opacity).unwrap_or(alpha)
    };
    let sa = opacity * rule.and_then(|s| s.stroke_opacity).unwrap_or(1.);
    if fa != 1. {
        write!(out, r#" fill-opacity="{fa}""#).unwrap()
    }
    if sa != 1. {
        write!(out, r#" stroke-opacity="{sa}""#).unwrap()
    }
    if let Some(dash) = rule
        .and_then(|s| s.dash.as_deref())
        .or((role == "residual").then_some("4 3"))
    {
        write!(out, r#" stroke-dasharray="{dash}""#).unwrap()
    }
}

pub fn dot(out: &mut String, row: &Row, rule: &Painted, color: &str, point: f64) -> Result<()> {
    if let Some(Anchor::Point { x, y, .. }) = row.shape {
        let radius = rule.radius.unwrap_or(point);
        let fill = rule.fill.as_deref().unwrap_or(color);
        let alpha = rule.opacity.unwrap_or(1.) * rule.fill_opacity.unwrap_or(1.);
        if radius > 0. && fill != "none" && alpha > 0. {
            write!(
                out,
                r#"<circle cx="{x}" cy="{y}" r="{radius}" fill="{fill}" fill-opacity="{alpha}"/>"#
            )
            .unwrap();
            if out.len() > MAX_OUTPUT_BYTES {
                return Err("outputTooLarge");
            }
        }
    }
    Ok(())
}

pub fn trace(out: &mut String, points: &[[f64; 2]], closed: bool) {
    for (i, [x, y]) in points.iter().enumerate() {
        write!(out, "{}{x} {y}", if i == 0 { "M" } else { "L" }).unwrap();
    }
    if closed {
        out.push('Z')
    }
}

pub fn document(layout: &Layout, title: &str, ink: &str, look: &Look) -> Result<String> {
    let m = layout.margin;
    let w = layout.plot.width;
    let h = layout.plot.height;
    let width = w + m.left + m.right;
    let height = h + m.top + m.bottom;
    let title = label(title);
    let chrome = chrome(layout, look.theme());
    let family = look
        .theme()
        .map(|t| label(&t.typography.font_family.attr(t.paint)))
        .unwrap_or_else(|| "sans-serif".into());
    // The frame writes ticks, axes and legends in plot coordinates. Match
    // network-canvas-view's viewBox so negative tick/legend positions remain
    // visible and the nested clipping viewport starts at the same origin.
    let left = ir::js_number(-m.left);
    let top = ir::js_number(-m.top);
    let svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="{left} {top} {width} {height}" role="img" aria-label="{title}" font-family="{family}"><title>{title}</title>{chrome}<svg x="0" y="0" width="{w}" height="{h}" overflow="hidden" fill-rule="evenodd">{ink}</svg></svg>"#
    );
    if svg.len() > MAX_OUTPUT_BYTES {
        return Err("outputTooLarge");
    }
    Ok(svg)
}

mod gauge {
    use super::{ir::js_number, polar, Shape};
    use crate::svg::frame::label;
    use semiotic4_chart_solvers::gauge::Layout;
    use std::{f64::consts::PI, fmt::Write};

    // A corner circle touches its rim and the radial edge. As in solver-geometry,
    // shorten the fillets until the two tangent points fit the measured angle.
    pub(super) fn rounded(out: &mut String, shape: &Shape, corner: f64, track: Option<&Shape>) {
        let Shape::Sector {
            center,
            inner,
            outer,
            start,
            end,
        } = *shape
        else {
            unreachable!()
        };
        let half = (end - start).min(PI) / 2.;
        let s = half.sin();
        let c = corner
            .min((outer - inner) / 2.)
            .min(outer * s / (1. + s))
            .min(inner * s / (1. - s));
        // A short reading shrinks its own corners. Clip its wider starting
        // edge to the track so the first few pixels cannot escape the end cap.
        let clip = track.filter(|t| {
            c < corner.min((outer - inner) / 2.)
                && matches!(t, Shape::Sector {end, start, ..} if end - start < 2. * PI - 1e-10)
        });
        if let Some(track) = clip {
            let id = format!(
                "gauge-{}-{}-{inner}-{outer}-{start}-{corner}",
                center[0], center[1]
            );
            write!(out, r#"<defs><clipPath id="{id}">"#).unwrap();
            rounded(out, track, corner, None);
            write!(out, r##"</clipPath></defs><g clip-path="url(#{id})">"##).unwrap();
        }
        let a = (c / (outer - c)).asin().min(half);
        let b = (c / (inner + c)).asin().min(half);
        let point = |r, angle| {
            let [x, y] = polar(center, r, angle);
            format!("{x} {y}")
        };
        let mid = (start + end) / 2.;
        let outer_foot = (outer - c) * a.cos();
        let inner_foot = (inner + c) * b.cos();
        write!(out, r#"<path d="M{}A{outer} {outer} 0 0 1 {}A{outer} {outer} 0 0 1 {}A{c} {c} 0 0 1 {}L{}A{c} {c} 0 0 1 {}A{inner} {inner} 0 0 0 {}A{inner} {inner} 0 0 0 {}A{c} {c} 0 0 1 {}L{}A{c} {c} 0 0 1 {}Z"/>"#,
            point(outer, start+a),point(outer,mid),point(outer,end-a),
            point(outer_foot,end),point(inner_foot,end),point(inner,end-b),point(inner,mid),
            point(inner,start+b),point(inner_foot,start),point(outer_foot,start),point(outer,start+a)).unwrap();
        if clip.is_some() {
            out.push_str("</g>");
        }
    }

    pub(super) fn draw(
        out: &mut String,
        g: &Layout,
        [x, y]: [f64; 2],
        end: f64,
        outer: f64,
        value: f64,
        text: &str,
    ) {
        for guide in &g.annotations {
            let [a, b] = guide.from;
            let [u, v] = guide.to;
            let [tx, ty] = guide.at;
            let color = guide.color.as_deref().unwrap_or(text);
            let dash = if guide.needle {
                r#" stroke-dasharray="4 3""#
            } else {
                ""
            };
            write!(out, r#"<g data-role="gauge-annotation"><title>{} · {}</title><path d="M{a} {b}L{u} {v}" stroke="{color}" stroke-width="1.5" stroke-linecap="round"{dash}/><text x="{tx}" y="{ty}" font-size="{}" text-anchor="{}" dominant-baseline="middle" fill="{color}">{}</text></g>"#,
                label(&guide.label), js_number(guide.value), guide.size, guide.anchor, label(&guide.label)).unwrap();
        }
        let color = g.needle_color.as_deref().unwrap_or(text);
        if g.needle > 0. {
            let [u, v] = polar([x, y], g.needle, end);
            write!(out,r#"<path data-role="dial" d="M{x} {y}L{u} {v}" stroke="{color}" stroke-width="{}" stroke-linecap="round"/>"#,g.hub*0.6).unwrap();
        }
        if g.hub > 0. {
            write!(
                out,
                r#"<circle data-role="hub" cx="{x}" cy="{y}" r="{}" fill="{color}"/>"#,
                g.hub
            )
            .unwrap();
        }
        write!(out,r#"<text data-role="value" x="{x}" y="{}" font-weight="bold" font-size="{}" text-anchor="middle" dominant-baseline="middle" fill="{text}">{}</text>"#,g.value_y,g.value_size,js_number(value)).unwrap();
        if let Some(caption) = &g.caption {
            write!(out,r#"<text data-role="caption" x="{x}" y="{}" font-size="{}" text-anchor="middle" dominant-baseline="middle" fill="{text}">{}</text>"#,g.value_y+outer*0.172,g.caption_size,label(caption)).unwrap();
        }
    }
}
