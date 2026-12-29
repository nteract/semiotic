//! Textures drawn as clipped geometry over a filled mark.
//!
//! Rectangular bar snapshots use bounded geometry without resource URLs.
//! The mounted renderers and standalone shape exports share a repeating tile.
use super::model::{Cell, CellShape, PaintMode, Shade, TextureInput};
use super::resolve::{Diagnostic, Level, Paint, ThemeError};
use crate::num;
use serde_json::{Map, Value};
use std::fmt::{self, Write};

/// The most stripes or cells one mark may carry. A coarser lattice is drawn
/// past this, so a texture cannot dominate the output budget.
const MAX_STRIPES: f64 = 512.0;
const MAX_CELLS: f64 = 4096.0;
/// The length of the dash a round cap turns into a dot.
const DOT: f64 = 0.01;

#[derive(Clone, Debug, PartialEq)]
pub enum Texture {
    Hatch {
        background: Option<Paint>,
        /// `None` draws the stripes in the mark's own color.
        stroke: Option<Paint>,
        line_width: f64,
        spacing: f64,
        /// 0, 45, 90 or 135 degrees, clockwise from horizontal.
        angle: u16,
        line_opacity: f64,
    },
    Grid {
        cell: CellShape,
        shade: Option<Shade>,
        density: f64,
        pitch: f64,
        size: f64,
        /// `None` draws the cells in the mark's own color.
        color: Option<Paint>,
        opacity: f64,
        background: Option<Paint>,
        /// The opacity of what lies behind the cells: `background` when it
        /// is given, otherwise the mark's own color.
        background_opacity: f64,
    },
}

/// A mark's box in plot pixels.
pub struct Area {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Two decimals are below a device pixel at any sensible zoom and keep a
/// lattice of hundreds of coordinates compact.
fn short(value: f64) -> f64 {
    let rounded = (value * 100.0).round() / 100.0;
    if rounded == 0.0 {
        0.0
    } else {
        rounded
    }
}

fn range(
    path: &str,
    name: &str,
    value: Option<f64>,
    default: f64,
    [lo, hi]: [f64; 2],
) -> Result<f64, ThemeError> {
    let value = value.unwrap_or(default);
    if value >= lo && value <= hi {
        Ok(value)
    } else {
        Err(ThemeError::new(
            "outOfRange",
            format!("{path}.{name}"),
            format!("expected {lo} to {hi}"),
        ))
    }
}

/// A 4×4 ordered dither keeps every occupied site when density increases.
/// The repeat has at most 16 glyphs, independent of the mark's pixel area.
fn lattice(
    out: &mut impl Write,
    cell: &CellShape,
    size: f64,
    pitch: f64,
    density: f64,
    [columns, rows]: [u32; 2],
    [left, top]: [f64; 2],
    first_row: u32,
) -> fmt::Result {
    const RANK: [[u8; 4]; 4] = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
    let count = (density * 16.).round() as u8;
    for row in 0..rows {
        for column in 0..columns {
            if RANK[(first_row + row) as usize % 4][column as usize % 4] >= count {
                continue;
            }
            let x = left + pitch * f64::from(column);
            let y = top + pitch * f64::from(row);
            let (l, t, r, b) = (short(x), short(y), short(x + size), short(y + size));
            let (cx, cy, half) = (short(x + size / 2.), short(y + size / 2.), short(size / 2.));
            match cell {
                CellShape::Named(Cell::Square) => write!(out, "M{l} {t}H{r}V{b}H{l}Z")?,
                CellShape::Named(Cell::Dot) => write!(
                    out,
                    "M{l} {cy}A{half} {half} 0 1 0 {r} {cy}A{half} {half} 0 1 0 {l} {cy}Z"
                )?,
                CellShape::Named(Cell::Diamond) => {
                    write!(out, "M{cx} {t}L{r} {cy}L{cx} {b}L{l} {cy}Z")?
                }
                CellShape::Named(Cell::Triangle) => write!(out, "M{cx} {t}L{r} {b}H{l}Z")?,
                CellShape::Polygon(vertices) => {
                    for (i, [u, v]) in vertices.iter().enumerate() {
                        write!(
                            out,
                            "{}{} {}",
                            if i == 0 { "M" } else { "L" },
                            short(x + u * size),
                            short(y + v * size)
                        )?;
                    }
                    out.write_char('Z')?;
                }
                CellShape::Named(Cell::Cross) => {
                    let (a, c, d, e) = (
                        short(x + size / 3.),
                        short(x + 2. * size / 3.),
                        short(y + size / 3.),
                        short(y + 2. * size / 3.),
                    );
                    write!(out, "M{a} {t}H{c}V{d}H{r}V{e}H{c}V{b}H{a}V{e}H{l}V{d}H{a}Z")?
                }
            }
        }
    }
    Ok(())
}

impl Texture {
    /// The texture as a host reads it in a resolved theme.
    pub(super) fn report(&self) -> Value {
        let paint = |paint: &Option<Paint>| {
            paint
                .as_ref()
                .map_or(Value::Null, |paint| Value::String(paint.color.hex()))
        };
        let fields: Vec<(&str, Value)> = match self {
            Self::Hatch {
                background,
                stroke,
                line_width,
                spacing,
                angle,
                line_opacity,
            } => vec![
                ("type", "hatch".into()),
                ("background", paint(background)),
                ("stroke", paint(stroke)),
                ("lineWidth", (*line_width).into()),
                ("spacing", (*spacing).into()),
                ("angle", (*angle).into()),
                ("lineOpacity", (*line_opacity).into()),
            ],
            Self::Grid {
                cell,
                shade,
                density,
                pitch,
                size,
                color,
                opacity,
                background,
                background_opacity,
            } => vec![
                ("type", "grid".into()),
                (
                    "cell",
                    match cell {
                        CellShape::Named(kind) => kind.as_str().into(),
                        CellShape::Polygon(points) => serde_json::json!({"polygon":points}),
                    },
                ),
                ("shade", serde_json::json!(shade)),
                ("density", (*density).into()),
                ("pitch", (*pitch).into()),
                ("size", (*size).into()),
                ("color", paint(color)),
                ("opacity", (*opacity).into()),
                ("background", paint(background)),
                ("backgroundOpacity", (*background_opacity).into()),
            ],
        };
        let fields: Map<String, Value> = fields
            .into_iter()
            .map(|(key, value)| (key.to_owned(), value))
            .collect();
        Value::Object(fields)
    }

    /// Reduce an authored texture to concrete paint. `paint` resolves one
    /// color at the given path, in whatever scope the caller owns.
    pub(super) fn resolve(
        input: &TextureInput,
        path: &str,
        paint: &mut dyn FnMut(&str, &str) -> Result<Paint, ThemeError>,
        notes: &mut Vec<Diagnostic>,
    ) -> Result<Self, ThemeError> {
        let mut color = |name: &str, text: &Option<String>| -> Result<Option<Paint>, ThemeError> {
            text.as_deref()
                .map(|text| paint(&format!("{path}.{name}"), text))
                .transpose()
        };
        match input {
            TextureInput::Hatch {
                background,
                stroke,
                line_width,
                spacing,
                angle,
                line_opacity,
            } => {
                let authored = angle.unwrap_or(45.0);
                if !authored.is_finite() {
                    return Err(ThemeError::new(
                        "outOfRange",
                        format!("{path}.angle"),
                        "expected a finite angle",
                    ));
                }
                // Four exact directions need no trigonometry, so the native
                // and WASM engines emit the same coordinates.
                let turned = authored.rem_euclid(180.0);
                let angle = ((turned / 45.0).round() as u16 % 4) * 45;
                if f64::from(angle) != turned {
                    notes.push(Diagnostic {
                        level: Level::Info,
                        code: "angleSnapped",
                        path: format!("{path}.angle"),
                        detail: format!("{authored} degrees is drawn at {angle}"),
                    });
                }
                Ok(Self::Hatch {
                    background: color("background", background)?,
                    stroke: color("stroke", stroke)?,
                    line_width: range(path, "lineWidth", *line_width, 1.5, [0.25, 16.0])?,
                    spacing: range(path, "spacing", *spacing, 6.0, [2.0, 64.0])?,
                    angle,
                    line_opacity: range(path, "lineOpacity", *line_opacity, 1.0, [0.0, 1.0])?,
                })
            }
            TextureInput::Grid {
                cell,
                shade,
                density,
                pitch,
                size,
                color: ink,
                opacity,
                background,
                background_opacity,
            } => {
                let pitch = range(path, "pitch", *pitch, 6.0, [2.0, 64.0])?;
                // A background color is opaque unless it says otherwise. With
                // none, the cells stand alone unless the mark is asked to tint.
                let behind = if background.is_some() { 1.0 } else { 0.0 };
                Ok(Self::Grid {
                    cell: cell.clone().unwrap_or(CellShape::Named(Cell::Square)),
                    shade: *shade,
                    density: range(path, "density", *density, 1.0, [0.0, 1.0])?,
                    pitch,
                    size: range(path, "size", *size, pitch / 2.0, [0.5, pitch])?,
                    color: color("color", ink)?,
                    opacity: range(path, "opacity", *opacity, 1.0, [0.0, 1.0])?,
                    background: color("background", background)?,
                    background_opacity: range(
                        path,
                        "backgroundOpacity",
                        *background_opacity,
                        behind,
                        [0.0, 1.0],
                    )?,
                })
            }
        }
    }

    /// Whether the texture paints its own backdrop, hiding the mark's fill.
    pub fn covers(&self) -> bool {
        match self {
            Self::Hatch { background, .. } | Self::Grid { background, .. } => background.is_some(),
        }
    }

    /// The opacity a mark's solid interior takes under this texture when
    /// nothing else sets it. A texture stands in for the solid fill: drawn
    /// over an opaque interior of its own color it could not be seen.
    pub fn interior(&self) -> f64 {
        match self {
            Self::Grid {
                background: None,
                background_opacity,
                ..
            } => *background_opacity,
            _ => 0.0,
        }
    }

    /// Draw the texture over `area`, in the mark's color unless the texture
    /// names its own. The overlay is decoration: it takes no pointer events
    /// and is hidden from assistive technology, so the mark beneath it stays
    /// the one focusable, hit-testable record.
    pub fn write(
        &self,
        out: &mut impl Write,
        area: &Area,
        mark: &str,
        mode: PaintMode,
    ) -> fmt::Result {
        let (w, h) = (area.width, area.height);
        if !(w > 0.0 && h > 0.0) {
            return Ok(());
        }
        write!(
            out,
            r#"<svg data-layer="texture" aria-hidden="true" pointer-events="none" x="{}" y="{}" width="{}" height="{}" overflow="hidden">"#,
            num(area.x),
            num(area.y),
            num(w),
            num(h)
        )?;
        let backdrop = |out: &mut dyn Write, paint: &Option<Paint>, opacity: f64| -> fmt::Result {
            let Some(paint) = paint else { return Ok(()) };
            write!(
                out,
                r#"<rect width="{}" height="{}" fill="{}""#,
                num(w),
                num(h),
                paint.attr(mode)
            )?;
            if opacity < 1.0 {
                write!(out, r#" fill-opacity="{opacity}""#)?;
            }
            out.write_str("/>")
        };
        match self {
            Self::Hatch {
                background,
                stroke,
                line_width,
                spacing,
                angle,
                line_opacity,
            } => {
                backdrop(out, background, 1.0)?;
                let ink = stroke
                    .as_ref()
                    .map_or_else(|| mark.to_owned(), |p| p.attr(mode));
                write!(
                    out,
                    r#"<path fill="none" stroke="{ink}" stroke-width="{line_width}""#
                )?;
                if *line_opacity < 1.0 {
                    write!(out, r#" stroke-opacity="{line_opacity}""#)?;
                }
                out.write_str(" d=\"")?;
                // Each family of stripes is a level set `c` of one linear
                // form. The lattice of `c` is anchored at the plot origin, so
                // stripes line up across neighboring marks.
                let diagonal = std::f64::consts::SQRT_2;
                let (lo, hi, origin, unit) = match angle {
                    0 => (0.0, h, area.y, 1.0),
                    90 => (0.0, w, area.x, 1.0),
                    45 => (-h, w, area.x - area.y, diagonal),
                    _ => (0.0, w + h, area.x + area.y, diagonal),
                };
                let mut step = spacing * unit;
                while (hi - lo) / step > MAX_STRIPES {
                    step *= 2.0;
                }
                let mut c = ((lo + origin) / step).ceil() * step - origin;
                while c <= hi {
                    let at = short(c);
                    match angle {
                        0 => write!(out, "M0 {at}h{}", short(w))?,
                        90 => write!(out, "M{at} 0v{}", short(h))?,
                        45 => write!(out, "M{at} 0l{0} {0}", short(h))?,
                        _ => write!(out, "M{at} 0l{} {}", short(-h), short(h))?,
                    }
                    c += step;
                }
                out.write_str("\"/>")?;
            }
            Self::Grid {
                cell,
                shade,
                density,
                pitch,
                size,
                color,
                opacity,
                background,
                background_opacity,
            } => {
                backdrop(out, background, *background_opacity)?;
                // Whole cells only: a lattice is fitted and centered, never cut.
                let count = |extent: f64, pitch: f64| -> f64 {
                    if extent < *size {
                        0.0
                    } else {
                        ((extent - size) / pitch).floor() + 1.0
                    }
                };
                let mut pitch = *pitch;
                while count(w, pitch) * count(h, pitch) > MAX_CELLS {
                    pitch *= 2.0;
                }
                let (columns, rows) = (count(w, pitch) as u32, count(h, pitch) as u32);
                if columns > 0 && rows > 0 {
                    let inset = |extent: f64, cells: u32| {
                        (extent - (f64::from(cells - 1) * pitch + size)) / 2.0
                    };
                    let (left, top) = (inset(w, columns), inset(h, rows));
                    let ink = color
                        .as_ref()
                        .map_or_else(|| mark.to_owned(), |p| p.attr(mode));
                    if *density < 1. || !matches!(cell, CellShape::Named(Cell::Square | Cell::Dot))
                    {
                        if let Some(ramp) = shade {
                            for row in 0..rows {
                                let y = top + f64::from(row) * pitch;
                                let alpha = ramp.at(y + size / 2., h) * opacity;
                                write!(
                                    out,
                                    r#"<path fill="{ink}" fill-opacity="{alpha}" stroke="none" d=""#
                                )?;
                                lattice(
                                    out,
                                    cell,
                                    *size,
                                    pitch,
                                    *density,
                                    [columns, 1],
                                    [left, y],
                                    row,
                                )?;
                                out.write_str("\"/>")?;
                            }
                            return out.write_str("</svg>");
                        }
                        write!(
                            out,
                            r#"<path fill="{ink}" fill-opacity="{opacity}" stroke="none" d=""#
                        )?;
                        lattice(
                            out,
                            cell,
                            *size,
                            pitch,
                            *density,
                            [columns, rows],
                            [left, top],
                            0,
                        )?;
                        return out.write_str("\"/></svg>");
                    }
                    // One dashed stroke per row draws every cell in it, so a
                    // lattice costs a few bytes per row, not per cell. A
                    // square is a dash as long as the stroke is wide; a dot
                    // is a round-capped dash too short to see.
                    let span = f64::from(columns - 1) * pitch;
                    let (start, length, dash, cap) = match cell {
                        CellShape::Named(Cell::Square) => (left, span + size, *size, ""),
                        _ => (
                            left + size / 2.0,
                            span + DOT,
                            DOT,
                            r#" stroke-linecap="round""#,
                        ),
                    };
                    if let Some(ramp) = shade {
                        for row in 0..rows {
                            let y = top + size / 2.0 + f64::from(row) * pitch;
                            let alpha = ramp.at(y, h) * opacity;
                            write!(
                                out,
                                r#"<path fill="none" stroke="{ink}" stroke-width="{}"{cap} stroke-dasharray="{} {}" stroke-opacity="{alpha}" d="M{} {}h{}"/>"#,
                                short(*size),
                                short(dash),
                                short(pitch - dash),
                                short(start),
                                short(y),
                                short(length)
                            )?;
                        }
                        return out.write_str("</svg>");
                    }
                    write!(
                        out,
                        r#"<path fill="none" stroke="{ink}" stroke-width="{}"{cap} stroke-dasharray="{} {}""#,
                        short(*size),
                        short(dash),
                        short(pitch - dash)
                    )?;
                    if *opacity < 1.0 {
                        write!(out, r#" stroke-opacity="{opacity}""#)?;
                    }
                    out.write_str(" d=\"")?;
                    for row in 0..rows {
                        let y = top + size / 2.0 + f64::from(row) * pitch;
                        write!(out, "M{} {}h{}", short(start), short(y), short(length))?;
                    }
                    out.write_str("\"/>")?;
                }
            }
        }
        out.write_str("</svg>")
    }
}
/// One plot-aligned repeat. Only the engine constructs the path and resolves
/// its colors. Hosts repeat it inside the actual mark, including its holes.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tile {
    side: f64,
    path: String,
    stroke: f64,
    ink: Option<String>,
    opacity: f64,
    background: Option<String>,
    tint: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    shade: Option<Shade>,
}

impl Texture {
    pub fn tile(&self, fill_opacity: Option<f64>) -> Tile {
        let color = |p: &Option<Paint>| p.as_ref().map(|v| v.color.hex());
        let tint = fill_opacity.unwrap_or_else(|| self.interior());
        match self {
            Self::Grid {
                pitch,
                size,
                cell,
                shade,
                density,
                color: fore,
                opacity,
                background,
                background_opacity,
            } => {
                let mut path = String::new();
                let span = if *density == 1. { 1 } else { 4 };
                // When the gutter is odd, a centered square has four half-pixel
                // corners. SVG and Canvas disagree on their covered area in
                // WebKit. Put the extra pixel of space after each square.
                let mut inset = (pitch - size) / 2.;
                if matches!(cell, CellShape::Named(Cell::Square))
                    && pitch.fract() == 0.
                    && size.fract() == 0.
                {
                    inset = inset.floor();
                }
                lattice(
                    &mut path,
                    cell,
                    *size,
                    *pitch,
                    *density,
                    [span, span],
                    [inset; 2],
                    0,
                )
                .unwrap();
                Tile {
                    shade: *shade,
                    side: *pitch * f64::from(span),
                    path,
                    stroke: 0.,
                    ink: color(fore),
                    opacity: *opacity,
                    tint: if background.is_some() {
                        *background_opacity
                    } else {
                        tint
                    },
                    background: color(background),
                }
            }
            Self::Hatch {
                spacing,
                angle,
                stroke,
                line_width,
                line_opacity,
                background,
            } => {
                let side = if angle % 90 == 0 {
                    *spacing
                } else {
                    spacing * std::f64::consts::SQRT_2
                };
                let mid = side / 2.;
                let twice = 2. * side;
                // Extend through the corners. The two neighboring stripes cover
                // the triangles that would otherwise become gaps at each seam.
                let path = match angle {
                    0 => format!("M0 {mid}H{side}"),
                    90 => format!("M{mid} 0V{side}"),
                    45 => format!(
                        "M-{side} 0L{side} {twice}M0 0L{side} {side}M0 -{side}L{twice} {side}"
                    ),
                    _ => format!(
                        "M-{side} {side}L{side} -{side}M0 {side}L{side} 0M0 {twice}L{twice} 0"
                    ),
                };
                Tile {
                    side,
                    shade: None,
                    path,
                    stroke: *line_width,
                    ink: color(stroke),
                    opacity: *line_opacity,
                    tint: if background.is_some() { 1. } else { tint },
                    background: color(background),
                }
            }
        }
    }
}

impl Shade {
    fn at(&self, y: f64, height: f64) -> f64 {
        short(self.top + (self.bottom - self.top) * (y / height).clamp(0., 1.))
    }
}

impl Tile {
    /// Only for engine-produced standalone SVG. No authored URL, markup or
    /// external reference is accepted. Inline bar snapshots use Texture::write.
    pub fn svg(&self, out: &mut String, color: &str) -> String {
        self.svg_in(out, color, 0., self.side * 4.)
    }

    pub fn svg_in(&self, out: &mut String, color: &str, top: f64, height: f64) -> String {
        let ink = self.ink.as_deref().unwrap_or(color);
        let base = self.background.as_deref().unwrap_or(color);
        let mut body = String::new();
        if self.tint > 0. {
            write!(body, r#"<rect width="{0}" height="{0}" fill="{base}" fill-opacity="{1}" stroke="none"/>"#, self.side, self.tint).unwrap();
        }
        let cell_start = body.len();
        let (fill, stroke) = if self.stroke > 0. {
            ("none", ink)
        } else {
            (ink, "none")
        };
        write!(
            body,
            r#"<path d="{}" fill="{fill}" stroke="{stroke}" stroke-width="{}" opacity="{}"/>"#,
            self.path, self.stroke, self.opacity
        )
        .unwrap();
        // Include the content as well as position so different charts can
        // share an inline document without picking up another chart's color.
        let key = body
            .bytes()
            .chain(self.shade.into_iter().flat_map(|s| {
                s.top
                    .to_le_bytes()
                    .into_iter()
                    .chain(s.bottom.to_le_bytes())
            }))
            .fold(self.side.to_bits(), |n, b| {
                n.wrapping_mul(16777619) ^ u64::from(b)
            });
        if let Some(shade) = self.shade.filter(|_| height > 0.) {
            // The alpha ramp belongs only to the cells. Neither the base tint
            // nor the outline is inside the mask.
            let id = format!(
                "s4-tile-{key:x}-{:x}-{:x}-{}",
                top.to_bits(),
                height.to_bits(),
                out.len()
            );
            let side = self.side;
            let (a, b) = (shade.top, shade.bottom);
            let cells = &body[cell_start..];
            write!(out, r#"<defs><pattern id="{id}-cell" patternUnits="userSpaceOnUse" width="{side}" height="{side}">{cells}</pattern><linearGradient id="{id}-ramp" x2="0" y2="1"><stop stop-color="white" stop-opacity="{a}"/><stop offset="1" stop-color="white" stop-opacity="{b}"/></linearGradient><mask id="{id}-mask" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#{id}-ramp)" stroke="none"/></mask><pattern id="{id}" patternUnits="userSpaceOnUse" y="{top}" width="{side}" height="{height}">"#).unwrap();
            if self.tint > 0. {
                write!(out, r#"<rect width="{side}" height="{height}" fill="{base}" fill-opacity="{}" stroke="none"/>"#, self.tint).unwrap();
            }
            write!(out, r#"<rect width="{side}" height="{height}" fill="url(#{id}-cell)" mask="url(#{id}-mask)" stroke="none"/></pattern></defs>"#).unwrap();
            return format!("url(#{id})");
        }
        let id = format!("s4-tile-{key:x}-{}", out.len());
        write!(out,r#"<defs><pattern id="{id}" patternUnits="userSpaceOnUse" width="{0}" height="{0}">{body}</pattern></defs>"#,self.side).unwrap();
        format!("url(#{id})")
    }
}
