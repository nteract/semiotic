//! One angle scale for the measured arc, pointer and reference marks.
use super::{check, names, number, ordinal::Sample, within, Plot, Point, Result, Scene, Shape};
use serde::{Deserialize, Serialize};
use std::f64::consts::{PI, TAU};

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Gauge {
    rows: [Sample; 1],
    domain: Option<Point>,
    sweep: Option<f64>,
    arc_width: Option<f64>,
    #[serde(default)]
    corner_radius: f64,
    show_needle: Option<bool>,
    needle_color: Option<String>,
    center_label: Option<String>,
    #[serde(default)]
    annotations: Vec<Annotation>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "lowercase")]
enum Kind {
    #[default]
    Tick,
    Needle,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Annotation {
    value: f64,
    label: String,
    #[serde(default, rename = "type")]
    kind: Kind,
    color: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    pub corner_radius: f64,
    pub needle: f64,
    pub needle_color: Option<String>,
    pub hub: f64,
    pub value_y: f64,
    pub value_size: f64,
    pub caption: Option<String>,
    pub caption_size: f64,
    pub annotations: Vec<Guide>,
}

#[derive(Serialize)]
pub struct Guide {
    pub value: f64,
    pub label: String,
    pub color: Option<String>,
    pub needle: bool,
    pub from: Point,
    pub to: Point,
    pub at: Point,
    pub anchor: &'static str,
    pub size: f64,
}

fn color(ink: Option<&str>) -> Result<()> {
    check(
        ink.is_none_or(|s| {
            s.len() == 7
                && s.starts_with('#')
                && s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        }),
        "expected #rrggbb gauge color",
    )
}

fn text(label: &str) -> Result<()> {
    check(
        !label.trim().is_empty() && label.len() <= 128 && !label.chars().any(char::is_control),
        "expected a short gauge label",
    )
}

pub(super) fn solve(plot: Plot, data: Gauge, scene: &mut Scene) -> Result<()> {
    let [row] = data.rows;
    names([row.id.as_str()].into_iter())?;
    let [lo, hi] = data.domain.unwrap_or([0., 100.]);
    for v in [lo, hi, row.value] {
        number(v)?;
    }
    check(
        lo < hi && (lo..=hi).contains(&row.value),
        "gauge reading outside domain",
    )?;
    let sweep = data.sweep.unwrap_or(180.);
    let width = data.arc_width.unwrap_or(0.3);
    check(
        sweep > 0. && sweep <= 360.,
        "expected gauge sweep in (0,360]",
    )?;
    check(width > 0. && width < 1., "expected gauge arcWidth in (0,1)")?;
    check(
        data.corner_radius >= 0.,
        "expected non-negative gauge cornerRadius",
    )?;
    color(data.needle_color.as_deref())?;
    if let Some(caption) = &data.center_label {
        text(caption)?;
    }
    within(data.annotations.len() <= 32, "too many gauge annotations")?;

    let sweep = sweep.to_radians();
    let start = 1.5 * PI - sweep / 2.;
    let angle = |v: f64| start + (v - lo) / (hi - lo) * sweep;
    let needle = data.show_needle.unwrap_or(true);
    let pointer = needle
        || data
            .annotations
            .iter()
            .any(|a| matches!(a.kind, Kind::Needle));

    // Fit the arc, annotation ticks and text together in radius units. Keep
    // the pivot centered horizontally, even with an asymmetric set of labels.
    let mut side: f64 = 1.02;
    let mut top: f64 = 1.02;
    let mut bottom = -f64::cos(sweep / 2.);
    let mut annotations = Vec::new();
    for ann in data.annotations {
        check(
            (lo..=hi).contains(&ann.value),
            "gauge annotation outside domain",
        )?;
        text(&ann.label)?;
        color(ann.color.as_deref())?;
        let a = angle(ann.value);
        let along = |r: f64| [a.cos() * r, a.sin() * r];
        let at = along(1.13);
        let anchor = if a.cos().abs() < 0.25 {
            "middle"
        } else if a.cos() > 0. {
            "start"
        } else {
            "end"
        };
        let chars = ann.label.chars().count() as f64;
        let size = 0.096f64.min(1. / chars);
        let span = chars * size * if anchor == "middle" { 0.36 } else { 0.72 };
        side = side.max(at[0].abs() + span + 0.03);
        top = top.max(-at[1] + size * 0.65);
        bottom = bottom.max(at[1] + size * 0.65);
        let reference = matches!(ann.kind, Kind::Needle);
        annotations.push(Guide {
            label: ann.label,
            value: ann.value,
            color: ann.color,
            needle: reference,
            anchor,
            from: along(if reference { 0. } else { 0.98 - width }),
            to: along(1.06),
            at,
            size,
        });
    }
    // Keep the number out of the needle's travel. A nearly closed dial
    // or a thick band leaves no room in the gap, so use the space below.
    let below = width > 0.5 || (pointer && sweep > TAU * 0.75);
    let value_y = if below {
        bottom.max(0.) + 0.16
    } else if pointer {
        0.255
    } else if sweep <= PI {
        -0.19
    } else {
        0.
    };
    bottom = bottom.max(
        value_y
            + if data.center_label.is_some() {
                0.25
            } else {
                0.13
            },
    );
    if pointer {
        bottom = bottom.max(0.49);
    }
    let outer = (plot.width / (2. * side)).min(plot.height / (top + bottom + 0.02));
    let center = [
        plot.width / 2.,
        (plot.height + (top - bottom - 0.02) * outer) / 2.,
    ];
    let inner = outer * (1. - width);
    for guide in &mut annotations {
        for pt in [&mut guide.from, &mut guide.to, &mut guide.at] {
            *pt = [center[0] + outer * pt[0], center[1] + outer * pt[1]];
        }
        guide.size = (guide.size * outer).min(13.);
    }
    for (role, end) in [("track", start + sweep), ("reading", angle(row.value))] {
        scene.add(
            role,
            &[&row.id],
            Shape::Sector {
                center,
                inner,
                outer,
                start,
                end,
            },
        )?;
    }
    let caption_size = data.center_label.as_ref().map_or(0., |text| {
        (outer * 0.10)
            .min(14.)
            .min(outer * 1.1 / text.chars().count() as f64)
    });
    scene.gauge = Some(Layout {
        corner_radius: data.corner_radius,
        needle: if needle {
            (inner - (outer * 0.045).min(7.)).max(outer * 0.3)
        } else {
            0.
        },
        needle_color: data.needle_color,
        hub: if pointer { (outer * 0.045).min(6.) } else { 0. },
        value_y: center[1] + value_y * outer,
        value_size: (outer * 0.205).min(outer * 0.9 / row.value.to_string().len() as f64),
        caption: data.center_label,
        caption_size,
        annotations,
    });
    Ok(())
}
