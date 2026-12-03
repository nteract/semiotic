//! Sparse first-write logging shared by the grace queue, its ID index and window totals.
//! The storage adapters supply keyed replacement and the collection of original values.

pub(super) trait Table<K, V> {
    fn replace_cell(&mut self, key: &K, value: Option<V>) -> Option<V>;
}

pub(super) trait Originals<K, V> {
    fn contains_cell(&self, key: &K) -> bool;
    fn save_cell(&mut self, key: &K, value: Option<V>);
}

pub(super) fn write<K, V: Clone>(
    live: &mut impl Table<K, V>,
    saved: &mut impl Originals<K, V>,
    key: &K,
    value: Option<V>,
) -> Option<V> {
    let previous = live.replace_cell(key, value);
    if !saved.contains_cell(key) {
        let original = match &previous {
            Some(value) => Some(value.clone()),
            None => None,
        };
        saved.save_cell(key, original);
    }
    previous
}

pub(super) trait Entries<K, V> {
    fn next_entry(&mut self) -> Option<(K, Option<V>)>;
}

pub(super) fn restore<K, V>(live: &mut impl Table<K, V>, mut entries: impl Entries<K, V>) {
    while let Some((key, previous)) = entries.next_entry() {
        live.replace_cell(&key, previous);
    }
}

pub(super) fn checkpoint<S: Copy>(live: &S) -> S {
    *live
}

pub(super) fn rewind<S>(live: &mut S, original: S) {
    *live = original;
}
