//! Host calls render synchronously after writing bytes to this instance's input.
//! No exported operation accepts a caller-supplied address.
use semiotic4_static::{publish, render, resolve_theme, Mode, RowFeed};
use std::cell::RefCell;

#[derive(Default)]
struct Buffers {
    feed: Option<RowFeed>,
    input: Vec<u8>,
    output: Vec<u8>,
}

thread_local! { static BUFFERS: RefCell<Buffers> = RefCell::default(); }

#[no_mangle]
pub extern "C" fn static_abi_version() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn static_input(len: u32) -> *mut u8 {
    input(len, Mode::Frame)
}

#[no_mangle]
pub extern "C" fn axis_input(len: u32) -> *mut u8 {
    input(len, Mode::AxisLabels)
}

fn input(len: u32, mode: Mode) -> *mut u8 {
    BUFFERS.with_borrow_mut(|b| {
        if len == 0 || len as usize > mode.input_limit() {
            b.input.clear();
            return std::ptr::null_mut();
        }
        b.input.resize(len as usize, 0);
        b.input.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn static_render() -> u32 {
    run(|b| render(&b.input, Mode::Frame))
}

#[no_mangle]
pub extern "C" fn static_open() -> u32 {
    run(|b| publish(&mut b.feed, |_| RowFeed::open(&b.input, Mode::Frame)))
}

#[no_mangle]
pub extern "C" fn static_push() -> u32 {
    run(|b| {
        b.feed
            .as_mut()
            .ok_or("uninitializedFeed")?
            .push(&b.input, Mode::Frame)
    })
}

#[no_mangle]
pub extern "C" fn static_horizontal_margin() -> f64 {
    BUFFERS.with_borrow(|b| b.feed.as_ref().map_or(0.0, RowFeed::horizontal_margin))
}

/// Resize the open feed's inner plot with its full ingestion state intact.
#[no_mangle]
pub extern "C" fn static_resize_width(width: f64, measured_text: f64) -> u32 {
    run(|b| {
        b.feed
            .as_mut()
            .ok_or("uninitializedFeed")?
            .resize_width(width, measured_text, Mode::Frame)
    })
}

/// Replace the open feed's theme and style rules, keeping its rows.
#[no_mangle]
pub extern "C" fn static_restyle() -> u32 {
    run(|b| {
        b.feed
            .as_mut()
            .ok_or("uninitializedFeed")?
            .restyle(&b.input, Mode::Frame)
    })
}

/// Resolve a theme without drawing. A refusal carries its path and reason.
#[no_mangle]
pub extern "C" fn static_theme() -> u32 {
    finish(|b| resolve_theme(&b.input))
}

#[no_mangle]
pub extern "C" fn static_semantic_frames() -> u32 {
    run(|b| {
        let report = b
            .feed
            .as_ref()
            .ok_or("uninitializedFeed")?
            .semantic_frames()?;
        serde_json::to_vec(&report).map_err(|_| "invalidFrameReport")
    })
}

#[no_mangle]
pub extern "C" fn static_place_annotations() -> u32 {
    run(|b| semiotic4_static::annotation_placement::solve_json(&b.input))
}

#[no_mangle]
pub extern "C" fn axis_solve() -> u32 {
    run(|b| render(&b.input, Mode::AxisLabels))
}

fn run(operation: impl FnOnce(&mut Buffers) -> Result<Vec<u8>, &'static str>) -> u32 {
    finish(|b| {
        operation(b).map_err(|error| serde_json::json!({"error":error}).to_string().into_bytes())
    })
}

fn finish(operation: impl FnOnce(&mut Buffers) -> Result<Vec<u8>, Vec<u8>>) -> u32 {
    BUFFERS.with_borrow_mut(|b| {
        // The host has read the last reply. Free it before the next is built.
        b.output = Vec::new();
        let result = operation(b);
        semiotic4_static::release_input(&mut b.input);
        match result {
            Ok(bytes) => {
                b.output = bytes;
                0
            }
            Err(refusal) => {
                b.output = refusal;
                1
            }
        }
    })
}

#[no_mangle]
pub extern "C" fn static_output_ptr() -> *const u8 {
    BUFFERS.with_borrow(|b| b.output.as_ptr())
}

#[no_mangle]
pub extern "C" fn static_output_len() -> u32 {
    BUFFERS.with_borrow(|b| b.output.len() as u32)
}

mod semantic;

mod interaction;
