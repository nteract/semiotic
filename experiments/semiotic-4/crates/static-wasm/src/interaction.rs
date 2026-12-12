/// Stateless plot interaction queries share the bounded static input buffer.
#[no_mangle]
pub extern "C" fn static_interaction() -> u32 {
    super::run(|b| semiotic4_static::interaction::query_json(&b.input))
}

use semiotic4_static::interaction::{response, ContinuityIndex};

thread_local! {
    static INDEX: std::cell::RefCell<Option<ContinuityIndex>> = const { std::cell::RefCell::new(None) };
}

#[no_mangle]
pub extern "C" fn static_plan_filter() -> u32 {
    super::run(|b| {
        let (marks, pin): (Vec<Vec<u32>>, Vec<u32>) =
            serde_json::from_slice(&b.input).map_err(|_| "invalidMembership")?;
        response(&ContinuityIndex::filter(&marks, &pin)?)
    })
}

// Each independently loaded reader owns its own instance. Publish only after
// validation so a rejected rebuild cannot replace a working index.
#[no_mangle]
pub extern "C" fn static_index_members() -> u32 {
    super::run(|b| {
        let marks: Vec<Vec<u32>> =
            serde_json::from_slice(&b.input).map_err(|_| "invalidMembership")?;
        let next = ContinuityIndex::new(&marks)?;
        INDEX.with_borrow_mut(|slot| *slot = Some(next));
        Ok(b"true".to_vec())
    })
}

#[no_mangle]
pub extern "C" fn static_trace_members() -> u32 {
    super::run(|b| {
        let pinned: Vec<u32> = serde_json::from_slice(&b.input).map_err(|_| "invalidSelection")?;
        INDEX.with_borrow(|slot| {
            let index = slot.as_ref().ok_or("uninitializedContinuity")?;
            response(&index.trace(&pinned)?)
        })
    })
}
