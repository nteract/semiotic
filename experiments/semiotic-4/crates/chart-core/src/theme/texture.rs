//! Textures drawn as clipped geometry over a filled mark.
//!
//! A texture is never an SVG paint server. `<pattern>` needs a document-wide
//! id, which collides as soon as two charts share a page, and a `url()` paint
//! is exactly what an SVG sanitizer has to refuse. One path in a nested,
//! clipping `<svg>` has neither problem and reads the same in every consumer.
use super::model::{Cell, PaintMode, TextureInput};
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
        cell: Cell,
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
                pitch,
                size,
                color,
                opacity,
                background,
                background_opacity,
            } => vec![
                ("type", "grid".into()),
                ("cell", cell.as_str().into()),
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
                    cell: cell.unwrap_or(Cell::Square),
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
                    // One dashed stroke per row draws every cell in it, so a
                    // lattice costs a few bytes per row, not per cell. A
                    // square is a dash as long as the stroke is wide; a dot
                    // is a round-capped dash too short to see.
                    let span = f64::from(columns - 1) * pitch;
                    let (start, length, dash, cap) = match cell {
                        Cell::Square => (left, span + size, *size, ""),
                        Cell::Dot => (
                            left + size / 2.0,
                            span + DOT,
                            DOT,
                            r#" stroke-linecap="round""#,
                        ),
                    };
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
