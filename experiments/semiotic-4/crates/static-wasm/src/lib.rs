//! Host calls render synchronously after writing bytes to this instance's input.
//! No exported operation accepts a caller-supplied address.
use semiotic4_static::{render, Mode};
use std::cell::RefCell;

#[derive(Default)]
struct Buffers {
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
    run(Mode::Frame)
}

#[no_mangle]
pub extern "C" fn axis_solve() -> u32 {
    run(Mode::AxisLabels)
}

fn run(mode: Mode) -> u32 {
    BUFFERS.with_borrow_mut(|b| {
        let result = render(&b.input, mode);
        b.input.clear();
        match result {
            Ok(bytes) => {
                b.output = bytes;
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
pub extern "C" fn static_output_ptr() -> *const u8 {
    BUFFERS.with_borrow(|b| b.output.as_ptr())
}

#[no_mangle]
pub extern "C" fn static_output_len() -> u32 {
    BUFFERS.with_borrow(|b| b.output.len() as u32)
}
