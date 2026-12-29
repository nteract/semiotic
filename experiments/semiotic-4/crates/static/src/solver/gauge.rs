use super::{geometry::polar, ir::js_number, Shape};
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
