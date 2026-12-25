use super::{opened, run};

/// Read the chart at `handle` after open or push. No state changes on invalid pages.
#[no_mangle]
pub extern "C" fn static_semantics(handle: u32, offset: u32, limit: u32) -> u32 {
    run(|b| opened(&mut b.feeds, handle)?.semantic_page(offset as usize, limit as usize))
}

#[no_mangle]
pub extern "C" fn static_render_evidence() -> u32 {
    use semiotic4_static::semantic;
    run(|b| match semantic::render(&b.input, 0, 100, true) {
        // The connected path has a distinct strict input and component
        // identity. Share the CLI's parser and evidence writer.
        Err("invalidInput") => semantic::connected(&b.input, semantic::rect::Output::Evidence),
        ordinary => ordinary,
    })
}
