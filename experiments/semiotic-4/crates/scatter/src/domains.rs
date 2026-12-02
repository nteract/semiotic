use crate::SemanticRow;
use std::cmp::Ordering;
use std::collections::BTreeMap;

/// Only normalized, finite coordinates of drawable pairs enter the index.
/// Normalization converts both signs of zero to positive zero.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Finite(f64);

impl Eq for Finite {}
impl Ord for Finite {
    fn cmp(&self, other: &Self) -> Ordering {
        self.0.total_cmp(&other.0)
    }
}
impl PartialOrd for Finite {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

#[derive(Debug, Default)]
struct Values(BTreeMap<Finite, usize>);

impl Values {
    fn insert(&mut self, value: f64) {
        *self.0.entry(Finite(value)).or_default() += 1;
    }

    fn remove(&mut self, value: f64) {
        let key = Finite(value);
        let count = self.0.get_mut(&key).expect("retained coordinate");
        *count -= 1;
        if *count == 0 {
            self.0.remove(&key);
        }
    }

    fn bounds(&self) -> Option<[f64; 2]> {
        let (&Finite(min), _) = self.0.first_key_value()?;
        let (&Finite(max), _) = self.0.last_key_value()?;
        Some([min, max])
    }
}

#[derive(Debug, Default)]
pub(crate) struct Domains {
    x: Values,
    y: Values,
    pub(crate) drawn: usize,
}

impl Domains {
    pub(crate) fn insert(&mut self, row: &SemanticRow) {
        if let (Some(x), Some(y)) = (row.x, row.y) {
            self.x.insert(x);
            self.y.insert(y);
            self.drawn += 1;
        }
    }

    pub(crate) fn remove(&mut self, row: &SemanticRow) {
        if let (Some(x), Some(y)) = (row.x, row.y) {
            self.x.remove(x);
            self.y.remove(y);
            self.drawn -= 1;
        }
    }

    pub(crate) fn bounds(&self) -> (Option<[f64; 2]>, Option<[f64; 2]>) {
        (self.x.bounds(), self.y.bounds())
    }
}
