//! Host calls render synchronously after writing bytes to this instance's input.
//! No exported operation accepts a caller-supplied address.
use semiotic4_network::{
    author::{author_json, try_author_json},
    Refusal, MAX_INPUT_BYTES,
};
use std::cell::RefCell;

#[derive(Default)]
struct Buffers {
    input: Vec<u8>,
    output: Vec<u8>,
}

thread_local! { static BUFFERS: RefCell<Buffers> = RefCell::default(); }

#[no_mangle]
pub extern "C" fn network_abi_version() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn network_input(len: u32) -> *mut u8 {
    BUFFERS.with_borrow_mut(|b| {
        if len == 0 || len as usize > MAX_INPUT_BYTES {
            b.input.clear();
            return std::ptr::null_mut();
        }
        b.input.resize(len as usize, 0);
        b.input.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn network_render() -> u32 {
    BUFFERS.with_borrow_mut(|b| {
        // The host has read the last reply. Free it before the next is built.
        b.output = Vec::new();
        let result = author_json(&b.input);
        semiotic_chart_core::release_input(&mut b.input);
        match result {
            Ok(report) => {
                b.output = report.to_string().into_bytes();
                0
            }
            Err(error) => {
                b.output = serde_json::json!({"error":error}).to_string().into_bytes();
                1
            }
        }
    })
}

#[no_mangle]
pub extern "C" fn network_output_ptr() -> *const u8 {
    BUFFERS.with_borrow(|b| b.output.as_ptr())
}

#[no_mangle]
pub extern "C" fn network_output_len() -> u32 {
    BUFFERS.with_borrow(|b| b.output.len() as u32)
}

fn open_feed(bytes: &[u8]) -> Result<semiotic_chart_core::collection_feed::SourceFeed, String> {
    let request: serde_json::Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    let primary = if request.get("candidates").is_some() {
        "candidates"
    } else {
        "nodes"
    };
    semiotic_chart_core::collection_feed::SourceFeed::new(
        bytes,
        &[],
        &["nodes", "edges", "candidates"],
        primary,
    )
}

fn pending(bytes: &[u8]) -> Result<(), String> {
    match try_author_json(bytes) {
        Err(Refusal::Empty(_)) => Ok(()),
        Err(refusal) => Err(refusal.into()),
        Ok(_) => Err("expected a network without primary rows".into()),
    }
}

thread_local! { static MOTION_ROUTES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }

/// The charts on a page share this instance, and only some read motion
/// routes. A host says which kind the next operation is for.
#[no_mangle]
pub extern "C" fn feed_motion_routes(on: u32) {
    MOTION_ROUTES.set(on != 0);
}

fn present(bytes: &[u8]) -> Result<serde_json::Value, String> {
    if MOTION_ROUTES.get() {
        semiotic4_network::author::author_motion_json(bytes)
    } else {
        author_json(bytes)
    }
}
semiotic_chart_core::export_layout_feed!(open_feed, present, pending, MAX_INPUT_BYTES);
