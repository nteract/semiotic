/// Stateless plot interaction queries share the bounded static input buffer.
#[no_mangle]
pub extern "C" fn static_interaction() -> u32 {
    super::run(|b| semiotic4_static::interaction::query_json(&b.input))
}
