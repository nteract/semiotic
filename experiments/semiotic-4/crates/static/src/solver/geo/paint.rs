//! Geographic ink is clipped to the plot. Route arrows and labels belong
//! to their source observation, so they never create new keyboard stops.
use super::*;
use semiotic_chart_core::{theme::Painted, MAX_OUTPUT_BYTES};
use style::ink;

const MAX_ROUTE_TESTS: usize = 4_000_000;

pub(super) fn tiles(out: &mut String, plot: Size, view: View, look: &Look) -> Result<()> {
    let zoom = view.zoom.floor();
    let ratio = (view.zoom - zoom).exp2();
    let width = (plot.width / ratio).max(1.);
    let height = (plot.height / ratio).max(1.);
    if (width / 256. + 2.) * (height / 256. + 2.) > 512. {
        return Err("invalidInput");
    }
    let tiles = solve_layer(
        "tile-map",
        Size { width, height },
        json!({"center":view.center,"zoom":zoom as i32}),
    )?;
    for tile in tiles.marks {
        let Shape::Rect {
            x,
            y,
            width: w,
            height: h,
        } = tile.shape
        else {
            return Err("invalidInput");
        };
        let x = (x - width / 2.) * ratio + plot.width / 2.;
        let y = (y - height / 2.) * ratio + plot.height / 2.;
        let odd = tile.key[1..3]
            .iter()
            .map(|s| s.parse::<usize>().unwrap())
            .sum::<usize>()
            % 2
            == 1;
        let fill = ink(look, "grid", if odd { "#ecf3f4" } else { "#e3edee" });
        write!(out,r#"<rect x="{x}" y="{y}" width="{}" height="{}" fill="{fill}"/><text x="{}" y="{}" font-size="12" fill="{}">{}</text>"#,w*ratio,h*ratio,x+8.,y+17.,ink(look,"muted","#526770"),label(&tile.key[..3].join("/"))).unwrap()
    }
    Ok(())
}

fn arrow(points: &[Point], stroke: f64) -> Option<[Point; 3]> {
    let dist = |p: &[Point]| (p[1][0] - p[0][0]).hypot(p[1][1] - p[0][1]);
    let length: f64 = points.windows(2).map(dist).sum();
    let size = 6f64.max(stroke * 1.8);
    if length < size * 3. {
        return None;
    }
    let mut t = length * 0.57;
    for p in points.windows(2) {
        let d = dist(p);
        if d == 0. || t > d {
            t -= d;
            continue;
        }
        let (u, v) = ((p[1][0] - p[0][0]) / d, (p[1][1] - p[0][1]) / d);
        let (x, y) = (p[0][0] + t * u, p[0][1] + t * v);
        return Some([
            [x + size * u, y + size * v],
            [x - v * size * 0.68, y + u * size * 0.68],
            [x + v * size * 0.68, y - u * size * 0.68],
        ]);
    }
    None
}

pub(super) fn mark(
    out: &mut String,
    m: &Piece,
    id: Option<&str>,
    color: &str,
    rule: Option<&Painted>,
    look: &Look,
) -> Result<()> {
    let open = matches!(m.shape, Shape::Path { .. }) || m.role == "cost-ring";
    let surface = ink(look, "surface", "#fff");
    geometry::group(
        out,
        m.role,
        geometry::Paint {
            color,
            rule,
            bar_trace: None,
        },
        open,
        (!open).then_some(surface.as_str()),
        m.stroke,
        1.,
        &m.shape,
    );
    if let Some(id) = id {
        write!(out, r#" data-source-id="{}""#, label(id)).unwrap()
    }
    out.push('>');
    match &m.shape {
        Shape::Point { x, y, radius } => {
            write!(out, r#"<circle cx="{x}" cy="{y}" r="{radius}"/>"#).unwrap()
        }
        Shape::Path { points, .. } => {
            out.push_str("<path d=\"");
            geometry::trace(out, points, false);
            out.push_str("\"/>");
            if let Some(head) = arrow(points, m.stroke).filter(|_| m.role == "route") {
                let fill = rule
                    .and_then(|s| s.stroke.as_deref().or(s.fill.as_deref()))
                    .unwrap_or(color);
                write!(out, r#"<path stroke="none" fill="{fill}" d=""#).unwrap();
                geometry::trace(out, &head, true);
                out.push_str("\"/>")
            }
        }
        Shape::Polygon { rings } => {
            out.push_str("<path d=\"");
            for ring in rings {
                geometry::trace(out, ring, true)
            }
            out.push_str("\"/>")
        }
        _ => return Err("invalidInput"),
    }
    out.push_str("</g>");
    if out.len() > MAX_OUTPUT_BYTES {
        return Err("outputTooLarge");
    }
    Ok(())
}

pub(super) fn labels(
    out: &mut String,
    plot: Size,
    marks: &[Piece],
    rows: &[Reading],
    distance: bool,
    look: &Look,
) -> Result<()> {
    let sites: Vec<_> = marks
        .iter()
        .filter(|m| matches!(m.shape, Shape::Point { .. }) && m.owner.is_some())
        .collect();
    if sites.len() > 256 || plot.width.min(plot.height) < 100. {
        return Ok(());
    }
    let mut occupied: Vec<_> = sites.iter().map(|m| geometry::bounds(&m.shape)).collect();
    let routes: Vec<_> = marks
        .iter()
        .filter_map(|m| match &m.shape {
            Shape::Path { points, .. } if m.owner.is_some() => {
                Some((points, geometry::bounds(&m.shape), 4f64.max(m.stroke)))
            }
            _ => None,
        })
        .collect();
    let mut work = MAX_ROUTE_TESTS;
    for site in sites {
        let Shape::Point { x, y, radius } = site.shape else {
            continue;
        };
        let row = &rows[site.owner.unwrap()];
        let text = if distance {
            format!("{} · {}", row.label, js_number(row.value.unwrap()))
        } else {
            row.label.clone()
        };
        // Bound the glyph run on systems with different fonts.
        let w = crate::scene::frame::text_width(&text, 13., false) + 8.;
        let pad = radius + 3.;
        let mut choices = [
            [x + pad, y - 10.],
            [x - w - pad, y - 10.],
            [x - w / 2., y - pad - 20.],
            [x - w / 2., y + pad],
            [x - w, y - pad - 20.],
            [x, y - pad - 20.],
            [x - w, y + pad],
            [x, y + pad],
        ];
        if x < plot.width / 2. {
            choices.swap(0, 1)
        }
        'candidate: for [l, t] in choices {
            if l < 0. || t < 0. || l + w > plot.width || t + 20. > plot.height {
                continue;
            }
            let overlaps = |b: &ir::Rect, g: f64| {
                b.x < l + w + g
                    && b.x + b.width > l - g
                    && b.y < t + 20. + g
                    && b.y + b.height > t - g
            };
            if occupied.iter().any(|b| overlaps(b, 0.)) {
                continue;
            }
            for &(points, b, g) in &routes {
                work = work.checked_sub(1).ok_or("outputTooLarge")?;
                if !overlaps(&b, g) {
                    continue;
                }
                let local = |[x, y]: Point| [x - l + g, y - t + g];
                let rect = Size {
                    width: w + 2. * g,
                    height: 20. + 2. * g,
                };
                for p in points.windows(2) {
                    work = work.checked_sub(1).ok_or("outputTooLarge")?;
                    if camera::segment(local(p[0]), local(p[1]), rect).is_some() {
                        continue 'candidate;
                    }
                }
            }
            write!(out,r#"<text x="{}" y="{}" textLength="{}" lengthAdjust="spacingAndGlyphs" font-size="13" font-weight="600" dominant-baseline="central" paint-order="stroke" stroke-linejoin="round" stroke-width="4" stroke="{}" fill="{}">{}</text>"#,l+4.,t+10.,w-8.,ink(look,"surface","#ffffff"),ink(look,"text","#173747"),label(&text)).unwrap();
            occupied.push(ir::Rect {
                x: l,
                y: t,
                width: w,
                height: 20.,
            });
            break;
        }
    }
    Ok(())
}
