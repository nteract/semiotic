use crate::input::Curve;
use crate::scene::{outline, LineRun, Scene};
use semiotic_chart_core::theme::{Area, DataState, MarkKind, Painted, Swatch};
use semiotic_chart_core::{num, xml};
use std::fmt::{self, Write};

/// A stroke width attribute, omitted at SVG's own default of one.
fn stroke_width(width: f64) -> String {
    if width == 1.0 {
        String::new()
    } else {
        format!(r#" stroke-width="{width}""#)
    }
}

/// A record's accessible name: its id, and its data state when it has one.
/// A state must never be carried by appearance alone.
fn label(id: &str, state: DataState) -> String {
    match state {
        DataState::Settled => xml(id),
        DataState::Pending => format!("{}, pending", xml(id)),
        DataState::Projected => format!("{}, projected", xml(id)),
    }
}

fn line_path(
    out: &mut impl Write,
    scene: &Scene,
    LineRun(segment, first, last): &LineRun,
    area: bool,
) -> fmt::Result {
    let source = &scene.geometry.segments[*segment];
    let points = &source[*first..=*last];
    let a = &points[0];
    let b = &source[*last];
    if let Some([_, _, x, y, ..]) = a.spline {
        if *first == 0 && scene.curve == Some(Curve::Basis) {
            write!(out, "M{} {}L{} {}", num(a.x), num(a.y), num(x), num(y))?;
        } else {
            write!(out, "M{} {}", num(x), num(y))?;
        }
    } else {
        write!(out, "M{} {}", num(a.x), num(a.y))?;
    }
    for pair in points.windows(2) {
        let p = &pair[1];
        if let (Some([.., ax, ay]), Some([bx, by, x, y, ..])) = (pair[0].spline, p.spline) {
            write!(
                out,
                "C{} {} {} {} {} {}",
                num(ax),
                num(ay),
                num(bx),
                num(by),
                num(x),
                num(y)
            )?;
            continue;
        }
        let (x, y) = (num(p.x), num(p.y));
        match scene.curve {
            Some(Curve::StepBefore) => write!(out, "V{y}H{x}")?,
            Some(Curve::StepAfter) => write!(out, "H{x}V{y}")?,
            Some(Curve::Step) => write!(out, "H{}V{y}H{x}", num((pair[0].x + p.x) / 2.0))?,
            _ => write!(out, "L{x} {y}")?,
        }
    }
    if *last + 1 == source.len() && scene.curve == Some(Curve::Basis) && b.spline.is_some() {
        write!(out, "L{} {}", num(b.x), num(b.y))?;
    }
    if area {
        let baseline = scene.geometry.baseline.ok_or(fmt::Error)?;
        write!(out, "V{}H{}Z", num(baseline), num(a.x))?;
    }
    Ok(())
}

pub fn write(out: &mut impl Write, scene: &Scene) -> fmt::Result {
    let g = &scene.geometry;
    let r = &scene.plot_rect;
    let theme = scene.theme;
    let (mode, m, t, axis) = (theme.paint, &scene.metrics, &theme.typography, &theme.axis);
    let (w, h) = (num(r.width), num(r.height));
    let (vw, vh) = (num(scene.viewport.width), num(scene.viewport.height));
    let title = xml(&scene.labels.title);
    let series = theme.series().attr(mode);
    let paint = |kind, record: usize, radius: f64| {
        let patch = scene.patches.get(record).and_then(Option::as_ref);
        Painted::resolve(kind, patch, theme, radius)
    };
    let kind = if g.bars.is_empty() {
        MarkKind::Point
    } else {
        MarkKind::Fill
    };
    let count = |state| {
        (0..scene.patches.len())
            .filter(|record| paint(kind, *record, 0.0).state == state)
            .count()
    };
    write!(
        out,
        r#"<svg xmlns="http://www.w3.org/2000/svg" role="img" font-family="{}" width="{vw}" height="{vh}" viewBox="0 0 {vw} {vh}"><title>{title}</title><desc>{} of {} records plotted. {} omitted."#,
        xml(&t.font_family.attr(mode)),
        g.navigation.len(),
        scene.rows.len(),
        g.omissions.len(),
    )?;
    if let Some(order) = scene.sort_description {
        write!(out, " {order}")?;
    }
    for (state, name) in [
        (DataState::Pending, "pending"),
        (DataState::Projected, "projected"),
    ] {
        let records = count(state);
        if records > 0 {
            write!(out, " {records} {name}.")?;
        }
    }
    if let Some(step) = &scene.direction {
        write!(out, " {}.", xml(&step.description))?;
    }
    for label in &scene.direct_labels {
        write!(out, " {} at {}.", xml(&label.label), xml(&label.point_id))?;
    }
    for note in &scene.annotations {
        write!(out, " {}.", xml(note.label))?;
    }
    out.write_str("</desc>")?;
    if let Some(background) = &theme.colors.background {
        write!(
            out,
            r#"<rect data-layer="background" width="{vw}" height="{vh}" fill="{}"/>"#,
            background.attr(mode)
        )?;
    }
    write!(
        out,
        r#"<g transform="translate({} {})">"#,
        num(r.x),
        num(r.y)
    )?;
    if axis.grid.visible {
        write!(
            out,
            r#"<g data-layer="grid" fill="none" stroke="{}"{}"#,
            axis.grid.color.attr(mode),
            stroke_width(axis.grid.width)
        )?;
        if let Some(dash) = &axis.grid.dash {
            write!(out, r#" stroke-dasharray="{}""#, dash.attr())?;
        }
        out.write_str(">")?;
        // A bar chart needs grid lines only along the numeric axis.
        if g.categories.is_empty() || scene.horizontal() {
            for tick in &g.ticks.x {
                write!(out, r#"<path d="M{} 0V{h}"/>"#, num(tick.pixel))?;
            }
        }
        if !scene.horizontal() {
            for tick in &g.ticks.y {
                write!(out, r#"<path d="M0 {}H{w}"/>"#, num(tick.pixel))?;
            }
        }
        out.write_str("</g>")?;
    }
    write!(
        out,
        r#"<g data-layer="axes" fill="{}" font-size="{}" font-family="{}">"#,
        theme.colors.text_secondary.attr(mode),
        t.tick_size,
        xml(&t.tick_font_family.attr(mode))
    )?;
    let lines = match (scene.chrome.x, scene.chrome.y) {
        (true, true) => format!("M0 0V{h}H{w}"),
        (false, true) => format!("M0 0V{h}"),
        (true, false) => format!("M0 {h}H{w}"),
        (false, false) => String::new(),
    };
    if axis.line.visible && !lines.is_empty() {
        write!(
            out,
            r#"<path d="{lines}" fill="none" stroke="{}"{}/>"#,
            axis.line.color.attr(mode),
            stroke_width(axis.line.width)
        )?;
    }
    let tick_stroke = format!(
        r#"stroke="{}"{}"#,
        axis.tick.color.attr(mode),
        stroke_width(axis.tick.width)
    );
    for tick in &g.ticks.x {
        let anchor = if tick.pixel == 0.0 {
            "start"
        } else if tick.pixel == r.width {
            "end"
        } else {
            "middle"
        };
        write!(
            out,
            r#"<g data-axis="x" transform="translate({} {h})">"#,
            num(tick.pixel)
        )?;
        if axis.tick.visible {
            write!(out, r#"<path d="M0 0v{}" {tick_stroke}/>"#, m.tick)?;
        }
        write!(
            out,
            r#"<text y="{}" text-anchor="{anchor}">{}</text></g>"#,
            m.tick_y,
            xml(&tick.label)
        )?;
    }
    for tick in &g.ticks.y {
        write!(
            out,
            r#"<g data-axis="y" transform="translate(0 {})">"#,
            num(tick.pixel)
        )?;
        if axis.tick.visible {
            write!(out, r#"<path d="M0 0h{}" {tick_stroke}/>"#, -m.tick)?;
        }
        write!(
            out,
            r#"<text x="{}" dy=".35em" text-anchor="end">{}</text></g>"#,
            -(m.tick + 3.0),
            xml(&tick.label)
        )?;
    }
    if let Some(baseline) = g.baseline.filter(|_| axis.baseline.visible) {
        let path = if scene.horizontal() {
            format!("M{} 0V{h}", num(baseline))
        } else {
            format!("M0 {}H{w}", num(baseline))
        };
        write!(
            out,
            r#"<path data-layer="baseline" d="{path}" fill="none" stroke="{}"{}/>"#,
            axis.baseline.color.attr(mode),
            stroke_width(axis.baseline.width)
        )?;
    }
    // One path per connected run; singletons still have a visible source mark.
    let whole: Vec<LineRun>;
    let runs = match &scene.line_runs {
        Some(runs) => runs,
        None => {
            whole = g
                .segments
                .iter()
                .enumerate()
                .filter(|(_, segment)| segment.len() > 1)
                .map(|(index, segment)| LineRun(index, 0, segment.len() - 1))
                .collect();
            &whole
        }
    };
    let plain = Painted::default();
    let radius = scene.point_radius();
    let line_width = scene.line_width();
    // A mark centred on a domain extreme has half its ink outside the plot.
    // The clip keeps the plot's coordinates and grows by the widest overhang,
    // so an edge mark is whole and a mark beyond the domain is still cut off.
    let mut bleed: f64 = 0.0;
    for run in 0..runs.len() {
        let style = scene.run_paint.get(run).unwrap_or(&plain);
        bleed = bleed.max(style.stroke_width.unwrap_or(line_width) / 2.0);
    }
    for (record, point) in g.segments.iter().flatten().enumerate() {
        let style = scene.point_paint(record, point);
        bleed = bleed.max(style.radius.unwrap_or(radius) + outline(&style));
    }
    for record in 0..g.bars.len() {
        bleed = bleed.max(outline(&paint(MarkKind::Fill, record, 0.0)));
    }
    if bleed > 0.0 {
        let (edge, bw, bh) = (
            num(-bleed),
            num(r.width + 2.0 * bleed),
            num(r.height + 2.0 * bleed),
        );
        write!(
            out,
            r#"</g><svg data-layer="marks" x="{edge}" y="{edge}" width="{bw}" height="{bh}" viewBox="{edge} {edge} {bw} {bh}" overflow="hidden" fill="{series}">"#
        )?;
    } else {
        write!(
            out,
            r#"</g><svg data-layer="marks" width="{w}" height="{h}" viewBox="0 0 {w} {h}" overflow="hidden" fill="{series}">"#
        )?;
    }
    for &index in &scene.area_segments {
        let points = &g.segments[index];
        let color = points[0].series_index.map(|i| theme.category(i).attr(mode));
        write!(
            out,
            r#"<path data-layer="area" fill="{}" fill-opacity="{}" d=""#,
            color.as_deref().unwrap_or(&series),
            scene.area_opacity
        )?;
        line_path(out, scene, &LineRun(index, 0, points.len() - 1), true)?;
        out.write_str("\"/>")?;
    }
    for (run, LineRun(segment, first, _)) in runs.iter().enumerate() {
        let style = scene.run_paint.get(run).unwrap_or(&plain);
        let category = g.segments[*segment][*first]
            .series_index
            .map(|i| theme.category(i).attr(mode));
        write!(
            out,
            r#"<path data-layer="line" stroke="{}" stroke-width="{}" fill="none""#,
            style
                .stroke
                .as_deref()
                .filter(|_| !style.stroke_from_mark)
                .or(category.as_deref())
                .unwrap_or(&series),
            style.stroke_width.unwrap_or(line_width),
        )?;
        Painted {
            stroke: None,
            stroke_width: None,
            ..style.clone()
        }
        .attrs(out)?;
        out.write_str(" d=\"")?;
        line_path(out, scene, &runs[run], false)?;
        out.write_str("\"/>")?;
    }
    // The painter visits only plotted rows, in the scene's display order.
    let mut readings = scene.display_cells.as_ref().map(|cells| {
        cells.iter().enumerate().filter_map(|(i, pair)| {
            let drawn = match scene.rows.as_ref() {
                crate::input::Rows::Line(rows) => rows[i].x.is_some() && rows[i].y.is_some(),
                crate::input::Rows::Bar(rows) => rows[i].value.is_some(),
            };
            drawn.then_some(pair)
        })
    });
    let mut mark_name = |id: &str, state| {
        let mut name = label(id, state);
        if let Some(pair) = readings.as_mut().and_then(Iterator::next) {
            for text in pair.iter().flatten() {
                name.push_str(", ");
                name.push_str(&xml(text));
            }
        }
        name
    };
    for (record, p) in g.segments.iter().flatten().enumerate() {
        let style = scene.point_paint(record, p);
        let mut name = mark_name(&p.id, style.state);
        if let Some(i) = p.series_index {
            name = format!("{}, {name}", xml(&scene.series[i]));
        }
        write!(
            out,
            r#"<circle data-source-id="{}" tabindex="0" role="graphics-symbol img" aria-label="{}" cx="{}" cy="{}" r="{}""#,
            xml(&p.id),
            name,
            num(p.x),
            num(p.y),
            style.radius.unwrap_or(radius)
        )?;
        style.attrs(out)?;
        out.write_str("/>")?;
    }
    if let Some(step) = &scene.direction {
        if let Some(site) = step.selected() {
            let [u, v] = step.tangent;
            let (x, y) = (site.x + 4.0 * u, site.y + 4.0 * v);
            if step.filled {
                let half = (0.4 * step.stroke).min(3.5);
                let point = |along: f64, across: f64| {
                    let x = site.x + u * along - v * across;
                    let y = site.y + v * along + u * across;
                    format!("{x},{y}")
                };
                write!(
                    out,
                    r##"<path data-layer="path-direction" role="img" aria-label="{}" fill="#ffffff" stroke="#334155" stroke-width="0.5" d="M{} L{} L{} L{} L{} L{} L{} Z"/>"##,
                    xml(&step.description),
                    point(8., 0.),
                    point(-1., 5.),
                    point(-1., half),
                    point(-7., half),
                    point(-7., -half),
                    point(-1., -half),
                    point(-1., -5.)
                )?;
            } else {
                // Match the mounted annotation's fallback and resolved theme color.
                let color = if scene.report.is_some() {
                    theme.colors.annotation.attr(mode)
                } else {
                    "#182c42".into()
                };
                write!(
                    out,
                    r#"<g data-layer="path-direction" role="img" aria-label="{}" stroke="{color}" stroke-width="2.5" fill="none">"#,
                    xml(&step.description)
                )?;
                for side in [-0.65, 0.65] {
                    let (a, b) = (x - 8.0 * (u + v * side), y - 8.0 * (v - u * side));
                    write!(out, r#"<line x1="{a}" y1="{b}" x2="{x}" y2="{y}"/>"#)?;
                }
                out.write_str("</g>")?;
            }
        }
    }
    let corner = theme.marks.bar.corner_radius;
    // Geometry skips missing values and follows display order.
    let bar_rows = match scene.rows.as_ref() {
        crate::input::Rows::Bar(rows) => rows.as_slice(),
        _ => &[],
    };
    let mut painted = bar_rows.iter().filter(|row| row.value.is_some());
    for (record, b) in g.bars.iter().enumerate() {
        let bar = b.paint_rect(scene.plot, scene.horizontal());
        let style = paint(MarkKind::Fill, record, 0.0);
        let marker = if b.value == 0.0 {
            r#" data-value="0""#
        } else {
            ""
        };
        write!(
            out,
            r#"<rect data-source-id="{}" tabindex="0" role="graphics-symbol img" aria-label="{}"{marker} x="{}" y="{}" width="{}" height="{}""#,
            xml(&b.id),
            mark_name(&b.id, style.state),
            num(bar.x),
            num(bar.y),
            num(bar.width),
            num(bar.height)
        )?;
        if let Some(trace) = painted.next().and_then(|row| row.bar_trace.as_ref()) {
            let json = serde_json::to_string(trace).map_err(|_| fmt::Error)?;
            write!(out, r#" data-bar-trace="{}""#, xml(&json))?;
            if b.value != 0.0 {
                write!(out, r#" data-value="{}""#, b.value)?;
            }
        }
        if corner > 0.0 {
            write!(out, r#" rx="{corner}""#)?;
        }
        style.attrs(out)?;
        out.write_str("/>")?;
        if let Some(texture) = &style.texture {
            let area = Area {
                x: bar.x,
                y: bar.y,
                width: bar.width,
                height: bar.height,
            };
            texture.write(out, &area, &style.color, mode)?;
        }
    }
    if !scene.annotations.is_empty() {
        let outline = theme.colors.text.attr(mode);
        out.write_str(r#"<g data-layer="annotations" role="group" aria-label="Annotations" pointer-events="none">"#)?;
        for note in &scene.annotations {
            let (x, y) = (note.left, note.top);
            let label = xml(note.label);
            write!(
                out,
                r#"<g data-annotation-id="{}" data-annotation-side="{}" role="img" aria-label="{label}">"#,
                xml(note.id),
                note.side
            )?;
            let source = note.source;
            let (ax, ay) = (num(note.x), num(note.y));
            match source.kind.as_str() {
                "callout" | "callout-circle" => write!(
                    out,
                    r##"<circle data-annotation-subject="" fill="none" stroke="{outline}" stroke-width="1.5" cx="{ax}" cy="{ay}" r="{}"/>"##,
                    num(source.radius.unwrap_or(12.))
                )?,
                "callout-rect" => write!(
                    out,
                    r##"<rect data-annotation-subject="" fill="none" stroke="{outline}" stroke-width="1.5" x="{ax}" y="{ay}" width="{}" height="{}"/>"##,
                    num(source.width.unwrap_or(12.)),
                    num(source.height.unwrap_or(12.))
                )?,
                _ => (),
            }
            let end = (note.x.clamp(x, x + note.width), note.y.clamp(y, y + 24.));
            let (dx, dy) = (note.x - end.0, note.y - end.1);
            let distance = dx.hypot(dy);
            let ring = if matches!(source.kind.as_str(), "callout" | "callout-circle") {
                source.radius.unwrap_or(12.)
            } else {
                0.
            };
            if source.kind != "text" && distance > ring {
                let (u, v) = (dx / distance, dy / distance);
                let (tip_x, tip_y) = (note.x - u * ring, note.y - v * ring);
                write!(
                    out,
                    r##"<line data-annotation-leader="" stroke="{outline}" x1="{}" y1="{}" x2="{}" y2="{}"/>"##,
                    num(end.0),
                    num(end.1),
                    num(tip_x),
                    num(tip_y)
                )?;
                let length = 6_f64.min((distance - ring) * 0.8);
                let (bx, by) = (tip_x - u * length, tip_y - v * length);
                let wing = length * 0.55;
                write!(
                    out,
                    r##"<path data-annotation-arrow="" fill="{outline}" d="M{} {}L{} {}L{} {}Z"/>"##,
                    num(tip_x),
                    num(tip_y),
                    num(bx - v * wing),
                    num(by + u * wing),
                    num(bx + v * wing),
                    num(by - u * wing)
                )?;
            }
            write!(
                out,
                r##"<rect data-annotation-label="" fill="white" stroke="{outline}" rx="3" x="{}" y="{}" width="{}" height="23"/><text data-annotation-text="" font-family="sans-serif" font-size="12" fill="#17212b" x="{}" y="{}">{label}</text></g>"##,
                num(x + 0.5),
                num(y + 0.5),
                num(note.width - 1.),
                num(x + 4.),
                num(y + 16.)
            )?;
        }
        out.write_str("</g>")?;
    }
    out.write_str("</svg>")?;
    for label in &scene.direct_labels {
        let color = label.series.map(|i| theme.category(i).attr(mode));
        let color = color.as_deref().unwrap_or(&series);
        let start = label.text_x < 0.0;
        let anchor = if start { "end" } else { "start" };
        let tip = label.text_x + if start { 4.0 } else { -4.0 };
        write!(
            out,
            r#"<g data-layer="direct-label" data-record-id="{}" fill="{color}" pointer-events="none"><line x1="{}" y1="{}" x2="{}" y2="{}" stroke="{color}"/><text text-anchor="{anchor}" x="{}" y="{}" dy=".35em" font-size="{}">{}</text></g>"#,
            xml(&label.point_id),
            num(label.x),
            num(label.y),
            num(tip),
            num(label.text_y),
            num(label.text_x),
            num(label.text_y),
            label.font_size,
            xml(&label.label)
        )?;
    }
    let family = |own: &str| {
        if own == t.font_family.attr(mode) {
            String::new()
        } else {
            format!(r#" font-family="{}""#, xml(own))
        }
    };
    let chrome = scene.chrome;
    if chrome != crate::input::Chrome::default() {
        return furnished(out, scene, &family);
    }
    write!(
        out,
        r#"<g data-layer="labels" fill="{}"><text y="{}" font-size="{}" font-weight="{}"{}>{title}</text><text y="{}" font-size="{label}">{}</text><text y="{}" font-size="{label}">{}</text></g>"#,
        theme.colors.text.attr(mode),
        m.title_y,
        t.title_size,
        t.title_weight,
        family(&t.title_font_family.attr(mode)),
        m.y_label_y,
        xml(&scene.labels.y_label),
        num(r.height + m.x_label_y),
        xml(&scene.labels.x_label),
        label = t.label_size,
    )?;
    legend(out, scene, &family)
}

/// The labels and the legend of a chart that leaves part of them out.
fn furnished(out: &mut impl Write, scene: &Scene, family: &dyn Fn(&str) -> String) -> fmt::Result {
    let (theme, m, r, chrome) = (scene.theme, &scene.metrics, &scene.plot_rect, scene.chrome);
    let (mode, t) = (theme.paint, &theme.typography);
    write!(
        out,
        r#"<g data-layer="labels" fill="{}">"#,
        theme.colors.text.attr(mode)
    )?;
    if chrome.title {
        write!(
            out,
            r#"<text y="{}" font-size="{}" font-weight="{}"{}>{}</text>"#,
            m.title_y,
            t.title_size,
            t.title_weight,
            family(&t.title_font_family.attr(mode)),
            xml(&scene.labels.title)
        )?;
    }
    if chrome.y {
        write!(
            out,
            r#"<text y="{}" font-size="{}">{}</text>"#,
            m.y_label_y,
            t.label_size,
            xml(&scene.labels.y_label)
        )?;
    }
    if chrome.x {
        write!(
            out,
            r#"<text y="{}" font-size="{}">{}</text>"#,
            num(r.height + m.x_label_y),
            t.label_size,
            xml(&scene.labels.x_label)
        )?;
    }
    out.write_str("</g>")?;
    if chrome.legend {
        return legend(out, scene, family);
    }
    out.write_str("</g></svg>")
}

/// The legend, and the end of the chart.
fn legend(out: &mut impl Write, scene: &Scene, family: &dyn Fn(&str) -> String) -> fmt::Result {
    let (theme, m, r) = (scene.theme, &scene.metrics, &scene.plot_rect);
    let (mode, t) = (theme.paint, &theme.typography);
    for i in 0..scene.series.len().max(1) {
        let (series, name) = match scene.series.get(i) {
            Some(name) => (theme.category(i).attr(mode), name),
            None => (theme.series().attr(mode), &scene.labels.series_label),
        };
        write!(
            out,
            r#"<g data-layer="legend" transform="translate(0 {})">"#,
            num(r.height + m.legend_y + i as f64 * crate::scene::legend_step(theme))
        )?;
        let size = theme.legend.swatch_size;
        match theme.legend.swatch {
            Swatch::Circle => write!(
                out,
                r#"<circle cx="{0}" cy="0" r="{0}" fill="{series}"/>"#,
                size / 2.0
            )?,
            Swatch::Line => write!(
                out,
                r#"<path d="M0 0h{size}" fill="none" stroke="{series}" stroke-width="{}"/>"#,
                theme.marks.line.width
            )?,
            Swatch::Mark | Swatch::Square => write!(
                out,
                r#"<rect x="0" y="{}" width="{size}" height="{size}" fill="{series}"/>"#,
                -size / 2.0
            )?,
        }
        let weight = if t.legend_weight == 400 {
            String::new()
        } else {
            format!(r#" font-weight="{}""#, t.legend_weight)
        };
        write!(
            out,
            r#"<text x="{}" dy=".35em" font-size="{}"{}{weight} fill="{}">{}</text></g>"#,
            size + 7.0,
            t.legend_size,
            family(&t.legend_font_family.attr(mode)),
            theme.colors.text_secondary.attr(mode),
            xml(name)
        )?;
    }
    out.write_str("</g></svg>")
}

// Declared last so that every line above keeps its number: panic locations
// are compiled into the chart owners, and this module is not part of them.
pub mod frame;
pub mod rect;
