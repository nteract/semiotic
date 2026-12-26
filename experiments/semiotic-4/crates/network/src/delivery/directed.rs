//! Terminal arrows on fitted nodes. Keep the same routing in network-placement.mjs.
use super::*;

pub(super) fn draw(
    svg: &mut String,
    kind: &str,
    nodes: &[Value],
    edges: &[Value],
    fit: &Fit,
    height: f64,
    look: &Appearance,
) -> Result<(), String> {
    let mut positions = HashMap::new();
    for n in nodes {
        let id = text(n, "id")?;
        let radius = fit.marker(number(n, "r")?);
        let rule = look.rule(
            Datum {
                id,
                index: look.places[id],
                value: n["value"].as_f64(),
                category: Some("node"),
                x: None,
                y: None,
            },
            MarkKind::Point,
            radius,
        );
        positions.insert(
            id,
            (
                fit.x(number(n, "x")?),
                fit.y(number(n, "y")?),
                rule.radius.unwrap_or(radius),
            ),
        );
    }
    let mut counts = HashMap::new();
    let mut routes = Vec::with_capacity(edges.len());
    for e in edges {
        let (a, b) = (text(e, "source")?, text(e, "target")?);
        let key = (a.min(b), a.max(b));
        let count = counts.entry(key).or_insert(0);
        routes.push((e, a, b, key, *count));
        *count += 1;
    }
    let color = look.edge();
    for (e, a, b, key, i) in routes {
        let count = counts[&key];
        let (x, y, _) = positions[a];
        let (u, v, radius) = positions[b];
        let (dx, dy) = (u - x, v - y);
        let d = dx.hypot(dy);
        let mut path = format!("M{x},{y}");
        let (ax, ay) = if d == 0. {
            let r = (radius + 6.).max(15.) + 7. * i as f64;
            let sign = if y < height / 2. { 1. } else { -1. };
            let at = |j: f64| {
                let t = std::f64::consts::PI * j / 16.;
                (x + r * t.sin(), y + sign * r * (1. - t.cos()))
            };
            for j in 1..=32 {
                let (p, q) = at(j as f64);
                write!(path, " L{p},{q}").unwrap();
            }
            at(31.)
        } else if kind == "arc" || count > 1 {
            let bend = (i as f64 - (count - 1) as f64 / 2.)
                * 32.
                * if dx < 0. || dx == 0. && dy < 0. {
                    -1.
                } else {
                    1.
                };
            let mid = (y + v) / 2.;
            let lift = if kind != "arc" {
                0.
            } else if dx > 0. {
                -(d * 0.55).min(1.8 * mid)
            } else {
                (d * 0.55).min(1.8 * (height - mid))
            };
            let (cx, cy) = ((x + u) / 2. - dy / d * bend, mid + dx / d * bend + lift);
            write!(path, " Q{cx},{cy} {u},{v}").unwrap();
            (cx, cy)
        } else {
            write!(path, " L{u},{v}").unwrap();
            (x, y)
        };
        let value = number(e, "value")?;
        let width = (1.5 * value.abs().sqrt()).clamp(1.5, 10.);
        let size = (width * 3.6).max(10.);
        let (sin, cos) = (v - ay).atan2(u - ax).sin_cos();
        let head = |back: f64, side: f64| {
            format!(
                "{},{}",
                u - back * cos - side * sin,
                v - back * sin + side * cos
            )
        };
        let tip = head(radius, 0.);
        let left = head(radius + size, size * 0.5);
        let right = head(radius + size, -size * 0.5);
        let id = xml(text(e, "id")?);
        let label = xml(&format!("{a} → {b}, {value}"));
        write!(svg,r#"<path data-edge-id="{id}" role="img" aria-label="{label}" d="{path}" fill="none" stroke="{color}" stroke-width="{width}"/><path data-arrow-for="{id}" aria-hidden="true" d="M{tip} L{left} {right} Z" fill="{color}"/>"#).unwrap();
    }
    Ok(())
}
