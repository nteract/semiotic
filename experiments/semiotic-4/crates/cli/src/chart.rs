//! Wire projection and SVG paint for a revision of the live scatterplot.
use semiotic_chart_core::theme::{ResolvedTheme, ThemeError};
use semiotic_chart_core::{num, tick_label, xml};
use semiotic_scatter::{chart::layout, Scene};
use serde::{Deserialize, Serialize};
use std::fmt;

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
#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct PointStyle {
    pub radius: Option<f64>,
    pub opacity: Option<f64>,
    pub fill: Option<String>,
    pub colors: std::collections::BTreeMap<String, String>,
}

/// Point colors as SVG paint. They equal the wire colors unless the theme
/// paints through the cascade.
#[derive(Default)]
pub struct PointPaint {
    pub fill: Option<String>,
    pub colors: std::collections::BTreeMap<String, String>,
}

impl PointStyle {
    /// Resolve point colors in a theme's scope, so a category can take a
    /// theme role (`var(--semiotic-category-2)`), a token or any theme color.
    /// The style keeps the concrete colors the wire scene reports.
    pub fn resolve(&mut self, theme: &ResolvedTheme) -> Result<PointPaint, ThemeError> {
        let mut paint = PointPaint::default();
        if let Some(fill) = &mut self.fill {
            let resolved = theme.paint("points.fill", fill)?;
            paint.fill = Some(resolved.attr(theme.paint));
            *fill = resolved.color.hex();
        }
        for (category, color) in &mut self.colors {
            let resolved = theme.paint("points.colors", color)?;
            paint
                .colors
                .insert(category.clone(), resolved.attr(theme.paint));
            *color = resolved.color.hex();
        }
        Ok(paint)
    }

    /// The paint for a style no theme has resolved: the authored hex colors.
    pub fn paint(&self) -> PointPaint {
        PointPaint {
            fill: self.fill.clone(),
            colors: self.colors.clone(),
        }
    }

    pub fn valid_numbers(&self) -> bool {
        self.radius.is_none_or(|v| v > 0.0 && v <= 32767.0)
            && self.opacity.is_none_or(|v| (0.0..=1.0).contains(&v))
    }

    pub fn valid(&self) -> bool {
        fn paint(s: &str) -> bool {
            s.strip_prefix('#').is_some_and(|v| {
                matches!(v.len(), 3 | 4 | 6 | 8) && v.bytes().all(|c| c.is_ascii_hexdigit())
            })
        }
        self.radius.is_none_or(|v| v > 0.0 && v <= 32767.0)
            && self.opacity.is_none_or(|v| (0.0..=1.0).contains(&v))
            && self.fill.as_deref().is_none_or(paint)
            && self.colors.values().all(|v| paint(v))
    }
}

#[derive(Serialize)]
struct Legend {
    label: String,
    fill: String,
    radius: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    opacity: Option<f64>,
}
#[derive(Serialize)]
struct Column {
    field: &'static str,
    label: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Table {
    columns: Vec<Column>,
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
    /// How far the mark clip extends beyond `plot_rect` on every side: a
    /// point's radius and half its selection stroke. A point on a domain
    /// extreme is drawn whole and one beyond the domain is still cut off.
    mark_bleed: f64,
    #[serde(skip)]
    selection_half: f64,
    axes: Axes,
    legend: Legend,
    selected: Option<u32>,
    layers: [&'static str; 4],
    accessibility: Access,
    diagnostics: Vec<&'static str>,
    evidence: Evidence,
}

pub fn presentation(
    scene: &Scene,
    selected: Option<u32>,
    labels: &Labels,
    theme: &ResolvedTheme,
) -> Presentation {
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
        mark_bleed: theme.marks.point.radius + theme.selection.stroke_width / 2.0,
        selection_half: theme.selection.stroke_width / 2.0,
        axes: Axes {
            x: axis("x", &labels.x_label, l.x_ticks),
            y: axis("y", &labels.y_label, l.y_ticks),
        },
        // The wire scene carries concrete values, which a canvas can paint.
        legend: Legend {
            label: labels.series_label.clone(),
            fill: theme.series().color.hex(),
            radius: theme.marks.point.radius,
            opacity: Some(theme.marks.point.opacity).filter(|opacity| *opacity < 1.0),
        },
        selected,
        layers: ["axes", "marks", "labels", "legend"],
        accessibility: Access {
            navigation: scene.marks.iter().map(|m| m.0).collect(),
            table: Table {
                columns: vec![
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

impl Presentation {
    pub(super) fn semantic_geometry(
        &self,
    ) -> (
        &str,
        [&str; 2],
        [f64; 2],
        semiotic_chart_core::semantic::Rect,
        f64,
    ) {
        let p = &self.plot_rect;
        (
            &self.title,
            [&self.axes.x.label, &self.axes.y.label],
            [self.viewport.width, self.viewport.height],
            semiotic_chart_core::semantic::Rect {
                x: p.x,
                y: p.y,
                width: p.width,
                height: p.height,
            },
            self.legend.radius,
        )
    }

    pub fn style_points(&mut self, style: &PointStyle) {
        if let Some(radius) = style.radius {
            self.legend.radius = radius;
            self.mark_bleed = radius + self.selection_half;
        }
        if let Some(fill) = &style.fill {
            self.legend.fill.clone_from(fill);
        }
        if style.opacity.is_some() {
            self.legend.opacity = style.opacity;
        }
        if !style.colors.is_empty() {
            self.accessibility.table.columns.push(Column {
                field: "category",
                label: "Category".into(),
            });
        }
    }

    /// Axes and margins can change with the domain while table, labels, and
    /// legend stay fixed. These are the only presentation fields to replace.
    pub fn geometry(&self, scene: &Scene) -> serde_json::Value {
        serde_json::json!({
            "xDomain": scene.x_domain, "yDomain": scene.y_domain,
            "viewport": self.viewport, "plotRect": self.plot_rect, "axes": self.axes
        })
    }

    pub fn set_evidence(&mut self, retained: usize, drawn: usize) {
        self.evidence = Evidence {
            retained,
            drawn,
            omitted: retained - drawn,
        };
    }
}

/// A stroke width attribute, omitted at SVG's own default of one.
fn stroke_width(width: f64) -> String {
    if width == 1.0 {
        String::new()
    } else {
        format!(r#" stroke-width="{width}""#)
    }
}

/// `series` is the paint of a point no category colors: the theme's series
/// color, or the request's own `points.fill`.
pub fn write_svg<'a>(
    out: &mut impl fmt::Write,
    scene: &Scene,
    chart: &Presentation,
    theme: &ResolvedTheme,
    series: &str,
    source_name: impl Fn(u32) -> String,
    point_fill: impl Fn(u32) -> Option<&'a str>,
) -> fmt::Result {
    let (mode, t, axis) = (theme.paint, &theme.typography, &theme.axis);
    let family = |own: &str| {
        if own == t.font_family.attr(mode) {
            String::new()
        } else {
            format!(r#" font-family="{}""#, xml(own))
        }
    };
    let r = &chart.plot_rect;
    let (w, h) = (num(r.width), num(r.height));
    let (vw, vh) = (num(chart.viewport.width), num(chart.viewport.height));
    let title = xml(&chart.title);
    write!(
        out,
        r#"<svg xmlns="http://www.w3.org/2000/svg" role="img" font-family="{}" viewBox="0 0 {vw} {vh}" width="{vw}" height="{vh}" data-source-revision="{}"><title>{title}</title><desc>{} of {} records plotted. {} omitted.</desc>"#,
        xml(&t.font_family.attr(mode)),
        scene.source_revision,
        chart.evidence.drawn,
        chart.evidence.retained,
        chart.evidence.omitted
    )?;
    if let Some(background) = &theme.colors.background {
        write!(
            out,
            r#"<rect data-layer="background" width="{vw}" height="{vh}" fill="{}"/>"#,
            background.attr(mode)
        )?;
    }
    // The clipped nested viewport is self-contained when multiple charts are
    // embedded in the same document. It requires no document-global clip ID.
    // The scatterplot's layout is fixed, so type sizes and tick length are too.
    write!(
        out,
        r#"<g transform="translate({} {})"><g data-layer="axes" font-family="{}" font-size="11" fill="{}">"#,
        num(r.x),
        num(r.y),
        xml(&t.tick_font_family.attr(mode)),
        theme.colors.text_secondary.attr(mode)
    )?;
    if axis.line.visible {
        write!(
            out,
            r#"<path d="M0 0V{h}H{w}" fill="none" stroke="{}"{}/>"#,
            axis.line.color.attr(mode),
            stroke_width(axis.line.width)
        )?;
    }
    let tick = if axis.tick.visible {
        format!(
            r#" stroke="{}"{}"#,
            axis.tick.color.attr(mode),
            stroke_width(axis.tick.width)
        )
    } else {
        r#" stroke="none""#.to_owned()
    };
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
            r#"<g data-axis="x" transform="translate({} {h})"><path d="M0 0v5"{tick}/><text y="19" text-anchor="{anchor}">{}</text></g>"#,
            num(t.pixel),
            t.label
        )?;
    }
    for t in &chart.axes.y.ticks {
        write!(
            out,
            r#"<g data-axis="y" transform="translate(0 {})"><path d="M0 0h-5"{tick}/><text x="-8" dy=".35em" text-anchor="end">{}</text></g>"#,
            num(t.pixel),
            t.label
        )?;
    }
    let (edge, bw, bh) = (
        num(-chart.mark_bleed),
        num(r.width + 2.0 * chart.mark_bleed),
        num(r.height + 2.0 * chart.mark_bleed),
    );
    write!(
        out,
        r#"</g><svg data-layer="marks" x="{edge}" y="{edge}" width="{bw}" height="{bh}" viewBox="{edge} {edge} {bw} {bh}" overflow="hidden" fill="{series}">"#
    )?;
    let selection = format!(
        r#" data-selected="true" stroke="{}" stroke-width="{}""#,
        theme.selection.color.attr(mode),
        theme.selection.stroke_width
    );
    for &(id, x, y) in &scene.marks {
        let fill = point_fill(id).map_or_else(String::new, |f| format!(r#" fill="{f}""#));
        let opacity = chart
            .legend
            .opacity
            .map_or_else(String::new, |v| format!(r#" fill-opacity="{v}""#));
        let selected = if chart.selected == Some(id) {
            selection.as_str()
        } else {
            ""
        };
        write!(
            out,
            r#"<circle data-record-id="{id}" data-source-id="{}" cx="{}" cy="{}" r="{}"{fill}{opacity}{selected}/>"#,
            xml(&source_name(id)),
            num(x),
            num(y),
            chart.legend.radius
        )?;
    }
    write!(
        out,
        r#"</svg><g data-layer="labels" fill="{}"><text y="-42" font-size="18" font-weight="{}"{}>{title}</text><text y="-14" font-size="12">{}</text><text y="{}" font-size="12">{}</text></g>"#,
        theme.colors.text.attr(mode),
        t.title_weight,
        family(&t.title_font_family.attr(mode)),
        xml(&chart.axes.y.label),
        num(r.height + 41.0),
        xml(&chart.axes.x.label)
    )?;
    write!(
        out,
        r#"<g data-layer="legend" transform="translate(0 {})"><circle cx="3" cy="0" r="{}" fill="{series}"/><text x="15" dy=".35em" font-size="12"{} fill="{}">{}</text></g></g></svg>"#,
        num(r.height + 64.0),
        chart.legend.radius,
        family(&t.legend_font_family.attr(mode)),
        theme.colors.text_secondary.attr(mode),
        xml(&chart.legend.label)
    )?;
    Ok(())
}
