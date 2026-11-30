use std::fmt::{self, Write as _};
use std::io;

// Normalize the JSON serializer's shortest round-trip digits into a compact
// tick label. Fixed exponent cutoffs keep both hosts' text and spacing identical.
pub fn tick_label(n: f64) -> String {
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

// Escaping whitespace as a character reference also preserves exact source IDs
// through XML attribute-value normalization.
pub fn xml(s: &str) -> String {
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

pub fn num(n: f64) -> String {
    serde_json::to_string(&n).expect("finite chart geometry")
}

// The complete frame and trace have a byte budget even when XML or JSON escaping
// expands an authored string. Refuse a write before growing its output buffer.
pub struct BoundedOutput<'a>(pub &'a mut Vec<u8>);

impl io::Write for BoundedOutput<'_> {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if bytes.len() > MAX_OUTPUT_BYTES.saturating_sub(self.0.len()) {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        self.0.extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl fmt::Write for BoundedOutput<'_> {
    fn write_str(&mut self, text: &str) -> fmt::Result {
        io::Write::write_all(self, text.as_bytes()).map_err(|_| fmt::Error)
    }
}

pub const MAX_OUTPUT_BYTES: usize = 16 * 1024 * 1024;
