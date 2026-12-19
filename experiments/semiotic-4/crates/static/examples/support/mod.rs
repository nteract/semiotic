//! Shared ABI for an isolated bounded chart. Each module supplies its concrete owner.
use super::{open, push, snapshot, Owner};
use semiotic4_static::{Error, MAX_INPUT_BYTES};
use std::cell::RefCell;

#[derive(Default)]
struct Host {
    feed: Option<Owner>,
    input: Vec<u8>,
    output: Vec<u8>,
}

thread_local! { static HOST: RefCell<Host> = RefCell::default(); }

#[no_mangle]
pub extern "C" fn feed_input(len: u32) -> *mut u8 {
    HOST.with_borrow_mut(|host| {
        if len == 0 || len as usize > MAX_INPUT_BYTES {
            host.input.clear();
            return std::ptr::null_mut();
        }
        host.input.resize(len as usize, 0);
        host.input.as_mut_ptr()
    })
}

fn reply(operation: impl FnOnce(&mut Host) -> Result<Vec<u8>, Error>) -> u32 {
    HOST.with_borrow_mut(|host| {
        // The host has read the last reply. Free it before the next is built.
        host.output = Vec::new();
        let result = operation(host);
        semiotic4_static::release_input(&mut host.input);
        match result {
            Ok(bytes) => {
                host.output = bytes;
                0
            }
            Err(error) => {
                host.output = serde_json::json!({"error":error}).to_string().into_bytes();
                1
            }
        }
    })
}

#[no_mangle]
pub extern "C" fn feed_open() -> u32 {
    reply(|host| {
        semiotic4_static::publish(&mut host.feed, |_| {
            let next = open(&host.input)?;
            let bytes = snapshot(&next)?;
            Ok((next, bytes))
        })
    })
}
#[no_mangle]
pub extern "C" fn feed_snapshot() -> u32 {
    inspect(snapshot)
}
pub(super) fn inspect(operation: fn(&Owner) -> Result<Vec<u8>, Error>) -> u32 {
    reply(|host| operation(host.feed.as_ref().ok_or("uninitializedFeed")?))
}
#[no_mangle]
pub extern "C" fn feed_push() -> u32 {
    reply(|host| push(host.feed.as_mut().ok_or("uninitializedFeed")?, &host.input))
}
#[no_mangle]
pub extern "C" fn feed_output_ptr() -> *const u8 {
    HOST.with_borrow(|host| host.output.as_ptr())
}

#[no_mangle]
pub extern "C" fn feed_output_len() -> u32 {
    HOST.with_borrow(|host| host.output.len() as u32)
}
