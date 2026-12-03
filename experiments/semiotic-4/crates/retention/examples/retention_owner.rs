//! One bounded identity window per WASM instance. All mutations go through
//! the same retention crate used by scatter. The ABI exposes no raw pointers.
use semiotic_retention::{Command, Rejection, Retention};
use std::cell::RefCell;

thread_local! { static OWNER: RefCell<Option<Retention>> = const { RefCell::new(None) }; }
const LIMIT: u32 = 50_000;

#[no_mangle]
pub extern "C" fn retention_abi_version() -> u32 {
    1
}
#[no_mangle]
pub extern "C" fn retention_open(capacity: u32) -> u32 {
    OWNER.with_borrow_mut(|o| {
        if o.is_some() {
            return 6;
        }
        if capacity == 0 || capacity > LIMIT {
            return 1;
        }
        *o = Retention::new(capacity).ok();
        0
    })
}
#[no_mangle]
pub extern "C" fn retention_step(expected: u32, op: u32, value: u32) -> u32 {
    OWNER.with_borrow_mut(|o| {
        let Some(owner) = o else {
            return 6;
        };
        if expected != owner.revision() {
            return 2;
        }
        let command = match op {
            1 => Command::Append(value),
            2 => Command::Select(Some(value)),
            3 => Command::Select(None),
            4 if value <= LIMIT => Command::Resize(value),
            4 => return 1,
            _ => return 7,
        };
        match owner.step(expected, command) {
            Ok(_) => 0,
            Err(Rejection::InvalidCapacity) => 1,
            Err(Rejection::StaleRevision) => 2,
            Err(Rejection::DuplicateId) => 3,
            Err(Rejection::MissingId) => 4,
            Err(Rejection::RevisionOverflow) => 5,
        }
    })
}
#[no_mangle]
pub extern "C" fn retention_revision() -> u32 {
    OWNER.with_borrow(|o| o.as_ref().map_or(0, Retention::revision))
}
#[no_mangle]
pub extern "C" fn retention_capacity() -> u32 {
    OWNER.with_borrow(|o| o.as_ref().map_or(0, Retention::capacity))
}
#[no_mangle]
pub extern "C" fn retention_selected() -> f64 {
    OWNER.with_borrow(|o| {
        o.as_ref()
            .and_then(Retention::selected)
            .map_or(-1., f64::from)
    })
}
#[no_mangle]
pub extern "C" fn retention_length() -> u32 {
    OWNER.with_borrow(|o| o.as_ref().map_or(0, |r| r.ids().len() as u32))
}
#[no_mangle]
pub extern "C" fn retention_id(index: u32) -> f64 {
    OWNER.with_borrow(|o| {
        o.as_ref()
            .and_then(|r| r.ids().get(index as usize))
            .copied()
            .map_or(-1., f64::from)
    })
}
