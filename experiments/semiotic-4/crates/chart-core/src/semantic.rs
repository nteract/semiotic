//! Host-independent observations of the rows and geometry actually prepared for paint.
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;

pub const DEFAULT_PAGE: usize = 100;
pub const MAX_PAGE: usize = 512;

#[derive(Clone, Copy, Serialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Copy, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Shape {
    Point {
        x: f64,
        y: f64,
        radius: f64,
    },
    Rect {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
    },
}
impl Shape {
    fn center(self) -> [f64; 2] {
        match self {
            Self::Point { x, y, .. } => [x, y],
            Self::Rect {
                x,
                y,
                width,
                height,
            } => [x + width / 2., y + height / 2.],
        }
    }
}

/// The adapter visits the retained table in source order. Geometry comes from
/// the mark stream. Missing fields come from the renderer’s omission stream.
pub struct Observation<I> {
    pub id: I,
    pub cells: [Value; 2],
    pub shape: Option<Shape>,
    pub missing: Vec<&'static str>,
}
pub struct Descriptor<'a> {
    pub component: &'static str,
    pub frame_type: &'static str,
    pub title: &'a str,
    pub labels: [&'a str; 2],
    pub dimensions: [f64; 2],
    pub plot: Rect,
    pub revision: Option<u32>,
    pub line_paths: usize,
    pub domains: [Option<[f64; 2]>; 2],
}

#[derive(Default, Clone, Copy, Serialize)]
pub struct Neighbors {
    pub previous: Option<usize>,
    pub next: Option<usize>,
    pub left: Option<usize>,
    pub right: Option<usize>,
    pub up: Option<usize>,
    pub down: Option<usize>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneRow<I> {
    /// Source-specific context for the retained observation, such as an aggregate window.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Value>,
    pub row_index: usize,
    pub id: I,
    pub cells: [Value; 2],
    pub shape: Option<Shape>,
    pub missing: Vec<&'static str>,
    pub navigation: Option<Neighbors>,
}
#[derive(Default, Serialize)]
pub struct Statistics {
    pub count: usize,
    pub min: Option<f64>,
    pub max: Option<f64>,
}
impl Statistics {
    fn add(&mut self, value: &Value) {
        if let Some(v) = value.as_f64() {
            self.min = Some(self.min.map_or(v, |old| old.min(v)));
            self.max = Some(self.max.map_or(v, |old| old.max(v)));
            self.count += 1;
        }
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TablePage<I> {
    pub columns: [String; 2],
    pub offset: usize,
    pub next_offset: Option<usize>,
    pub total_rows: usize,
    pub rows: Vec<SceneRow<I>>,
    pub statistics: [Statistics; 2],
}
/// Decision for an explicitly requested direction cue in a still image.
/// Coordinates are plot-relative. A suppressed cue never counts as ink.
#[derive(Clone, Serialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub enum DirectionEvidence {
    NoStep,
    Withheld {
        from: String,
        to: String,
        reason: &'static str,
    },
    Shown {
        from: String,
        to: String,
        x: f64,
        y: f64,
    },
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Evidence {
    pub component: &'static str,
    pub frame_type: &'static str,
    pub status: &'static str,
    pub empty: bool,
    pub mark_count: usize,
    pub mark_count_by_type: BTreeMap<&'static str, usize>,
    pub source_row_count: usize,
    pub drawn_row_count: usize,
    pub omitted_row_count: usize,
    pub width: f64,
    pub height: f64,
    pub annotation_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub direction: Option<DirectionEvidence>,
    pub aria_label: String,
    pub warnings: Vec<&'static str>,
    pub plot: Rect,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x_domain: Option<[f64; 2]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y_domain: Option<[f64; 2]>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SemanticScene<I> {
    pub version: u32,
    pub source_revision: Option<u32>,
    pub first_mark_row: Option<usize>,
    pub last_mark_row: Option<usize>,
    pub table: TablePage<I>,
    pub evidence: Evidence,
}

pub fn validate_page(limit: usize) -> Result<(), &'static str> {
    if limit == 0 || limit > MAX_PAGE {
        return Err("invalidPageSize");
    }
    Ok(())
}

/// Sort a mark permutation along a plot axis. Ties follow source order.
pub fn axis_order<K: Ord>(marks: &mut [(K, [f64; 2])], axis: usize) {
    marks.sort_unstable_by(|(i, p), (j, q)| {
        p[axis]
            .partial_cmp(&q[axis])
            .unwrap_or_else(|| p[axis].total_cmp(&q[axis]))
            .then_with(|| i.cmp(j))
    });
}

/// Row indices are absolute within this revision. Only the requested rows
/// and their outgoing edges cross the wire. Equal coordinates retain source
/// order. Sorting by each axis avoids an all-pairs spatial search.
pub fn inspect<I>(
    desc: Descriptor<'_>,
    observations: impl IntoIterator<Item = Observation<I>>,
    offset: usize,
    limit: usize,
) -> Result<SemanticScene<I>, &'static str> {
    validate_page(limit)?;
    Ok(inspect_range(
        desc,
        observations,
        offset..offset.saturating_add(limit),
    ))
}

/// Prepare the specified rows and their absolute navigation links. A mounted
/// reader can retain the complete range and slice later pages from it.
pub fn inspect_range<I>(
    desc: Descriptor<'_>,
    observations: impl IntoIterator<Item = Observation<I>>,
    range: std::ops::Range<usize>,
) -> SemanticScene<I> {
    let offset = range.start;
    let mut rows = Vec::new();
    let mut centers = Vec::new();
    let mut total_rows = 0;
    let mut stats = [Statistics::default(), Statistics::default()];
    let mut types = BTreeMap::new();
    for (index, row) in observations.into_iter().enumerate() {
        total_rows += 1;
        if let Some(mark) = row.shape {
            centers.push((index, mark.center()));
            let kind = match mark {
                Shape::Point { .. } => "point",
                Shape::Rect { .. } => "rect",
            };
            *types.entry(kind).or_default() += 1;
        }
        if range.contains(&index) {
            for (s, cell) in stats.iter_mut().zip(&row.cells) {
                s.add(cell);
            }
            rows.push(SceneRow {
                id: row.id,
                row_index: index,
                details: None,
                cells: row.cells,
                missing: row.missing,
                shape: row.shape,
                navigation: row.shape.map(|_| Neighbors::default()),
            });
        }
    }
    let first = centers.first().map(|c| c.0);
    let last = centers.last().map(|c| c.0);
    for axis in [None, Some(0), Some(1)] {
        if let Some(a) = axis {
            axis_order(&mut centers, a);
        }
        for (k, &(i, _)) in centers.iter().enumerate() {
            if let Some(link) = i
                .checked_sub(offset)
                .and_then(|p| rows.get_mut(p))
                .and_then(|r| r.navigation.as_mut())
            {
                let previous = k.checked_sub(1).map(|p| centers[p].0);
                let next = centers.get(k + 1).map(|p| p.0);
                match axis {
                    None => (link.previous, link.next) = (previous, next),
                    Some(0) => (link.left, link.right) = (previous, next),
                    _ => (link.up, link.down) = (previous, next),
                }
            }
        }
    }
    if desc.line_paths > 0 {
        types.insert("line", desc.line_paths);
    }
    let count = types.values().sum();
    let evidence = Evidence {
        component: desc.component,
        frame_type: desc.frame_type,
        status: if count == 0 { "empty" } else { "ok" },
        empty: count == 0,
        mark_count: count,
        mark_count_by_type: types,
        source_row_count: total_rows,
        drawn_row_count: centers.len(),
        omitted_row_count: total_rows - centers.len(),
        width: desc.dimensions[0],
        height: desc.dimensions[1],
        plot: desc.plot,
        aria_label: desc.title.into(),
        annotation_count: 0,
        direction: None,
        x_domain: desc.domains[0],
        y_domain: desc.domains[1],
        warnings: if count == 0 {
            vec!["EMPTY_SCENE"]
        } else {
            vec![]
        },
    };
    let end = offset.saturating_add(rows.len());
    SemanticScene {
        version: 1,
        source_revision: desc.revision,
        first_mark_row: first,
        last_mark_row: last,
        table: TablePage {
            columns: desc.labels.map(String::from),
            offset: offset.min(total_rows),
            next_offset: (end < total_rows).then_some(end),
            total_rows,
            rows,
            statistics: stats,
        },
        evidence,
    }
}

pub struct ReadingIndex<I>(SemanticScene<I>);

impl<I: Clone> ReadingIndex<I> {
    pub fn from_complete(scene: SemanticScene<I>) -> Result<Self, &'static str> {
        if scene.table.offset != 0
            || scene.table.next_offset.is_some()
            || scene.table.rows.len() != scene.table.total_rows
        {
            return Err("incompleteIndex");
        }
        Ok(Self(scene))
    }

    /// A complete index stores rows in source order with absolute links.
    /// Slice before visiting any rows so a warm page pays only for its output.
    pub fn page(&self, offset: usize, limit: usize) -> Result<SemanticScene<I>, &'static str> {
        validate_page(limit)?;
        let scene = &self.0;
        let total = scene.table.total_rows;
        let start = offset.min(total);
        let end = start.saturating_add(limit).min(total);
        let rows = scene.table.rows[start..end].to_vec();
        let mut statistics = [Statistics::default(), Statistics::default()];
        for row in &rows {
            for (stat, cell) in statistics.iter_mut().zip(&row.cells) {
                stat.add(cell);
            }
        }
        Ok(SemanticScene {
            version: scene.version,
            source_revision: scene.source_revision,
            first_mark_row: scene.first_mark_row,
            last_mark_row: scene.last_mark_row,
            table: TablePage {
                columns: scene.table.columns.clone(),
                offset: start,
                next_offset: (end < total).then_some(end),
                total_rows: total,
                rows,
                statistics,
            },
            evidence: scene.evidence.clone(),
        })
    }
}

/// The significant digits of a positive finite double and the power of ten
/// its first digit sits below: `0.d1d2… × 10^n`.
///
/// The digits are the ones JSON output writes: the fewest that read back as
/// the same double, the closest of those, and of two equally close the even
/// one. ECMAScript makes the same choice; `{:e}` rounds such a tie up.
#[inline]
fn shortest(magnitude: f64) -> (String, i32) {
    let text = serde_json::to_string(&magnitude).expect("a finite double is JSON");
    let (mantissa, exponent) = text.split_once('e').unwrap_or((&text, "0"));
    let exponent: i32 = exponent.parse().expect("decimal exponent");
    let (whole, fraction) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let written = format!("{whole}{fraction}");
    let digits = written.trim_start_matches('0');
    let leading = (written.len() - digits.len()) as i32;
    (
        digits.trim_end_matches('0').to_owned(),
        exponent + whole.len() as i32 - leading,
    )
}

/// The text ECMAScript gives a number: the shortest digits that read back as
/// the same double, in plain notation from 1e-6 up to 1e21. A table cell, an
/// accessible name and a tooltip show a retained value in this form.
#[inline]
pub fn js_number(value: f64) -> String {
    if value.is_nan() {
        return "NaN".into();
    }
    if value == 0.0 {
        return "0".into();
    }
    let mut out = String::new();
    if value < 0.0 {
        out.push('-');
    }
    if value.is_infinite() {
        out.push_str("Infinity");
        return out;
    }
    let (digits, n) = shortest(value.abs());
    let k = digits.len() as i32;
    let zeros = |count: i32| "0".repeat(count as usize);
    if k <= n && n <= 21 {
        out.push_str(&digits);
        out.push_str(&zeros(n - k));
    } else if 0 < n && n <= 21 {
        out.push_str(&digits[..n as usize]);
        out.push('.');
        out.push_str(&digits[n as usize..]);
    } else if -6 < n && n <= 0 {
        out.push_str("0.");
        out.push_str(&zeros(-n));
        out.push_str(&digits);
    } else {
        out.push_str(&digits[..1]);
        if k > 1 {
            out.push('.');
            out.push_str(&digits[1..]);
        }
        out.push('e');
        out.push(if n < 1 { '-' } else { '+' });
        out.push_str(&(n - 1).abs().to_string());
    }
    out
}

/// Round a positive finite double to `digits` significant decimal digits. An
/// exact tie rounds away from zero, as a reader rounding the printed decimal
/// would; every other value rounds to its nearest neighbor.
#[inline]
fn round_significant(magnitude: f64, digits: usize) -> f64 {
    let nearest = format!("{magnitude:.*e}", digits - 1);
    // One more digit shows whether the discarded part can be exactly one half.
    let wider = format!("{magnitude:.*e}", digits);
    let tie = wider
        .split_once('e')
        .is_some_and(|(mantissa, _)| mantissa.ends_with('5'));
    if tie {
        // A double has at most 767 significant decimal digits.
        let exact = format!("{magnitude:.800e}");
        let (mantissa, exponent) = exact.split_once('e').expect("exponent form");
        let all: Vec<u8> = mantissa.bytes().filter(u8::is_ascii_digit).collect();
        if all[digits] == b'5' && all[digits + 1..].iter().all(|digit| *digit == b'0') {
            let mut kept = all[..digits].to_vec();
            let mut exponent: i32 = exponent.parse().expect("decimal exponent");
            let mut at = digits;
            loop {
                if at == 0 {
                    kept.insert(0, b'1');
                    kept.pop();
                    exponent += 1;
                    break;
                }
                at -= 1;
                if kept[at] == b'9' {
                    kept[at] = b'0';
                } else {
                    kept[at] += 1;
                    break;
                }
            }
            let kept = String::from_utf8(kept).expect("decimal digits");
            return format!("{}.{}e{exponent}", &kept[..1], &kept[1..])
                .parse()
                .expect("decimal text");
        }
    }
    nearest.parse().expect("decimal text")
}

/// A tick label: the value at twelve significant digits, so the rounding
/// noise of a computed bin edge (`0.30000000000000004`) reads as `0.3`.
/// Digits left of the decimal point are never rounded away while the number
/// is written out in full, so a thirteen digit timestamp in milliseconds
/// keeps every digit. From 1e21 the label is in exponent form again.
#[inline]
pub fn decimal_label(value: f64) -> String {
    if !value.is_finite() || value == 0.0 {
        return js_number(value);
    }
    let (_, integer_digits) = shortest(value.abs());
    if (13..=21).contains(&integer_digits) {
        // Only a fraction is left to round, and `round` is exact.
        return js_number(value.round());
    }
    let rounded = round_significant(value.abs(), 12);
    js_number(if value < 0.0 { -rounded } else { rounded })
}

#[cfg(test)]
mod number_tests {
    use super::{decimal_label, js_number};

    #[test]
    fn numbers_read_as_ecmascript_prints_them() {
        for (value, text) in [
            (0.0, "0"),
            (-0.0, "0"),
            (1.0, "1"),
            (-2.5, "-2.5"),
            (0.1 + 0.2, "0.30000000000000004"),
            (100.0, "100"),
            (1e21, "1e+21"),
            (1.5e21, "1.5e+21"),
            (123456789012345680000.0, "123456789012345680000"),
            (0.000001, "0.000001"),
            (0.0000001, "1e-7"),
            (1.25e-7, "1.25e-7"),
            (5e-324, "5e-324"),
            (f64::MAX, "1.7976931348623157e+308"),
            (9007199254740992.0, "9007199254740992"),
            (-1700000000123.0, "-1700000000123"),
            (0.5, "0.5"),
            (1234.5678, "1234.5678"),
            // This double is exactly …147.25. Two seventeen-digit readings are
            // equally close to it, and the even one is written.
            (-1501199875790147.2, "-1501199875790147.2"),
            (123.0, "123"),
            (0.001, "0.001"),
        ] {
            assert_eq!(js_number(value), text);
        }
        assert_eq!(js_number(f64::NAN), "NaN");
        assert_eq!(js_number(f64::NEG_INFINITY), "-Infinity");
    }

    #[test]
    fn tick_labels_drop_rounding_noise_and_keep_integer_digits() {
        for (value, text) in [
            (0.0, "0"),
            (-0.0, "0"),
            (0.1 + 0.2, "0.3"),
            (3.0 * 0.1, "0.3"),
            (0.1 * 7.0, "0.7"),
            (-0.30000000000000004, "-0.3"),
            (1e-7, "1e-7"),
            (123456.7890123456, "123456.789012"),
            (999999999999.9999, "1000000000000"),
            // An exact half at the thirteenth digit rounds away from zero.
            (123456789012.5, "123456789013"),
            (1234567890.125, "1234567890.13"),
            (-1234567890.125, "-1234567890.13"),
            (0.5, "0.5"),
            (1e21, "1e+21"),
            (4096.0, "4096"),
            // Milliseconds since 1970 have thirteen digits today.
            (1700000000123.0, "1700000000123"),
            (1700000000123.75, "1700000000124"),
            (-1700000000123.0, "-1700000000123"),
            (1764806400000.0, "1764806400000"),
            (9007199254740992.0, "9007199254740992"),
            (12345678901234567000.0, "12345678901234567000"),
            (1.2345678901234567e30, "1.23456789012e+30"),
            (f64::MAX, "1.79769313486e+308"),
        ] {
            assert_eq!(decimal_label(value), text, "{value}");
        }
    }
}
