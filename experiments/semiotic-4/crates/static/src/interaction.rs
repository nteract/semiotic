pub use semiotic_chart_core::interaction::{query_json, ContinuityIndex};

/// Keep both indexed and one-shot interaction responses under the renderer's
/// usual byte limit, independent of the number of overlapping marks.
pub fn response(value: &impl serde::Serialize) -> Result<Vec<u8>, crate::Error> {
    let mut bytes = Vec::new();
    super::json(&mut bytes, value)?;
    Ok(bytes)
}
