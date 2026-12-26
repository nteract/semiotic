//! Small, data-only counterparts to the browser Plot recipes. No callback,
//! markup or coordinates supplied as evidence cross this boundary.
use super::*;
use crate::scene::frame::Request;
use crate::svg::frame::label;
use std::{collections::HashSet, fmt::Write};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Amount {
    id: String,
    value: f64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Day {
    day: String,
    orders: Option<f64>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Units {
    unit_value: u32,
    rows: Vec<Amount>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Point {
    id: String,
    x: f64,
    y: f64,
}

fn decode<T: serde::de::DeserializeOwned>(data: &Value) -> Result<T> {
    T::deserialize(data).map_err(|_| "invalidInput")
}
fn valid(id: &str) -> bool {
    !id.trim().is_empty()
        && id.len() <= 256
        && !id
            .chars()
            .any(|c| c.is_control() || matches!(c, '\u{fffe}' | '\u{ffff}'))
}
// Count days from Monday 0001-01-01. A calendar request uses civil dates,
// so local time zone and daylight saving changes cannot move a cell.
fn day_index(day: &str) -> Result<usize> {
    if day.len() != 10
        || !day.is_ascii()
        || !day.bytes().enumerate().all(|(i, b)| {
            if i == 4 || i == 7 {
                b == b'-'
            } else {
                b.is_ascii_digit()
            }
        })
    {
        return Err("invalidInput");
    }
    let read = |s: &str| s.parse::<usize>().map_err(|_| "invalidInput");
    let (y, m, d) = (read(&day[..4])?, read(&day[5..7])?, read(&day[8..])?);
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let lengths = [
        31,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    if y == 0 || m == 0 || m > 12 || d == 0 || d > lengths[m - 1] {
        return Err("invalidInput");
    }
    let n = y - 1;
    Ok(n * 365 + n / 4 - n / 100 + n / 400 + lengths[..m - 1].iter().sum::<usize>() + d - 1)
}
pub(super) fn render(source: &Source, output: Output) -> Result<Vec<u8>> {
    if !source.options.is_empty() {
        return Err("invalidInput");
    }
    let look = Look::resolve(None, None).map_err(|e| e.error)?;
    let layout = Layout::solve(&Request::parse(&json!({"plot":source.plot}))?, &look)?;
    let (w, h) = (layout.plot.width, layout.plot.height);
    check_size(w, h)?;
    if w < 160. || h < 100. {
        return Err("doesNotFit");
    }
    let mut ink = String::new();
    let mut rows = Vec::new();
    let mut seen = HashSet::new();
    let mut add = |id: String, cells: [Value; 2], shape: ir::Shape| -> Result<()> {
        if !valid(&id) || !seen.insert(id.clone()) || rows.len() >= 4096 {
            return Err("invalidInput");
        }
        rows.push(Row {
            id,
            cells,
            shape: Some(shape),
            missing: vec![],
        });
        Ok(())
    };
    let rect = |x, y, width, height| ir::Shape::Rect {
        x,
        y,
        width,
        height,
    };
    let text = |x: f64, y: f64, size: f64, s: &str| {
        format!(
            r##"<text text-anchor="middle" fill="#173747" x="{x}" y="{y}" font-size="{size}" textLength="{}" lengthAdjust="spacingAndGlyphs">{}</text>"##,
            (size * 0.56 * s.chars().count() as f64).min(w - 20.),
            label(s)
        )
    };
    let labels = match source.chart.as_str() {
        "big-number" => {
            let values: Vec<Amount> = decode(&source.data)?;
            let [now, previous, target] = values.as_slice() else {
                return Err("invalidInput");
            };
            if target.value <= 0.
                || values
                    .iter()
                    .any(|v| !valid(&v.id) || !(0.0..=1e12).contains(&v.value))
            {
                return Err("invalidInput");
            }
            let ratio = now.value / target.value;
            if !ratio.is_finite() || ratio > 1e12 {
                return Err("invalidInput");
            }
            let mid = w / 2.;
            let font = (h / 11.).min(16.);
            ink += &text(mid, h * 0.15, font, &now.id);
            ink += &text(mid, h * 0.48, font * 3., &ir::js_number(now.value));
            ink += &text(
                mid,
                h * 0.67,
                font,
                &format!(
                    "{:+} from {} ({})",
                    now.value - previous.value,
                    previous.id,
                    previous.value
                ),
            );
            ink += &text(
                mid,
                h * 0.84,
                font,
                &format!(
                    "{}% of {} ({})",
                    (ratio * 100.).round(),
                    target.id,
                    target.value
                ),
            );
            write!(ink,r##"<rect x="10" y="{}" width="{}" height="4" fill="#dce6eb"/><rect x="10" y="{}" width="{}" height="4" fill="#24724b"/>"##,h-10.,w-20.,h-10.,(w-20.)*ratio.min(1.)).unwrap();
            for (i, id) in ["value", "comparison", "target"].iter().enumerate() {
                add(
                    id.to_string(),
                    [json!(values[i].id), json!(values[i].value)],
                    rect(0., h * [0.2, 0.54, 0.72][i], w, h * [0.34, 0.18, 0.22][i]),
                )?;
            }
            ["Measure", "Value"]
        }
        "calendar-heatmap" => {
            let days: Vec<Day> = decode(&source.data)?;
            if days.is_empty() || days.len() > 1096 {
                return Err("invalidInput");
            }
            let start = day_index(&days[0].day)?;
            let peak = days.iter().filter_map(|d| d.orders).fold(1., f64::max);
            let weeks = (days.len() + start % 7).div_ceil(7);
            let step = ((w - 35.) / weeks as f64).min((h - 20.) / 7.);
            if step < 3. {
                return Err("doesNotFit");
            }
            let cell = step - 2.;
            for (i, name) in ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
                .iter()
                .enumerate()
            {
                ink += &text(
                    17.,
                    14. + (i as f64 + 0.5) * step,
                    10f64.min(step * 0.8),
                    name,
                );
            }
            for (i, d) in days.into_iter().enumerate() {
                if day_index(&d.day)? != start + i {
                    return Err("invalidInput");
                }
                let x = 34. + ((start % 7 + i) / 7) as f64 * step;
                let y = 10. + ((start + i) % 7) as f64 * step;
                if let Some(n) = d.orders {
                    if !(0.0..=1e12).contains(&n) {
                        return Err("invalidInput");
                    }
                    write!(ink,r##"<rect data-source-id="{}" x="{x}" y="{y}" width="{cell}" height="{cell}" fill="#26649a" opacity="{}"/>"##,d.day,0.15+0.85*n/peak).unwrap();
                    add(
                        d.day.clone(),
                        [json!(d.day), json!(n)],
                        rect(x, y, cell, cell),
                    )?;
                } else {
                    write!(ink,r##"<rect x="{x}" y="{y}" width="{cell}" height="{cell}" fill="none" stroke="#617381" stroke-dasharray="2 2"><title>{} · no report</title></rect>"##,d.day).unwrap();
                }
            }
            ["Day", "Orders"]
        }
        "unit-pile" => {
            let Units {
                unit_value,
                rows: items,
            } = decode(&source.data)?;
            if unit_value == 0
                || items.is_empty()
                || items.len() > 64
                || items.iter().any(|r| {
                    !valid(&r.id) || r.value.fract() != 0. || !(1.0..=1e9).contains(&r.value)
                })
            {
                return Err("invalidInput");
            }
            let count = |a: &Amount| (a.value as u32).div_ceil(unit_value);
            let band = w / items.len() as f64;
            let step = ((h - 28.) / items.iter().map(count).max().unwrap() as f64).min(band * 0.8);
            if step < 4. || band < 20. {
                return Err("doesNotFit");
            }
            for (i, a) in items.iter().enumerate() {
                let cx = band * (i as f64 + 0.5);
                ink += &text(
                    cx,
                    h - 6.,
                    12f64.min(band / (a.id.chars().count() as f64)),
                    &a.id,
                );
                for j in 0..count(a) {
                    let n = (a.value as u32 - j * unit_value).min(unit_value);
                    let half = step * 0.41;
                    let height = 2. * half * n as f64 / unit_value as f64;
                    let (x, y) = (cx - half, h - 24. - step * j as f64 - height);
                    let width = half * 2.;
                    write!(ink,r##"<rect x="{x}" y="{y}" width="{width}" height="{height}" rx="2" fill="#267582"/><path d="M{cx} {y} v{}" stroke="white" stroke-width="{}"/>"##,height*0.42,half*0.42).unwrap();
                    add(
                        format!("{}-{j}", a.id),
                        [json!(a.id), json!(n)],
                        rect(x, y, width, height),
                    )?;
                }
            }
            ["Category", "Amount"]
        }
        "plot" => {
            let points: Vec<Point> = decode(&source.data)?;
            write!(
                ink,
                r##"<path d="M28 10V{}H{}" fill="none" stroke="#557176"/>"##,
                h - 26.,
                w - 10.
            )
            .unwrap();
            for t in [0., 0.5, 1.] {
                let tick = ir::js_number(100. * t);
                ink += &text(28. + (w - 40.) * t, h - 8., 11., &tick);
                ink += &text(12., h - 22. - (h - 36.) * t, 11., &tick);
            }
            for p in points {
                if !(0.0..=100.).contains(&p.x) || !(0.0..=100.).contains(&p.y) {
                    return Err("invalidInput");
                }
                let (x, y) = (
                    28. + (w - 40.) * p.x / 100.,
                    h - 26. - (h - 36.) * p.y / 100.,
                );
                write!(ink,r##"<circle data-source-id="{}" cx="{x}" cy="{y}" r="6" fill="#267582"><title>{}</title></circle>"##,label(&p.id),label(&p.id)).unwrap();
                add(
                    p.id,
                    [json!(p.x), json!(p.y)],
                    ir::Shape::Point { x, y, radius: 6. },
                )?;
            }
            ["X", "Y"]
        }
        _ => return Err("invalidInput"),
    };
    if rows.is_empty() {
        return Err("invalidInput");
    }
    let (component, frame_type) = identity(&source.chart)?;
    finish(
        output,
        &layout,
        &look,
        Table {
            component,
            frame_type,
            title: source.title.as_deref().unwrap_or(component),
            labels,
            scope: "recipe readings",
            basis: "render",
            bar_traces: &[],
            rows,
        },
        &ink,
    )
}
