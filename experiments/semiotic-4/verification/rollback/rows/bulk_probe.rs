// Exercise the four concrete Vec primitives that satisfy the sequence contracts
// in RowWindowSpec. Each case uses distinguishable, owned, non-Copy rows.
#[path = "../../../crates/static/src/row_window.rs"]
mod row_window;
use row_window::{Bulk, RowEdits};

#[no_mangle]
pub extern "C" fn check_row_edits() -> usize {
    let mut count = 0;
    for old_len in 0..8 {
        let old: Vec<_> = (0..old_len).map(Box::new).collect();
        for evict in 0..=old_len {
            for batch_len in 0..8 {
                let incoming: Vec<_> = (10..10 + batch_len).map(Box::new).collect();
                for skip in 0..=batch_len {
                    let mut candidate = old.clone();
                    let front = Bulk::remove_prefix(&mut candidate, evict);
                    let (removed, kept) = old.split_at(evict);
                    assert_eq!(front, removed);
                    assert_eq!(candidate, kept);

                    Bulk::extend_tail(&mut candidate, incoming.clone(), skip);
                    assert_eq!(candidate, [kept, &incoming[skip..]].concat());
                    Bulk::truncate(&mut candidate, usize::MAX);
                    assert_eq!(candidate, [kept, &incoming[skip..]].concat());
                    Bulk::truncate(&mut candidate, kept.len());
                    assert_eq!(candidate, kept);
                    Bulk::prepend(&mut candidate, front);
                    assert_eq!(candidate, old);
                    count += 1;
                }
            }
        }
    }
    count
}

#[cfg(not(target_arch = "wasm32"))]
fn main() {
    assert_eq!(check_row_edits(), 1296);
}
