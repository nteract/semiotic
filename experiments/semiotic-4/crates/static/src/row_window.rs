//! Row transaction shared by retained line and bar charts. These four bulk edits
//! move owned elements so cost on a push without evictions follows the batch.
pub(crate) trait RowEdits<T> {
    fn remove_prefix(rows: &mut Vec<T>, count: usize) -> Vec<T>;
    fn extend_tail(rows: &mut Vec<T>, incoming: Vec<T>, skip: usize);
    fn truncate(rows: &mut Vec<T>, keep: usize);
    fn prepend(rows: &mut Vec<T>, prefix: Vec<T>);
}

pub(crate) struct Bulk;

impl<T> RowEdits<T> for Bulk {
    fn remove_prefix(rows: &mut Vec<T>, count: usize) -> Vec<T> {
        rows.drain(..count).collect()
    }
    fn extend_tail(rows: &mut Vec<T>, mut incoming: Vec<T>, skip: usize) {
        incoming.drain(..skip);
        rows.extend(incoming);
    }
    fn truncate(rows: &mut Vec<T>, keep: usize) {
        rows.truncate(keep);
    }
    fn prepend(rows: &mut Vec<T>, prefix: Vec<T>) {
        rows.splice(..0, prefix);
    }
}

pub(crate) fn append<T, E: RowEdits<T>>(
    rows: &mut Vec<T>,
    incoming: Vec<T>,
    capacity: Option<usize>,
) -> Option<(Vec<T>, usize)> {
    let (evict, skip) = match capacity {
        Some(cap) => {
            // Incoming rows have priority. Any space that they leave can be
            // used by existing rows, with the newest rows surviving first.
            let room = cap.saturating_sub(incoming.len());
            (
                rows.len().saturating_sub(room),
                incoming.len().saturating_sub(cap),
            )
        }
        None => {
            let limit = 50_000usize;
            if rows.len() > limit || incoming.len() > limit.saturating_sub(rows.len()) {
                return None;
            }
            (0, 0)
        }
    };
    let prefix = E::remove_prefix(rows, evict);
    let survivors = rows.len();
    E::extend_tail(rows, incoming, skip);
    Some((prefix, survivors))
}

pub(crate) fn restore<T, E: RowEdits<T>>(rows: &mut Vec<T>, prefix: Vec<T>, survivors: usize) {
    E::truncate(rows, survivors);
    E::prepend(rows, prefix);
}
