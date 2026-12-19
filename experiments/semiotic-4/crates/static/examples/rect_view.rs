//! The rect presentation as its own module. A host opens it on a count or a
//! waterfall owner's snapshot and hands it every receipt. The owner modules
//! stay as they are: this one alone carries the theme engine.
//!
//! It also furnishes the charts whose marks a host draws on Canvas: their
//! axes, legend, colors and intent, through the `frame_*` operations.
use semiotic4_static::semantic::frame::FrameView;
use semiotic4_static::semantic::rect::{RectView, Refusal, ABI, MAX_INPUT_BYTES};
use std::cell::RefCell;

#[derive(Default)]
struct Host {
    view: Option<RectView>,
    frame: Option<FrameView>,
    input: Vec<u8>,
    output: Vec<u8>,
}

thread_local! { static HOST: RefCell<Host> = RefCell::default(); }

/// The version of the operations and packets. A host refuses another.
#[no_mangle]
pub extern "C" fn view_abi() -> u32 {
    ABI
}

/// Reserve `len` bytes for the next operation's JSON input.
#[no_mangle]
pub extern "C" fn view_input(len: u32) -> *mut u8 {
    HOST.with_borrow_mut(|host| {
        if len == 0 || len as usize > MAX_INPUT_BYTES {
            host.input.clear();
            return std::ptr::null_mut();
        }
        host.input.resize(len as usize, 0);
        host.input.as_mut_ptr()
    })
}

/// Zero and a JSON result, or one and `{error}` with a theme's `code`,
/// `path` and `detail` when it is the theme or a rule that is refused.
fn reply(operation: impl FnOnce(&mut Host) -> Result<Vec<u8>, Refusal>) -> u32 {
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
            Err(refusal) => {
                host.output = refusal.to_json();
                1
            }
        }
    })
}

fn opened(host: &mut Host) -> Result<&mut RectView, Refusal> {
    host.view.as_mut().ok_or_else(|| "uninitializedView".into())
}

/// Input `{ "view": <presentation request>, "snapshot": <owner snapshot> }`.
/// A refused request leaves an open view as it was.
#[no_mangle]
pub extern "C" fn view_open() -> u32 {
    reply(|host| {
        let view = RectView::open(&host.input)?;
        let report = view.report();
        host.view = Some(view);
        Ok(report)
    })
}

/// Input a count owner's receipt, or a waterfall owner's new scene.
#[no_mangle]
pub extern "C" fn view_apply() -> u32 {
    reply(|host| {
        let Host { view, input, .. } = host;
        let view = view.as_mut().ok_or("uninitializedView")?;
        view.apply(input)?;
        Ok(view.report())
    })
}

/// The packet of everything that changed since the last presentation.
#[no_mangle]
pub extern "C" fn view_present() -> u32 {
    reply(|host| Ok(opened(host)?.present()))
}

/// One page of the presented marks.
#[no_mangle]
pub extern "C" fn view_semantics(offset: u32, limit: u32) -> u32 {
    reply(|host| opened(host)?.semantics(offset as usize, limit as usize))
}

/// Input `{ "theme"?, "styleRules"? }`. The next presentation repaints.
#[no_mangle]
pub extern "C" fn view_restyle() -> u32 {
    reply(|host| {
        let Host { view, input, .. } = host;
        let view = view.as_mut().ok_or("uninitializedView")?;
        view.restyle(input)?;
        Ok(view.report())
    })
}

/// Input `{ "chart", "theme"?, "styleRules"?, "intent"?, "normalize"? }`.
/// A refused request leaves an open frame as it was.
#[no_mangle]
pub extern "C" fn frame_open() -> u32 {
    reply(|host| {
        let frame = FrameView::open(&host.input)?;
        let report = frame.report();
        host.frame = Some(frame);
        Ok(report)
    })
}

/// Input the axes, series and records of one drawn frame. The reply places
/// the plot in its viewport and carries the chrome and every color.
#[no_mangle]
pub extern "C" fn frame_present() -> u32 {
    reply(|host| {
        let Host { frame, input, .. } = host;
        frame.as_ref().ok_or("uninitializedFrame")?.present(input)
    })
}

/// Input `{ "plot" }`. The reply names every radius and stroke a Canvas view
/// draws with in a plot of that size, and the ones it was too small for.
#[no_mangle]
pub extern "C" fn frame_sizes() -> u32 {
    reply(|host| {
        let Host { frame, input, .. } = host;
        frame.as_ref().ok_or("uninitializedFrame")?.sizes(input)
    })
}

/// Input `{ "theme"?, "styleRules"? }`. The next presentation is drawn in it.
#[no_mangle]
pub extern "C" fn frame_restyle() -> u32 {
    reply(|host| {
        let Host { frame, input, .. } = host;
        let frame = frame.as_mut().ok_or("uninitializedFrame")?;
        frame.restyle(input)?;
        Ok(frame.report())
    })
}

#[no_mangle]
pub extern "C" fn view_output_ptr() -> *const u8 {
    HOST.with_borrow(|host| host.output.as_ptr())
}

#[no_mangle]
pub extern "C" fn view_output_len() -> u32 {
    HOST.with_borrow(|host| host.output.len() as u32)
}
