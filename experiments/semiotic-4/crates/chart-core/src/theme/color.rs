//! Concrete sRGB colors for theme resolution, contrast checks and paint.
//!
//! Every comparison here is integer arithmetic. The native binaries and the
//! WASM engines therefore agree on each contrast decision and adjusted color,
//! which a transcendental `powf` from two different math libraries would not
//! guarantee.
use super::named::NAMED;
use std::fmt::Write as _;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Color {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub a: u8,
}

/// `round(linear(c) * 1e6)` for each 8-bit sRGB channel value.
const LINEAR: [u32; 256] = [
    0, 304, 607, 911, 1214, 1518, 1821, 2125, 2428, 2732, 3035, 3347, 3677, 4025, 4391, 4777, 5182,
    5605, 6049, 6512, 6995, 7499, 8023, 8568, 9134, 9721, 10330, 10960, 11612, 12286, 12983, 13702,
    14444, 15209, 15996, 16807, 17642, 18500, 19382, 20289, 21219, 22174, 23153, 24158, 25187,
    26241, 27321, 28426, 29557, 30713, 31896, 33105, 34340, 35601, 36889, 38204, 39546, 40915,
    42311, 43735, 45186, 46665, 48172, 49707, 51269, 52861, 54480, 56128, 57805, 59511, 61246,
    63010, 64803, 66626, 68478, 70360, 72272, 74214, 76185, 78187, 80220, 82283, 84376, 86500,
    88656, 90842, 93059, 95307, 97587, 99899, 102242, 104616, 107023, 109462, 111932, 114435,
    116971, 119538, 122139, 124772, 127438, 130136, 132868, 135633, 138432, 141263, 144128, 147027,
    149960, 152926, 155926, 158961, 162029, 165132, 168269, 171441, 174647, 177888, 181164, 184475,
    187821, 191202, 194618, 198069, 201556, 205079, 208637, 212231, 215861, 219526, 223228, 226966,
    230740, 234551, 238398, 242281, 246201, 250158, 254152, 258183, 262251, 266356, 270498, 274677,
    278894, 283149, 287441, 291771, 296138, 300544, 304987, 309469, 313989, 318547, 323143, 327778,
    332452, 337164, 341914, 346704, 351533, 356400, 361307, 366253, 371238, 376262, 381326, 386429,
    391572, 396755, 401978, 407240, 412543, 417885, 423268, 428690, 434154, 439657, 445201, 450786,
    456411, 462077, 467784, 473531, 479320, 485150, 491021, 496933, 502886, 508881, 514918, 520996,
    527115, 533276, 539479, 545724, 552011, 558340, 564712, 571125, 577580, 584078, 590619, 597202,
    603827, 610496, 617207, 623960, 630757, 637597, 644480, 651406, 658375, 665387, 672443, 679542,
    686685, 693872, 701102, 708376, 715694, 723055, 730461, 737910, 745404, 752942, 760525, 768151,
    775822, 783538, 791298, 799103, 806952, 814847, 822786, 830770, 838799, 846873, 854993, 863157,
    871367, 879622, 887923, 896269, 904661, 913099, 921582, 930111, 938686, 947307, 955973, 964686,
    973445, 982251, 991102, 1000000,
];

/// Relative luminance is scaled so that white is exactly this value.
const LUMINANCE_ONE: u64 = 10_000_000_000;
/// The WCAG flare term, 0.05, at the same scale.
const FLARE: u64 = LUMINANCE_ONE / 20;

fn number(text: &str) -> Option<f64> {
    let text = text.trim();
    // Rust's float grammar also names infinities and NaN. Neither is a channel.
    if text.is_empty()
        || text
            .bytes()
            .any(|b| b.is_ascii_alphabetic() && b != b'e' && b != b'E')
    {
        return None;
    }
    text.parse::<f64>().ok().filter(|v| v.is_finite())
}

fn alpha(part: Option<&&str>) -> Option<u8> {
    let Some(part) = part else { return Some(255) };
    let unit = match part.strip_suffix('%') {
        Some(percent) => number(percent)? / 100.0,
        None => number(part)?,
    };
    Some((unit.clamp(0.0, 1.0) * 255.0).round() as u8)
}

fn hsl(hue: f64, saturation: f64, lightness: f64) -> [u8; 3] {
    let h = hue.rem_euclid(360.0) / 60.0;
    let chroma = (1.0 - (2.0 * lightness - 1.0).abs()) * saturation;
    let x = chroma * (1.0 - (h.rem_euclid(2.0) - 1.0).abs());
    let (r, g, b) = match h as u32 {
        0 => (chroma, x, 0.0),
        1 => (x, chroma, 0.0),
        2 => (0.0, chroma, x),
        3 => (0.0, x, chroma),
        4 => (x, 0.0, chroma),
        _ => (chroma, 0.0, x),
    };
    let m = lightness - chroma / 2.0;
    [r, g, b].map(|c| ((c + m) * 255.0).round().clamp(0.0, 255.0) as u8)
}

impl Color {
    pub const WHITE: Self = Self::rgb(255, 255, 255);
    pub const BLACK: Self = Self::rgb(0, 0, 0);
    pub const TRANSPARENT: Self = Self {
        r: 0,
        g: 0,
        b: 0,
        a: 0,
    };

    pub const fn rgb(r: u8, g: u8, b: u8) -> Self {
        Self { r, g, b, a: 255 }
    }

    /// The closed color grammar a theme may use: hex with three, four, six or
    /// eight digits, `rgb()`/`rgba()`, `hsl()`/`hsla()`, `transparent` and the
    /// CSS named colors. Anything else is rejected, so no authored string
    /// reaches an SVG attribute without having been reduced to a color.
    pub fn parse(text: &str) -> Option<Self> {
        let text = text.trim();
        if let Some(digits) = text.strip_prefix('#') {
            return Self::hex_digits(digits);
        }
        let lower = text.to_ascii_lowercase();
        if lower == "transparent" {
            return Some(Self::TRANSPARENT);
        }
        if let Ok(at) = NAMED.binary_search_by(|(name, _)| (*name).cmp(lower.as_str())) {
            let [_, r, g, b] = NAMED[at].1.to_be_bytes();
            return Some(Self::rgb(r, g, b));
        }
        let (name, body) = lower.split_once('(')?;
        let body = body.strip_suffix(')')?;
        let parts: Vec<&str> = body
            .split(|c: char| c == ',' || c == '/' || c.is_ascii_whitespace())
            .filter(|part| !part.is_empty())
            .collect();
        if !matches!(parts.len(), 3 | 4) {
            return None;
        }
        match name.trim() {
            "rgb" | "rgba" => {
                let channel = |part: &str| -> Option<u8> {
                    let value = match part.strip_suffix('%') {
                        Some(percent) => number(percent)? * 2.55,
                        None => number(part)?,
                    };
                    Some(value.round().clamp(0.0, 255.0) as u8)
                };
                Some(Self {
                    r: channel(parts[0])?,
                    g: channel(parts[1])?,
                    b: channel(parts[2])?,
                    a: alpha(parts.get(3))?,
                })
            }
            "hsl" | "hsla" => {
                let hue = number(parts[0].strip_suffix("deg").unwrap_or(parts[0]))?;
                let saturation = number(parts[1].strip_suffix('%')?)? / 100.0;
                let lightness = number(parts[2].strip_suffix('%')?)? / 100.0;
                let [r, g, b] = hsl(hue, saturation.clamp(0.0, 1.0), lightness.clamp(0.0, 1.0));
                Some(Self {
                    r,
                    g,
                    b,
                    a: alpha(parts.get(3))?,
                })
            }
            _ => None,
        }
    }

    fn hex_digits(digits: &str) -> Option<Self> {
        if !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        let nibble = |i: usize| u8::from_str_radix(&digits[i..i + 1], 16).ok();
        let byte = |i: usize| u8::from_str_radix(&digits[i..i + 2], 16).ok();
        match digits.len() {
            3 | 4 => Some(Self {
                r: nibble(0)? * 17,
                g: nibble(1)? * 17,
                b: nibble(2)? * 17,
                a: if digits.len() == 4 {
                    nibble(3)? * 17
                } else {
                    255
                },
            }),
            6 | 8 => Some(Self {
                r: byte(0)?,
                g: byte(2)?,
                b: byte(4)?,
                a: if digits.len() == 8 { byte(6)? } else { 255 },
            }),
            _ => None,
        }
    }

    /// Six lowercase hex digits. Paint is always opaque: see [`Color::over`].
    pub fn hex(self) -> String {
        let mut out = String::with_capacity(7);
        write!(out, "#{:02x}{:02x}{:02x}", self.r, self.g, self.b).expect("string write");
        out
    }

    pub fn is_opaque(self) -> bool {
        self.a == 255
    }

    /// Flatten a translucent color onto an opaque backdrop. Themes resolve to
    /// opaque paint so the same six-digit value is correct in every SVG
    /// consumer, and so a contrast ratio is well defined.
    pub fn over(self, backdrop: Self) -> Self {
        let blend = |top: u8, under: u8| -> u8 {
            let a = u32::from(self.a);
            ((u32::from(top) * a + u32::from(under) * (255 - a) + 127) / 255) as u8
        };
        Self::rgb(
            blend(self.r, backdrop.r),
            blend(self.g, backdrop.g),
            blend(self.b, backdrop.b),
        )
    }

    /// WCAG relative luminance, where white is `LUMINANCE_ONE`.
    fn luminance(self) -> u64 {
        2126 * u64::from(LINEAR[self.r as usize])
            + 7152 * u64::from(LINEAR[self.g as usize])
            + 722 * u64::from(LINEAR[self.b as usize])
    }

    pub fn is_dark(self) -> bool {
        // Black text on this color has less contrast than white text does.
        self.contrast_hundredths(Self::BLACK) < self.contrast_hundredths(Self::WHITE)
    }

    fn contrast_terms(self, other: Self) -> (u64, u64) {
        let (a, b) = (self.luminance() + FLARE, other.luminance() + FLARE);
        if a >= b {
            (a, b)
        } else {
            (b, a)
        }
    }

    /// The WCAG contrast ratio in hundredths, rounded down: 4.5:1 is 450.
    pub fn contrast_hundredths(self, other: Self) -> u32 {
        let (hi, lo) = self.contrast_terms(other);
        (hi * 100 / lo) as u32
    }

    /// Whether the contrast ratio is at least `hundredths / 100`, exactly.
    pub fn meets(self, other: Self, hundredths: u32) -> bool {
        let (hi, lo) = self.contrast_terms(other);
        hi * 100 >= lo * u64::from(hundredths)
    }

    /// Step `steps` thirty-seconds of the way from this color to `target`.
    pub fn toward(self, target: Self, steps: u32) -> Self {
        let lerp = |from: u8, to: u8| -> u8 {
            let (from, to) = (i32::from(from), i32::from(to));
            (from + ((to - from) * steps as i32 + 16) / 32) as u8
        };
        Self::rgb(
            lerp(self.r, target.r),
            lerp(self.g, target.g),
            lerp(self.b, target.b),
        )
    }

    /// The nearest color along the line to black or white that reaches the
    /// required contrast against `backdrop`. Hue is kept as far as the ratio
    /// allows; a color that already passes is returned unchanged.
    pub fn ensure_contrast(self, backdrop: Self, hundredths: u32) -> Self {
        if self.meets(backdrop, hundredths) {
            return self;
        }
        let target = if backdrop.is_dark() {
            Self::WHITE
        } else {
            Self::BLACK
        };
        (1..=32)
            .map(|steps| self.toward(target, steps))
            .find(|candidate| candidate.meets(backdrop, hundredths))
            .unwrap_or(target)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_closed_grammar_and_rejects_everything_else() {
        assert_eq!(Color::parse("#2468ac"), Some(Color::rgb(0x24, 0x68, 0xac)));
        assert_eq!(Color::parse("#ABC"), Some(Color::rgb(0xaa, 0xbb, 0xcc)));
        assert_eq!(Color::parse("#abcd").unwrap().a, 0xdd);
        assert_eq!(Color::parse("#11223380").unwrap().a, 0x80);
        assert_eq!(
            Color::parse("rgb(36, 104, 172)"),
            Some(Color::rgb(36, 104, 172))
        );
        assert_eq!(
            Color::parse("rgb(36 104 172 / 50%)").unwrap(),
            Color {
                r: 36,
                g: 104,
                b: 172,
                a: 128
            }
        );
        assert_eq!(Color::parse("rgba(0,0,0,.2)").unwrap().a, 51);
        assert_eq!(
            Color::parse("hsl(0, 100%, 50%)"),
            Some(Color::rgb(255, 0, 0))
        );
        assert_eq!(
            Color::parse("hsl(120deg 100% 25%)"),
            Some(Color::rgb(0, 128, 0))
        );
        assert_eq!(Color::parse("transparent"), Some(Color::TRANSPARENT));
        assert_eq!(Color::parse("SteelBlue"), Some(Color::rgb(70, 130, 180)));
        assert!(NAMED.windows(2).all(|pair| pair[0].0 < pair[1].0));
        for bad in [
            "",
            "#",
            "#12",
            "#12345",
            "#gggggg",
            "reddish",
            "url(#a)",
            "rgb(1,2)",
            "rgb(inf,0,0)",
            "rgb(nan,0,0)",
            "var(--x)",
            "#fff;fill:red",
            "rgb(0,0,0);",
            "expression(1)",
        ] {
            assert_eq!(Color::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn contrast_matches_the_published_wcag_examples() {
        assert_eq!(Color::WHITE.contrast_hundredths(Color::BLACK), 2100);
        assert_eq!(Color::WHITE.contrast_hundredths(Color::WHITE), 100);
        // #767676 on white is the canonical lightest gray that passes 4.5:1.
        let gray = Color::parse("#767676").unwrap();
        assert!(gray.meets(Color::WHITE, 450));
        assert!(!Color::parse("#777777").unwrap().meets(Color::WHITE, 450));
        assert_eq!(gray.contrast_hundredths(Color::WHITE), 454);
    }

    #[test]
    fn ensuring_contrast_moves_only_as_far_as_required() {
        let pale = Color::parse("#9ecae1").unwrap();
        let fixed = pale.ensure_contrast(Color::WHITE, 300);
        assert!(fixed.meets(Color::WHITE, 300));
        assert!(!pale.meets(Color::WHITE, 300));
        // A passing color is untouched, and the previous step still failed.
        assert_eq!(fixed.ensure_contrast(Color::WHITE, 300), fixed);
        let steps = (1..=32)
            .find(|s| pale.toward(Color::BLACK, *s) == fixed)
            .unwrap();
        assert!(
            steps == 1
                || !pale
                    .toward(Color::BLACK, steps - 1)
                    .meets(Color::WHITE, 300)
        );
        // On a dark backdrop the same request lightens instead.
        let dim = Color::parse("#333333").unwrap();
        let lifted = dim.ensure_contrast(Color::parse("#161616").unwrap(), 450);
        assert!(lifted.r > dim.r);
    }

    #[test]
    fn flattening_alpha_yields_opaque_paint() {
        // Half alpha is 128 of 255, a little over half, so black wins the tie.
        let veil = Color::parse("rgba(0, 0, 0, 0.5)").unwrap();
        assert_eq!(veil.over(Color::WHITE), Color::rgb(127, 127, 127));
        assert_eq!(Color::TRANSPARENT.over(Color::WHITE), Color::WHITE);
        assert_eq!(Color::rgb(1, 2, 3).over(Color::WHITE), Color::rgb(1, 2, 3));
    }
}
