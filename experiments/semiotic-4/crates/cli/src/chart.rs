//! Wire projection and SVG paint for a revision of the live scatterplot.
use semiotic_chart_core::theme::{default_theme, sizes, ResolvedTheme, ThemeError};
use semiotic_chart_core::{num, tick_label, xml};
use semiotic_scatter::{
    chart::{layout_with_chrome, Around},
    Scene,
};
use serde::{Deserialize, Serialize};
use std::fmt;

/// What is drawn around the plot. Each part is drawn unless the request says
/// not: `axes`, `legend` and the title's `draw`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Chrome {
    pub x: bool,
    pub y: bool,
    pub legend: bool,
    pub title: bool,
}

impl Default for Chrome {
    fn default() -> Self {
        Self {
            x: true,
            y: true,
            legend: true,
            title: true,
        }
    }
}

/// A member a request writes as a flag or as an object. Read by hand: an
/// untagged enum would buffer the value.
pub enum FlagOr<T> {
    Flag(bool),
    Config(T),
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for FlagOr<T> {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Visit<T>(std::marker::PhantomData<T>);
        impl<'de, T: Deserialize<'de>> serde::de::Visitor<'de> for Visit<T> {
            type Value = FlagOr<T>;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("a boolean or an object")
            }
            fn visit_bool<E>(self, flag: bool) -> Result<FlagOr<T>, E> {
                Ok(FlagOr::Flag(flag))
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(
                self,
                map: A,
            ) -> Result<FlagOr<T>, A::Error> {
                T::deserialize(serde::de::value::MapAccessDeserializer::new(map))
                    .map(FlagOr::Config)
            }
        }
        d.deserialize_any(Visit(std::marker::PhantomData))
    }
}

/// `axes` as a request writes it: one flag for both, or `{ x, y }`.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AxesInput {
    #[serde(default, deserialize_with = "present")]
    x: Option<FlagOr<AxisInput>>,
    #[serde(default, deserialize_with = "present")]
    y: Option<FlagOr<AxisInput>>,
}

/// One axis: a flag for whether it is drawn, or its label, whether it is
/// drawn and whether a reader can brush along it. The points set its limits.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct AxisInput {
    #[serde(default, deserialize_with = "present")]
    label: Option<String>,
    #[serde(default, deserialize_with = "present")]
    draw: Option<bool>,
    #[serde(default, deserialize_with = "present")]
    brush: Option<FlagOr<BrushInput>>,
}

/// A brush is a reader's control, and a host's to draw: the engine checks
/// what the request says of one and draws nothing for it.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct BrushInput {
    #[serde(default, deserialize_with = "present")]
    step: Option<f64>,
    #[serde(default, deserialize_with = "present")]
    large_step: Option<f64>,
    #[serde(default, deserialize_with = "present")]
    snap: Option<bool>,
    #[serde(default, deserialize_with = "present")]
    min_span: Option<f64>,
    #[serde(default, deserialize_with = "present")]
    extent: Option<[f64; 2]>,
}

impl BrushInput {
    fn valid(&self) -> bool {
        let _ = self.snap;
        [self.step, self.large_step]
            .into_iter()
            .flatten()
            .all(|step| step > 0.0)
            && self.min_span.is_none_or(|span| span >= 0.0)
            && self.extent.is_none_or(|[lo, hi]| lo <= hi)
    }
}

impl AxisInput {
    fn read(axis: Option<FlagOr<Self>>) -> Result<Self, &'static str> {
        let axis = match axis {
            None => Self::default(),
            Some(FlagOr::Flag(draw)) => Self {
                draw: Some(draw),
                ..Self::default()
            },
            Some(FlagOr::Config(axis)) => axis,
        };
        match &axis.brush {
            Some(FlagOr::Config(brush)) if !brush.valid() => Err("invalidInput"),
            _ => Ok(axis),
        }
    }
}

/// `title` as a request writes it: its words, or `{ text, draw }` for a
/// chart that has a name and draws none.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TitleInput {
    #[serde(default, deserialize_with = "present")]
    text: Option<String>,
    #[serde(default, deserialize_with = "present")]
    draw: Option<bool>,
}

pub fn title<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<TitleInput>, D::Error> {
    struct Visit;
    impl<'de> serde::de::Visitor<'de> for Visit {
        type Value = TitleInput;
        fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
            f.write_str("text or { text, draw }")
        }
        fn visit_str<E>(self, text: &str) -> Result<TitleInput, E> {
            Ok(TitleInput {
                text: Some(text.into()),
                draw: None,
            })
        }
        fn visit_map<A: serde::de::MapAccess<'de>>(self, map: A) -> Result<TitleInput, A::Error> {
            TitleInput::deserialize(serde::de::value::MapAccessDeserializer::new(map))
        }
    }
    d.deserialize_any(Visit).map(Some)
}

/// A member that, when written, is not null.
pub fn present<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

/// The words and the surroundings a request asks for, from its `title`,
/// `axes`, `legend` and `seriesLabel`. A refusal names the member whose text
/// cannot be shown.
pub fn around(
    title: Option<TitleInput>,
    axes: Option<FlagOr<AxesInput>>,
    legend: Option<bool>,
    series_label: Option<String>,
) -> Result<(Labels, Chrome), serde_json::Value> {
    let axes = match axes {
        None => AxesInput::default(),
        Some(FlagOr::Flag(draw)) => AxesInput {
            x: Some(FlagOr::Flag(draw)),
            y: Some(FlagOr::Flag(draw)),
        },
        Some(FlagOr::Config(axes)) => axes,
    };
    let refused = |error| serde_json::json!({ "error": error });
    let (x, y) = (
        AxisInput::read(axes.x).map_err(refused)?,
        AxisInput::read(axes.y).map_err(refused)?,
    );
    let title = title.unwrap_or_default();
    let usual = Labels::default();
    let labels = Labels {
        title: title.text.unwrap_or(usual.title),
        x_label: x.label.unwrap_or(usual.x_label),
        y_label: y.label.unwrap_or(usual.y_label),
        series_label: series_label.unwrap_or(usual.series_label),
    };
    for (field, text) in [
        ("title", &labels.title),
        ("axes.x.label", &labels.x_label),
        ("axes.y.label", &labels.y_label),
        ("seriesLabel", &labels.series_label),
    ] {
        if !valid_label(text) {
            return Err(serde_json::json!({ "error": "invalidLabel", "field": field }));
        }
    }
    let chrome = Chrome {
        x: x.draw.unwrap_or(true),
        y: y.draw.unwrap_or(true),
        legend: legend.unwrap_or(true),
        title: title.draw.unwrap_or(true),
    };
    Ok((labels, chrome))
}

/// The radius of a point no style sizes and the width of the selection
/// ring, fitted to a plot.
pub fn point_sizes(
    width: f64,
    height: f64,
    theme: &ResolvedTheme,
) -> (sizes::Fitted, sizes::Fitted) {
    let short = sizes::short_side(width, height);
    // A theme's sizes keep their proportion to the built-in look's.
    let usual = default_theme();
    (
        sizes::POINT.fit_look(short, theme.marks.point.radius, usual.marks.point.radius),
        sizes::EMPHASIS.fit_look(
            short,
            theme.selection.stroke_width,
            usual.selection.stroke_width,
        ),
    )
}

/// The sizes a scatterplot's points are drawn at, when the plot was too small
/// for the theme's own or the request left part of the chart's surroundings out.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PointSizes {
    point_radius: f64,
    selection_width: f64,
    crowded: Vec<&'static str>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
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

fn valid_label(text: &str) -> bool {
    !text.trim_matches(' ').is_empty()
        && text.chars().count() <= 120
        && !text
            .chars()
            .any(|c| c.is_control() || matches!(c, '\u{fffe}' | '\u{ffff}'))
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
#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Interpolation {
    #[default]
    Area,
    Radius,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SizeScale {
    pub domain: [f64; 2],
    range: [f64; 2],
    pub label: String,
    #[serde(default)]
    scale: Interpolation,
}

impl SizeScale {
    fn valid(&self) -> bool {
        let [lo, hi] = self.domain;
        let [a, b] = self.range;
        lo >= 0.0 && lo <= hi && a >= 0.5 && a < b && b <= 32.0 && valid_label(&self.label)
    }

    fn channel(&self) -> &'static str {
        match self.scale {
            Interpolation::Area => "area",
            Interpolation::Radius => "radius",
        }
    }

    pub fn radius(&self, value: f64) -> f64 {
        let [lo, hi] = self.domain;
        let [a, b] = self.range;
        let t = if lo == hi {
            0.5
        } else {
            (value - lo) / (hi - lo)
        };
        match self.scale {
            Interpolation::Area => (a * a + (b * b - a * a) * t).sqrt(),
            Interpolation::Radius => a + (b - a) * t,
        }
    }
}

fn size_scale<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<SizeScale>, D::Error> {
    super::object::object(d).map(Some)
}

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct PointStyle {
    pub radius: Option<f64>,
    #[serde(deserialize_with = "size_scale")]
    pub size: Option<SizeScale>,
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
            && self
                .size
                .as_ref()
                .is_none_or(|s| self.radius.is_none() && s.valid())
            && self.opacity.is_none_or(|v| (0.0..=1.0).contains(&v))
    }

    pub fn valid(&self) -> bool {
        fn paint(s: &str) -> bool {
            s.strip_prefix('#').is_some_and(|v| {
                matches!(v.len(), 3 | 4 | 6 | 8) && v.bytes().all(|c| c.is_ascii_hexdigit())
            })
        }
        self.valid_numbers()
            && self.fill.as_deref().is_none_or(paint)
            && self.colors.values().all(|v| paint(v))
    }
}

#[derive(Serialize)]
struct Legend {
    label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    measure: Option<String>,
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
pub struct PointReading {
    pub size: Option<f64>,
    pub radius: Option<f64>,
    pub coincident: Option<usize>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Presentation {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<SizeScale>,
    #[serde(skip)]
    pub readings: std::collections::BTreeMap<u32, PointReading>,
    #[serde(skip)]
    pub symbols: std::collections::BTreeMap<u32, Vec<[f64; 2]>>,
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
    #[serde(skip)]
    selection_width: f64,
    /// What is drawn around the plot, reported when the request left part out.
    #[serde(skip_serializing_if = "Option::is_none")]
    chrome: Option<Chrome>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sizes: Option<PointSizes>,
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
    chrome: Chrome,
    scale: Option<&SizeScale>,
) -> Presentation {
    let sizes = point_sizes(scene.plot.width, scene.plot.height, theme);
    let measure = scale.map(|s| format!("{} by {}", s.channel(), s.label));
    sized_presentation(scene, selected, labels, theme, chrome, sizes, measure)
}

/// The compiled snapshot profile pins its point glyph and selection width at every viewport.
#[cfg(not(target_arch = "wasm32"))]
pub fn snapshot_presentation(scene: &Scene, labels: &Labels) -> Presentation {
    let theme = default_theme();
    let fixed = |size| sizes::Fitted {
        size,
        crowded: false,
    };
    sized_presentation(
        scene,
        None,
        labels,
        theme,
        Chrome::default(),
        (
            fixed(theme.marks.point.radius),
            fixed(theme.selection.stroke_width),
        ),
        None,
    )
}

fn sized_presentation(
    scene: &Scene,
    selected: Option<u32>,
    labels: &Labels,
    theme: &ResolvedTheme,
    chrome: Chrome,
    (point, ring): (sizes::Fitted, sizes::Fitted),
    measure: Option<String>,
) -> Presentation {
    let bleed = point.size + ring.size / 2.0;
    let short = sizes::short_side(scene.plot.width, scene.plot.height);
    let around = Around {
        x: chrome.x,
        y: chrome.y,
        legend: chrome.legend,
        title: chrome.title,
        // A side with nothing drawn on it keeps the room an edge point needs, at most a quarter of the plot.
        edge: sizes::inset(bleed, short),
    };
    let reported = chrome != Chrome::default()
        || point.size != theme.marks.point.radius
        || ring.size != theme.selection.stroke_width;
    let crowded = [("point", point.crowded), ("selection", ring.crowded)]
        .into_iter()
        .filter_map(|(name, crowded)| crowded.then_some(name))
        .collect();
    let l = layout_with_chrome(
        scene,
        around,
        labels.title.chars().count(),
        labels.x_label.chars().count(),
        labels.y_label.chars().count(),
        labels
            .series_label
            .chars()
            .count()
            .max(measure.as_deref().map_or(0, |s| s.chars().count())),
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
    if scene
        .omissions
        .iter()
        .any(|(_, fields)| fields.iter().any(|&f| f != "size"))
    {
        diagnostics.push("missingCoordinates");
    }
    Presentation {
        size: None,
        readings: Default::default(),
        symbols: Default::default(),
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
        mark_bleed: bleed,
        selection_half: ring.size / 2.0,
        selection_width: ring.size,
        chrome: (chrome != Chrome::default()).then_some(chrome),
        sizes: reported.then_some(PointSizes {
            point_radius: point.size,
            selection_width: ring.size,
            crowded,
        }),
        axes: Axes {
            x: axis("x", &labels.x_label, l.x_ticks),
            y: axis("y", &labels.y_label, l.y_ticks),
        },
        // The wire scene carries concrete values, which a canvas can paint.
        legend: Legend {
            label: labels.series_label.clone(),
            measure,
            fill: theme.series().color.hex(),
            radius: point.size,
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

    fn label_inset(&self) -> f64 {
        if self.size.is_some() {
            self.mark_bleed
        } else {
            0.0
        }
    }

    pub fn size_points(&mut self, scale: &SizeScale) {
        self.size = Some(scale.clone());
        let bleed = scale.range[1] + self.selection_half;
        self.mark_bleed = bleed;
        // Keep edge circles clear of tick text, axis labels and the legend.
        self.plot_rect.x += bleed;
        self.plot_rect.y += bleed;
        self.viewport.width += 2.0 * bleed;
        self.viewport.height += 2.0 * bleed;
        if self.chrome.unwrap_or_default().legend {
            self.viewport.height += 18.0;
        }
        if let Some(sizes) = &mut self.sizes {
            sizes.point_radius = scale.range[1];
            sizes.crowded.retain(|role| *role != "point");
        }
        self.accessibility.table.columns.extend([
            Column {
                field: "size",
                label: scale.label.clone(),
            },
            Column {
                field: "coincident",
                label: "Other points at these coordinates".into(),
            },
        ]);
        if self.readings.values().any(|r| r.size.is_none()) {
            self.diagnostics.push("missingSize");
        }
        if self
            .readings
            .values()
            .any(|r| r.coincident.is_some_and(|n| n > 0))
        {
            self.diagnostics.push("coincidentPoints");
        }
    }

    pub fn style_points(&mut self, style: &PointStyle) {
        // A radius the request states is drawn as stated.
        if let Some(radius) = style.radius {
            self.legend.radius = radius;
            self.mark_bleed = radius + self.selection_half;
            if let Some(sizes) = &mut self.sizes {
                sizes.point_radius = radius;
                sizes.crowded.retain(|role| *role != "point");
            }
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
    let inset = chart.label_inset();
    let size_note = chart.size.as_ref().map_or_else(String::new, |s| {
        format!(" Point {} encodes {}.", s.channel(), xml(&s.label))
    });
    write!(
        out,
        r#"<svg xmlns="http://www.w3.org/2000/svg" role="img" font-family="{}" viewBox="0 0 {vw} {vh}" width="{vw}" height="{vh}" data-source-revision="{}"><title>{title}</title><desc>{} of {} records plotted. {} omitted.{size_note}</desc>"#,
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
    let drawn = chart.chrome.unwrap_or_default();
    let lines = match (drawn.x, drawn.y) {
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
    let tick = if axis.tick.visible {
        format!(
            r#" stroke="{}"{}"#,
            axis.tick.color.attr(mode),
            stroke_width(axis.tick.width)
        )
    } else {
        r#" stroke="none""#.to_owned()
    };
    let x_label_y = 19.0 + inset;
    let y_label_x = -8.0 - inset;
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
            r#"<g data-axis="x" transform="translate({} {h})"><path d="M0 0v5"{tick}/><text y="{x_label_y}" text-anchor="{anchor}">{}</text></g>"#,
            num(t.pixel),
            t.label
        )?;
    }
    for t in &chart.axes.y.ticks {
        write!(
            out,
            r#"<g data-axis="y" transform="translate(0 {})"><path d="M0 0h-5"{tick}/><text x="{y_label_x}" dy=".35em" text-anchor="end">{}</text></g>"#,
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
        chart.selection_width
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
        let reading = chart.readings.get(&id);
        let detail = reading
            .and_then(|r| r.size.zip(r.coincident))
            .map_or_else(String::new, |(size, others)| {
                format!(r#" data-size="{size}" data-coincident="{others}""#)
            });
        let radius = reading
            .and_then(|r| r.radius)
            .unwrap_or(chart.legend.radius);
        if let Some(v) = chart.symbols.get(&id) {
            write!(
                out,
                r#"<path data-record-id="{id}" data-source-id="{}" transform="translate({} {})" stroke-linejoin="round" d=""#,
                xml(&source_name(id)),
                num(x),
                num(y)
            )?;
            for (i, [a, b]) in v.iter().enumerate() {
                write!(
                    out,
                    "{}{} {}",
                    if i == 0 { "M" } else { "L" },
                    num(a * radius),
                    num(b * radius)
                )?;
            }
            write!(out, r#"Z"{detail}{fill}{opacity}{selected}/>"#)?;
        } else {
            write!(
                out,
                r#"<circle data-record-id="{id}" data-source-id="{}" cx="{}" cy="{}" r="{}"{detail}{fill}{opacity}{selected}/>"#,
                xml(&source_name(id)),
                num(x),
                num(y),
                radius
            )?;
        }
    }
    if chart.chrome.is_some() || chart.size.is_some() {
        return furnished(out, chart, theme, series, &family);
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
    legend(out, chart, theme, series, &family)
}

/// The labels and the legend of a chart that leaves part of them out.
fn furnished(
    out: &mut impl fmt::Write,
    chart: &Presentation,
    theme: &ResolvedTheme,
    series: &str,
    family: &dyn Fn(&str) -> String,
) -> fmt::Result {
    let (mode, t, drawn) = (
        theme.paint,
        &theme.typography,
        chart.chrome.unwrap_or_default(),
    );
    write!(
        out,
        r#"</svg><g data-layer="labels" fill="{}">"#,
        theme.colors.text.attr(mode)
    )?;
    let inset = chart.label_inset();
    let title_y = -42.0 - inset;
    let label_y = -14.0 - inset;
    if drawn.title {
        write!(
            out,
            r#"<text y="{title_y}" font-size="18" font-weight="{}"{}>{}</text>"#,
            t.title_weight,
            family(&t.title_font_family.attr(mode)),
            xml(&chart.title)
        )?;
    }
    if drawn.y {
        write!(
            out,
            r#"<text y="{label_y}" font-size="12">{}</text>"#,
            xml(&chart.axes.y.label)
        )?;
    }
    if drawn.x {
        write!(
            out,
            r#"<text y="{}" font-size="12">{}</text>"#,
            num(chart.plot_rect.height + 41.0 + inset),
            xml(&chart.axes.x.label)
        )?;
    }
    out.write_str("</g>")?;
    if drawn.legend {
        return legend(out, chart, theme, series, family);
    }
    out.write_str("</g></svg>")
}

/// The legend, and the end of the chart.
fn legend(
    out: &mut impl fmt::Write,
    chart: &Presentation,
    theme: &ResolvedTheme,
    series: &str,
    family: &dyn Fn(&str) -> String,
) -> fmt::Result {
    let (mode, t, r) = (theme.paint, &theme.typography, &chart.plot_rect);
    write!(
        out,
        r#"<g data-layer="legend" transform="translate(0 {})"><circle cx="3" cy="0" r="{}" fill="{series}"/><text x="15" dy=".35em" font-size="12"{} fill="{}">{}</text>"#,
        num(r.height + 64.0 + chart.label_inset()),
        chart.legend.radius,
        family(&t.legend_font_family.attr(mode)),
        theme.colors.text_secondary.attr(mode),
        xml(&chart.legend.label)
    )?;
    if let Some(measure) = &chart.legend.measure {
        write!(
            out,
            r#"<text x="15" y="18" dy=".35em" font-size="12"{} fill="{}">{}</text>"#,
            family(&t.legend_font_family.attr(mode)),
            theme.colors.text_secondary.attr(mode),
            xml(measure)
        )?;
    }
    out.write_str("</g></g></svg>")
}
