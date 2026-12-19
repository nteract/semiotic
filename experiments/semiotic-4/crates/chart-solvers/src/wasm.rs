use super::solve;
use std::cell::RefCell;
thread_local! {static INPUT:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};static OUTPUT:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};}
#[no_mangle]
pub extern "C" fn feed_input(len: u32) -> *mut u8 {
    INPUT.with_borrow_mut(|v| {
        v.clear();
        if len == 0 || len as usize > super::MAX_INPUT_BYTES {
            return std::ptr::null_mut();
        }
        v.resize(len as usize, 0);
        v.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn solve_chart() -> u32 {
    INPUT.with_borrow(|v| {
        let result = solve(v);
        let failed = result.is_err();
        // The output belongs to this instance until the next solve. Reuse its
        // allocation for both success and error responses on repeated pushes.
        OUTPUT.with_borrow_mut(|out| {
            out.clear();
            match result {
                Ok(scene) => serde_json::to_writer(out, &scene),
                Err(refused) => {
                    serde_json::to_writer(out, &serde_json::json!({"error":refused.to_string()}))
                }
            }
            .expect("serializable scene");
        });
        failed as u32
    })
}
#[no_mangle]
pub extern "C" fn feed_output_ptr() -> *const u8 {
    OUTPUT.with_borrow(|o| o.as_ptr())
}
#[no_mangle]
pub extern "C" fn feed_output_len() -> u32 {
    OUTPUT.with_borrow(|o| o.len() as u32)
}
