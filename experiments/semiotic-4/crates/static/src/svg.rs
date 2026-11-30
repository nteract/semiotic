use crate::scene::Scene;
use semiotic_chart_core::{num, xml};
use std::fmt::{self, Write};

const COLOR: &str = "#2468ac";

pub fn write(out: &mut impl Write, scene: &Scene) -> fmt::Result {
    let g = &scene.geometry;
    let r = &scene.plot_rect;
    let (w, h) = (num(r.width), num(r.height));
    let (vw, vh) = (num(scene.viewport.width), num(scene.viewport.height));
    let title = xml(&scene.labels.title);
    write!(
        out,
        r#"<svg xmlns="http://www.w3.org/2000/svg" role="img" font-family="sans-serif" width="{vw}" height="{vh}" viewBox="0 0 {vw} {vh}"><title>{title}</title><desc>{} of {} records plotted. {} omitted.</desc><g transform="translate({} {})">"#,
        g.navigation.len(),
        scene.rows.len(),
        g.omissions.len(),
        num(r.x),
        num(r.y)
    )?;
    write!(
        out,
        r##"<g data-layer="axes" fill="#394957" font-size="11" font-family="monospace"><path d="M0 0V{h}H{w}" fill="none" stroke="#79909e"/>"##
    )?;
    for t in &g.ticks.x {
        let anchor = if t.pixel == 0.0 {
            "start"
        } else if t.pixel == r.width {
            "end"
        } else {
            "middle"
        };
        write!(
            out,
            r##"<g data-axis="x" transform="translate({} {h})"><path d="M0 0v5" stroke="#79909e"/><text y="19" text-anchor="{anchor}">{}</text></g>"##,
            num(t.pixel),
            xml(&t.label)
        )?;
    }
    for t in &g.ticks.y {
        write!(
            out,
            r##"<g data-axis="y" transform="translate(0 {})"><path d="M0 0h-5" stroke="#79909e"/><text x="-8" dy=".35em" text-anchor="end">{}</text></g>"##,
            num(t.pixel),
            xml(&t.label)
        )?;
    }
    if let Some(baseline) = g.baseline {
        write!(
            out,
            r##"<path data-layer="baseline" d="M0 {}H{w}" fill="none" stroke="#586b79"/>"##,
            num(baseline)
        )?;
    }
    write!(
        out,
        r#"</g><svg data-layer="marks" width="{w}" height="{h}" viewBox="0 0 {w} {h}" overflow="hidden" fill="{COLOR}">"#
    )?;
    // One path per connected run; singletons still have a visible source mark.
    for segment in &g.segments {
        if segment.len() > 1 {
            write!(
                out,
                r#"<path data-layer="line" stroke="{COLOR}" stroke-width="2" fill="none" d=""#
            )?;
            for (i, p) in segment.iter().enumerate() {
                let command = if i == 0 { "M" } else { "L" };
                write!(out, "{command}{} {}", num(p.x), num(p.y))?;
            }
            out.write_str("\"/>")?;
        }
    }
    for p in g.segments.iter().flatten() {
        let id = xml(&p.id);
        write!(
            out,
            r#"<circle data-source-id="{id}" tabindex="0" aria-label="{id}" cx="{}" cy="{}" r="3"/>"#,
            num(p.x),
            num(p.y)
        )?;
    }
    for b in &g.bars {
        let id = xml(&b.id);
        let bar = &b.rect;
        // SVG suppresses a zero-height rect. Give the baseline value a single
        // pixel of ink and a pointer target while retaining its exact scene extent.
        let (y, height, marker) = if b.value == 0.0 {
            let height = r.height.min(1.0);
            (
                (bar.y - height / 2.0).clamp(0.0, r.height - height),
                height,
                r#" data-value="0""#,
            )
        } else {
            (bar.y, bar.height, "")
        };
        write!(
            out,
            r#"<rect data-source-id="{id}" tabindex="0" aria-label="{id}"{marker} x="{}" y="{}" width="{}" height="{}"/>"#,
            num(bar.x),
            num(y),
            num(bar.width),
            num(height)
        )?;
    }
    write!(
        out,
        r##"</svg><g data-layer="labels" fill="#162936"><text y="-42" font-size="18" font-weight="600">{title}</text><text y="-14" font-size="12">{}</text><text y="{}" font-size="12">{}</text></g>"##,
        xml(&scene.labels.y_label),
        num(r.height + 41.0),
        xml(&scene.labels.x_label)
    )?;
    write!(
        out,
        r##"<g data-layer="legend" transform="translate(0 {})"><rect x="0" y="-4" width="8" height="8" fill="{COLOR}"/><text x="15" dy=".35em" font-size="12" fill="#394957">{}</text></g></g></svg>"##,
        num(r.height + 64.0),
        xml(&scene.labels.series_label)
    )
}
