//! Wire projection and SVG paint for a revision of the live scatterplot.
use semiotic_scatter::{chart::layout, Scene};
use serde::{Deserialize, Serialize};
use std::fmt::{self, Write as _};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Labels {
    pub title: String,
    pub x_label: String,
    pub y_label: String,
    pub series_label: String,
}

impl Default for Labels {
    fn default() -> Self {
        Self {
            title: "Scatterplot".into(),
            x_label: "X".into(),
            y_label: "Y".into(),
            series_label: "Records".into(),
        }
    }
}

pub fn validate_labels(labels: &Labels) -> Result<(), &'static str> {
    for (field, text) in [
        ("title", &labels.title),
        ("xLabel", &labels.x_label),
        ("yLabel", &labels.y_label),
        ("seriesLabel", &labels.series_label),
    ] {
        if text.trim_matches(' ').is_empty()
            || text.chars().count() > 120
            || text
                .chars()
                .any(|c| c.is_control() || matches!(c, '\u{fffe}' | '\u{ffff}'))
        {
            return Err(field);
        }
    }
    Ok(())
}

// Normalize the JSON serializer's shortest round-trip digits into a compact
// tick label. Fixed exponent cutoffs keep both hosts' text and spacing identical.
fn tick_label(n: f64) -> String {
    if n == 0.0 {
        return "0".into();
    }
    let raw = serde_json::to_string(&n.abs()).expect("finite tick");
    let (mantissa, power) = raw.split_once('e').map_or((raw.as_str(), 0), |(m, e)| {
        (m, e.parse::<i32>().expect("JSON exponent"))
    });
    let point = mantissa.find('.').unwrap_or(mantissa.len()) as i32;
    let digits = mantissa.replace('.', "");
    let significant = digits.trim_start_matches('0');
    let exponent = point - (digits.len() - significant.len()) as i32 - 1 + power;
    let digits = significant.trim_end_matches('0');
    let mut label = if n.is_sign_negative() {
        "-".to_string()
    } else {
        String::new()
    };
    if !(-3..6).contains(&exponent) {
        label.push_str(&digits[..1]);
        if digits.len() > 1 {
            label.push('.');
            label.push_str(&digits[1..]);
        }
        write!(label, "e{exponent}").unwrap();
    } else if exponent < 0 {
        label.push_str("0.");
        label.push_str(&"0".repeat((-exponent - 1) as usize));
        label.push_str(digits);
    } else {
        let point = exponent as usize + 1;
        if point >= digits.len() {
            label.push_str(digits);
            label.push_str(&"0".repeat(point - digits.len()));
        } else {
            label.push_str(&digits[..point]);
            label.push('.');
            label.push_str(&digits[point..]);
        }
    }
    label
}

#[derive(Serialize)]
struct Tick {
    value: f64,
    pixel: f64,
    label: String,
}
#[derive(Serialize)]
struct Axis {
    field: &'static str,
    label: String,
    ticks: Vec<Tick>,
}
#[derive(Serialize)]
struct Axes {
    x: Axis,
    y: Axis,
}
#[derive(Serialize)]
struct Viewport {
    width: f64,
    height: f64,
}
#[derive(Serialize)]
struct Rect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}
#[derive(Serialize)]
struct Legend {
    label: String,
    fill: &'static str,
    radius: u32,
}
#[derive(Serialize)]
struct Column {
    field: &'static str,
    label: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Table {
    columns: [Column; 3],
    row_ids: Vec<u32>,
}
#[derive(Serialize)]
struct Access {
    navigation: Vec<u32>,
    table: Table,
}
#[derive(Serialize)]
struct Evidence {
    retained: usize,
    drawn: usize,
    omitted: usize,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Presentation {
    title: String,
    viewport: Viewport,
    plot_rect: Rect,
    mark_clip: &'static str,
    axes: Axes,
    legend: Legend,
    selected: Option<u32>,
    layers: [&'static str; 4],
    accessibility: Access,
    diagnostics: Vec<&'static str>,
    evidence: Evidence,
}

pub fn presentation(scene: &Scene, selected: Option<u32>, labels: &Labels) -> Presentation {
    let l = layout(
        scene,
        labels.title.chars().count(),
        labels.x_label.chars().count(),
        labels.y_label.chars().count(),
        labels.series_label.chars().count(),
        |x| tick_label(x).len(),
    );
    let axis = |field, label: &str, ticks: Vec<semiotic_scatter::chart::Tick>| Axis {
        field,
        label: label.into(),
        ticks: ticks
            .into_iter()
            .map(|t| Tick {
                value: t.value,
                pixel: t.pixel,
                label: tick_label(t.value),
            })
            .collect(),
    };
    let mut diagnostics = Vec::new();
    if scene.marks.is_empty() {
        diagnostics.push("emptyScene");
    }
    if !scene.omissions.is_empty() {
        diagnostics.push("missingCoordinates");
    }
    Presentation {
        title: labels.title.clone(),
        viewport: Viewport {
            width: l.width,
            height: l.height,
        },
        plot_rect: Rect {
            x: l.left,
            y: l.top,
            width: scene.plot.width,
            height: scene.plot.height,
        },
        mark_clip: "plotRect",
        axes: Axes {
            x: axis("x", &labels.x_label, l.x_ticks),
            y: axis("y", &labels.y_label, l.y_ticks),
        },
        legend: Legend {
            label: labels.series_label.clone(),
            fill: "#2468ac",
            radius: 3,
        },
        selected,
        layers: ["axes", "marks", "labels", "legend"],
        accessibility: Access {
            navigation: scene.marks.iter().map(|m| m.0).collect(),
            table: Table {
                columns: [
                    Column {
                        field: "id",
                        label: "Record ID".into(),
                    },
                    Column {
                        field: "x",
                        label: labels.x_label.clone(),
                    },
                    Column {
                        field: "y",
                        label: labels.y_label.clone(),
                    },
                ],
                row_ids: scene.rows.iter().map(|r| r.id).collect(),
            },
        },
        diagnostics,
        evidence: Evidence {
            retained: scene.rows.len(),
            drawn: scene.marks.len(),
            omitted: scene.omissions.len(),
        },
    }
}

// Escaping whitespace as a character reference also preserves exact source IDs
// through XML attribute-value normalization.
fn xml(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            '\t' => out.push_str("&#9;"),
            '\r' => out.push_str("&#13;"),
            '\n' => out.push_str("&#10;"),
            other => out.push(other),
        }
    }
    out
}

fn num(n: f64) -> String {
    serde_json::to_string(&n).expect("finite chart geometry")
}

pub fn write_svg(
    out: &mut impl fmt::Write,
    scene: &Scene,
    chart: &Presentation,
    source_name: impl Fn(u32) -> String,
) -> fmt::Result {
    let r = &chart.plot_rect;
    let (w, h) = (num(r.width), num(r.height));
    let (vw, vh) = (num(chart.viewport.width), num(chart.viewport.height));
    let title = xml(&chart.title);
    write!(
        out,
        r#"<svg xmlns="http://www.w3.org/2000/svg" role="img" font-family="sans-serif" viewBox="0 0 {vw} {vh}" width="{vw}" height="{vh}" data-source-revision="{}"><title>{title}</title><desc>{} of {} records plotted. {} omitted.</desc>"#,
        scene.source_revision,
        chart.evidence.drawn,
        chart.evidence.retained,
        chart.evidence.omitted
    )?;
    // The clipped nested viewport is self-contained when multiple charts are
    // embedded in the same document. It requires no document-global clip ID.
    write!(
        out,
        r##"<g transform="translate({} {})"><g data-layer="axes" font-family="monospace" font-size="11" fill="#394957"><path d="M0 0V{h}H{w}" fill="none" stroke="#79909e"/>"##,
        num(r.x),
        num(r.y)
    )?;
    for t in &chart.axes.x.ticks {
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
            t.label
        )?;
    }
    for t in &chart.axes.y.ticks {
        write!(
            out,
            r##"<g data-axis="y" transform="translate(0 {})"><path d="M0 0h-5" stroke="#79909e"/><text x="-8" dy=".35em" text-anchor="end">{}</text></g>"##,
            num(t.pixel),
            t.label
        )?;
    }
    write!(
        out,
        r#"</g><svg data-layer="marks" width="{w}" height="{h}" viewBox="0 0 {w} {h}" overflow="hidden" fill="{}">"#,
        chart.legend.fill
    )?;
    for &(id, x, y) in &scene.marks {
        let selected = if chart.selected == Some(id) {
            r##" data-selected="true" stroke="#121d28" stroke-width="2""##
        } else {
            ""
        };
        write!(
            out,
            r#"<circle data-record-id="{id}" data-source-id="{}" cx="{}" cy="{}" r="{}"{selected}/>"#,
            xml(&source_name(id)),
            num(x),
            num(y),
            chart.legend.radius
        )?;
    }
    write!(
        out,
        r##"</svg><g data-layer="labels" fill="#162936"><text y="-42" font-size="18" font-weight="600">{title}</text><text y="-14" font-size="12">{}</text><text y="{}" font-size="12">{}</text></g>"##,
        xml(&chart.axes.y.label),
        num(r.height + 41.0),
        xml(&chart.axes.x.label)
    )?;
    write!(
        out,
        r##"<g data-layer="legend" transform="translate(0 {})"><circle cx="3" cy="0" r="{}" fill="{}"/><text x="15" dy=".35em" font-size="12" fill="#394957">{}</text></g></g></svg>"##,
        num(r.height + 64.0),
        chart.legend.radius,
        chart.legend.fill,
        xml(&chart.legend.label)
    )?;
    Ok(())
}
