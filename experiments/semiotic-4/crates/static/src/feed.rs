use crate::input::{parse, rows, trim, Request, Rows};
use crate::{render_request, Error, Mode, MAX_INPUT_BYTES};
use serde_json::value::RawValue;

/// A line or bar dataset kept in its native typed representation between pushes.
/// Both initial data and committed batches use the same geometry and serializer.
pub struct RowFeed(Request);

impl RowFeed {
    pub fn open(bytes: &[u8], mode: Mode) -> Result<(Self, Vec<u8>), Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        let request = parse(bytes)?;
        let output = render_request(&request, mode)?;
        Ok((Self(request), output))
    }

    pub fn push(&mut self, bytes: &[u8], mode: Mode) -> Result<Vec<u8>, Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        let batch: &RawValue = serde_json::from_slice(bytes).map_err(|_| "invalidInput")?;
        let capacity = self.0.capacity;
        let (removed, survivors) = match &mut self.0.rows {
            Rows::Line(old) => {
                let (removed, kept) = append(old, rows(batch)?, capacity)?;
                (Rows::Line(removed), kept)
            }
            Rows::Bar(old) => {
                let (removed, kept) = append(old, rows(batch)?, capacity)?;
                (Rows::Bar(removed), kept)
            }
        };
        let result = render_request(&self.0, mode);
        if result.is_err() {
            match (&mut self.0.rows, removed) {
                (Rows::Line(old), Rows::Line(prefix)) => restore(old, prefix, survivors),
                (Rows::Bar(old), Rows::Bar(prefix)) => restore(old, prefix, survivors),
                _ => unreachable!("removed prefix has the chart's row type"),
            }
        }
        result
    }
}

fn append<T>(
    old: &mut Vec<T>,
    mut new: Vec<T>,
    capacity: Option<usize>,
) -> Result<(Vec<T>, usize), Error> {
    let drop = match capacity {
        Some(cap) => {
            trim(&mut new, cap);
            (old.len() + new.len()).saturating_sub(cap)
        }
        None if old.len() + new.len() > 50_000 => return Err("tooManyRows"),
        None => 0,
    };
    let prefix = old.drain(..drop).collect();
    let survivors = old.len();
    old.extend(new);
    Ok((prefix, survivors))
}

fn restore<T>(old: &mut Vec<T>, prefix: Vec<T>, survivors: usize) {
    old.truncate(survivors);
    old.splice(..0, prefix);
}
