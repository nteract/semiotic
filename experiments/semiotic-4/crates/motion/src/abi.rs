use crate::{Motion, MAX_INPUT_BYTES};
use std::cell::RefCell;

/// The charts on a page share one instance. Each chart's motion is kept at
/// its handle. A host that plays one chart leaves the handle zero.
#[derive(Default)]
struct Host {
    motions: Vec<Option<Motion>>,
    input: Vec<u8>,
    output: Vec<u8>,
}
thread_local! {static HOST:RefCell<Host>=RefCell::default();}

#[no_mangle]
pub extern "C" fn motion_input(len: u32) -> *mut u8 {
    HOST.with_borrow_mut(|host| {
        let len = len as usize;
        if len == 0 || len > MAX_INPUT_BYTES {
            host.input.clear();
            return std::ptr::null_mut();
        }
        host.input.resize(len, 0);
        host.input.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn motion_call(handle: u32) -> u32 {
    HOST.with_borrow_mut(|host| {
        // The host has read the last reply. Free it before the next is built.
        host.output = Vec::new();
        let Host { motions, input, .. } = host;
        let result = semiotic_chart_core::seat(motions, handle)
            .and_then(|motion| motion.get_or_insert_with(Motion::default).command(input));
        semiotic_chart_core::release_input(&mut host.input);
        match result {
            Ok(frame) => {
                host.output = serde_json::to_vec(&frame).expect("finite animation geometry");
                0
            }
            Err(error) => {
                host.output = serde_json::to_vec(&serde_json::json!({"error":error})).unwrap();
                1
            }
        }
    })
}
/// Let go of the motion chart `handle` played. The handle can be used again.
#[no_mangle]
pub extern "C" fn motion_close(handle: u32) {
    HOST.with_borrow_mut(|host| semiotic_chart_core::vacate(&mut host.motions, handle))
}
#[no_mangle]
pub extern "C" fn motion_output_ptr() -> *const u8 {
    HOST.with_borrow(|h| h.output.as_ptr())
}
#[no_mangle]
pub extern "C" fn motion_output_len() -> u32 {
    HOST.with_borrow(|h| h.output.len() as u32)
}
