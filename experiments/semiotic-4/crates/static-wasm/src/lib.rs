//! Host calls render synchronously after writing bytes to this instance's input.
//! No exported operation accepts a caller-supplied address.
//!
//! One instance serves every chart on a page. A chart that keeps rows here
//! passes a handle of its own to each operation that reads or changes them,
//! and `static_close` lets go of them. An operation that takes no handle
//! keeps nothing between calls.
//!
//! The `render` feature, on by default, is the whole engine. Built without it
//! the module keeps the record index alone: the input and output buffers and
//! the operations in `interaction`. A page that links charts drawn by other
//! engines fetches that build, about a quarter of the size.
use semiotic4_static::Mode;
#[cfg(feature = "render")]
use semiotic4_static::{publish, render, resolve_theme, seat, vacate, RowFeed};
use std::cell::RefCell;

#[derive(Default)]
struct Buffers {
    #[cfg(feature = "render")]
    feeds: Vec<Option<RowFeed>>,
    input: Vec<u8>,
    output: Vec<u8>,
}

thread_local! { static BUFFERS: RefCell<Buffers> = RefCell::default(); }

#[no_mangle]
pub extern "C" fn static_abi_version() -> u32 {
    2
}

#[no_mangle]
pub extern "C" fn static_input(len: u32) -> *mut u8 {
    input(len, Mode::Frame)
}

#[cfg(feature = "render")]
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

#[cfg(feature = "render")]
#[no_mangle]
pub extern "C" fn static_render() -> u32 {
    run(|b| render(&b.input, Mode::Frame))
}

/// The feed a chart opened at `handle`.
#[cfg(feature = "render")]
fn opened(feeds: &mut [Option<RowFeed>], handle: u32) -> Result<&mut RowFeed, &'static str> {
    let feed = feeds.get_mut(handle as usize).and_then(Option::as_mut);
    feed.ok_or("uninitializedFeed")
}

/// Open the chart at `handle`, or replace the rows it holds. A refused
/// request leaves an open chart as it was.
#[cfg(feature = "render")]
#[no_mangle]
pub extern "C" fn static_open(handle: u32) -> u32 {
    run(|b| {
        let Buffers { feeds, input, .. } = b;
        publish(seat(feeds, handle)?, |_| RowFeed::open(input, Mode::Frame))
    })
}

#[cfg(feature = "render")]
#[no_mangle]
pub extern "C" fn static_push(handle: u32) -> u32 {
    run(|b| opened(&mut b.feeds, handle)?.push(&b.input, Mode::Frame))
}

#[cfg(feature = "render")]
#[no_mangle]
pub extern "C" fn static_horizontal_margin(handle: u32) -> f64 {
    BUFFERS.with_borrow(|b| {
        let feed = b.feeds.get(handle as usize).and_then(Option::as_ref);
        feed.map_or(0.0, RowFeed::horizontal_margin)
    })
}

/// Resize the open feed's inner plot with its full ingestion state intact.
#[cfg(feature = "render")]
#[no_mangle]
pub extern "C" fn static_resize_width(handle: u32, width: f64, measured_text: f64) -> u32 {
    run(|b| opened(&mut b.feeds, handle)?.resize_width(width, measured_text, Mode::Frame))
}

/// Replace the open feed's theme and style rules, keeping its rows.
#[cfg(feature = "render")]
#[no_mangle]
pub extern "C" fn static_restyle(handle: u32) -> u32 {
    run(|b| opened(&mut b.feeds, handle)?.restyle(&b.input, Mode::Frame))
}

/// Let go of the rows the chart at `handle` holds. The handle can be opened again.
#[cfg(feature = "render")]
#[no_mangle]
pub extern "C" fn static_close(handle: u32) {
    BUFFERS.with_borrow_mut(|b| vacate(&mut b.feeds, handle))
}

/// Resolve a theme without drawing. A refusal carries its path and reason.
#[cfg(feature = "render")]
#[no_mangle]
pub extern "C" fn static_theme() -> u32 {
    finish(|b| resolve_theme(&b.input))
}

#[cfg(feature = "render")]
#[no_mangle]
pub extern "C" fn static_semantic_frames(handle: u32) -> u32 {
    run(|b| {
        let report = opened(&mut b.feeds, handle)?.semantic_frames()?;
        serde_json::to_vec(&report).map_err(|_| "invalidFrameReport")
    })
}

#[cfg(feature = "render")]
#[no_mangle]
pub extern "C" fn static_place_annotations() -> u32 {
    run(|b| semiotic4_static::annotation_placement::solve_json(&b.input))
}

#[cfg(feature = "render")]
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

#[cfg(feature = "render")]
mod semantic;

mod interaction;
