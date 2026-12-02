//! One bounded count owner per WASM instance. All I/O uses Rust-owned buffers.
use semiotic4_static::{count::CountFeed, Error, MAX_INPUT_BYTES};
use std::cell::RefCell;

#[derive(Default)]
struct Host {
    feed: Option<CountFeed>,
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
        let result = operation(host);
        host.input.clear();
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
        let next = CountFeed::open(&host.input)?;
        let bytes = serde_json::to_vec(&next.snapshot()).expect("validated finite grid");
        host.feed = Some(next);
        Ok(bytes)
    })
}

#[no_mangle]
pub extern "C" fn feed_snapshot() -> u32 {
    reply(|host| {
        let feed = host.feed.as_ref().ok_or("uninitializedFeed")?;
        Ok(serde_json::to_vec(&feed.snapshot()).expect("validated finite grid"))
    })
}

#[no_mangle]
pub extern "C" fn feed_push() -> u32 {
    reply(|host| {
        let feed = host.feed.as_mut().ok_or("uninitializedFeed")?;
        let patch = feed.push(&host.input)?;
        Ok(serde_json::to_vec(&patch).expect("integer patch"))
    })
}

#[no_mangle]
pub extern "C" fn feed_output_ptr() -> *const u8 {
    HOST.with_borrow(|host| host.output.as_ptr())
}

#[no_mangle]
pub extern "C" fn feed_output_len() -> u32 {
    HOST.with_borrow(|host| host.output.len() as u32)
}
