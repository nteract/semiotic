//! Shared ABI for bounded charts. Each module supplies its concrete owner.
//! The charts on a page share one instance, and every operation names the
//! chart it is for by its handle. A host that keeps one chart leaves it zero.
use super::{open, push, snapshot, Owner};
use semiotic4_static::{Error, MAX_INPUT_BYTES};
use semiotic_chart_core::{seat, vacate};
use std::cell::RefCell;

#[derive(Default)]
struct Host {
    feeds: Vec<Option<Owner>>,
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

fn opened(feeds: &mut [Option<Owner>], handle: u32) -> Result<&mut Owner, Error> {
    let feed = feeds.get_mut(handle as usize).and_then(Option::as_mut);
    feed.ok_or("uninitializedFeed")
}

#[no_mangle]
pub extern "C" fn feed_open(handle: u32) -> u32 {
    reply(|host| {
        let Host { feeds, input, .. } = host;
        semiotic4_static::publish(seat(feeds, handle)?, |_| {
            let next = open(input)?;
            let bytes = snapshot(&next)?;
            Ok((next, bytes))
        })
    })
}
#[no_mangle]
pub extern "C" fn feed_snapshot(handle: u32) -> u32 {
    inspect(handle, snapshot)
}
pub(super) fn inspect(handle: u32, operation: fn(&Owner) -> Result<Vec<u8>, Error>) -> u32 {
    reply(|host| operation(opened(&mut host.feeds, handle)?))
}
#[no_mangle]
pub extern "C" fn feed_push(handle: u32) -> u32 {
    reply(|host| {
        let Host { feeds, input, .. } = host;
        push(opened(feeds, handle)?, input)
    })
}
/// Let go of what chart `handle` kept. The handle can be opened again.
#[no_mangle]
pub extern "C" fn feed_close(handle: u32) {
    HOST.with_borrow_mut(|host| vacate(&mut host.feeds, handle))
}
#[no_mangle]
pub extern "C" fn feed_output_ptr() -> *const u8 {
    HOST.with_borrow(|host| host.output.as_ptr())
}

#[no_mangle]
pub extern "C" fn feed_output_len() -> u32 {
    HOST.with_borrow(|host| host.output.len() as u32)
}
