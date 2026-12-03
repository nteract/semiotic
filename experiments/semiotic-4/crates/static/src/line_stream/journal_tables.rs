//! Concrete storage operations used by the extracted sparse journal.
//! Ingestion has shared access to each table and writes only through `write`.

use super::journal_core::{self, Entries, Originals, Table};
use super::stream_state::Journaled;
use std::collections::{btree_map, BTreeMap, HashSet};

pub(super) type Saved<K, V> = BTreeMap<K, Option<V>>;

#[derive(Default)]
pub(super) struct Tracked<T>(T);

impl<T> Tracked<T> {
    pub(super) fn read(&self) -> &T {
        &self.0
    }

    pub(super) fn write<K: Ord + Clone, V: Clone>(
        &mut self,
        saved: &mut Saved<K, V>,
        key: &K,
        value: Option<V>,
    ) -> Option<V>
    where
        T: Table<K, V>,
    {
        journal_core::write(&mut self.0, saved, key, value)
    }

    pub(super) fn rollback<K, V>(&mut self, saved: Saved<K, V>)
    where
        T: Table<K, V>,
    {
        journal_core::restore(&mut self.0, saved.into_iter());
    }
}

impl<K: Ord + Clone, V> Table<K, V> for BTreeMap<K, V> {
    fn replace_cell(&mut self, key: &K, value: Option<V>) -> Option<V> {
        match value {
            Some(v) => self.insert(key.clone(), v),
            None => self.remove(key),
        }
    }
}

impl Table<String, ()> for HashSet<String> {
    fn replace_cell(&mut self, key: &String, value: Option<()>) -> Option<()> {
        let was_present = match value {
            Some(()) => !self.insert(key.clone()),
            None => self.remove(key),
        };
        was_present.then_some(())
    }
}

impl<K: Ord + Clone, V> Originals<K, V> for Saved<K, V> {
    fn contains_cell(&self, key: &K) -> bool {
        self.contains_key(key)
    }
    fn save_cell(&mut self, key: &K, value: Option<V>) {
        self.insert(key.clone(), value);
    }
}

impl<K, V> Entries<K, V> for btree_map::IntoIter<K, Option<V>> {
    fn next_entry(&mut self) -> Option<(K, Option<V>)> {
        self.next()
    }
}

impl<K: Ord + Clone, V> Journaled for Tracked<BTreeMap<K, V>> {
    type Changes = Saved<K, V>;
    fn begin(&self) -> Self::Changes {
        Saved::new()
    }
    fn rewind(&mut self, changes: Self::Changes) {
        self.rollback(changes)
    }
}

impl Journaled for Tracked<HashSet<String>> {
    type Changes = Saved<String, ()>;
    fn begin(&self) -> Self::Changes {
        Saved::new()
    }
    fn rewind(&mut self, changes: Self::Changes) {
        self.rollback(changes)
    }
}
