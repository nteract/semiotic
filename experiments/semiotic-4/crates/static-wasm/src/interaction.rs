/// Stateless plot interaction queries share the bounded static input buffer.
#[no_mangle]
pub extern "C" fn static_interaction() -> u32 {
    super::run(|b| semiotic4_static::interaction::query_json(&b.input))
}

use semiotic4_static::interaction::{response, ContinuityIndex};
use semiotic4_static::{seat, vacate};

// One index for each reader, at the handle the reader passes.
thread_local! {
    static INDEXES: std::cell::RefCell<Vec<Option<ContinuityIndex>>> = const { std::cell::RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn static_plan_filter() -> u32 {
    super::run(|b| {
        let (marks, pin): (Vec<Vec<u32>>, Vec<u32>) =
            serde_json::from_slice(&b.input).map_err(|_| "invalidMembership")?;
        response(&ContinuityIndex::filter(&marks, &pin)?)
    })
}

// Each independently loaded reader keeps its own index. Publish only after
// validation so a rejected rebuild cannot replace a working index.
#[no_mangle]
pub extern "C" fn static_index_members(handle: u32) -> u32 {
    super::run(|b| {
        let marks: Vec<Vec<u32>> =
            serde_json::from_slice(&b.input).map_err(|_| "invalidMembership")?;
        let next = ContinuityIndex::new(&marks)?;
        INDEXES.with_borrow_mut(|slots| seat(slots, handle).map(|slot| *slot = Some(next)))?;
        Ok(b"true".to_vec())
    })
}

#[no_mangle]
pub extern "C" fn static_trace_members(handle: u32) -> u32 {
    super::run(|b| {
        let pinned: Vec<u32> = serde_json::from_slice(&b.input).map_err(|_| "invalidSelection")?;
        INDEXES.with_borrow(|slots| {
            let index = slots.get(handle as usize).and_then(Option::as_ref);
            response(&index.ok_or("uninitializedContinuity")?.trace(&pinned)?)
        })
    })
}

/// Let go of the index the reader at `handle` holds.
#[no_mangle]
pub extern "C" fn static_index_close(handle: u32) {
    INDEXES.with_borrow_mut(|slots| vacate(slots, handle))
}
