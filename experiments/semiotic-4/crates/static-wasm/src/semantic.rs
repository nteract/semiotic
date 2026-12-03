use super::run;

/// Read the current owner after open or push. No state changes on invalid pages.
#[no_mangle]
pub extern "C" fn static_semantics(offset: u32, limit: u32) -> u32 {
    run(|b| {
        b.feed
            .as_ref()
            .ok_or("uninitializedFeed")?
            .semantic_page(offset as usize, limit as usize)
    })
}

#[no_mangle]
pub extern "C" fn static_render_evidence() -> u32 {
    run(|b| semiotic4_static::semantic::render(&b.input, 0, 100, true))
}
