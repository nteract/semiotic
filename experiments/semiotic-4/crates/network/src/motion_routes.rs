//! Preserve authored flow centerlines when a caller requests animation geometry.
use serde_json::{json, Value};
use std::cell::Cell;

thread_local! { static ENABLED: Cell<bool> = const { Cell::new(false) }; }

pub(crate) fn include(operation: impl FnOnce() -> Result<Value, String>) -> Result<Value, String> {
    ENABLED.with(|flag| {
        let previous = flag.replace(true);
        let result = operation();
        flag.set(previous);
        result
    })
}

pub(crate) fn attach<const N: usize>(
    edge: &mut Value,
    curve: Option<&str>,
    coordinates: impl FnOnce() -> [[f64; 2]; N],
) {
    if ENABLED.get() {
        edge["motionPath"] = json!(coordinates().as_slice());
        if let Some(curve) = curve {
            edge["motionCurve"] = json!(curve);
        }
    }
}

pub(crate) fn cell(edge: &mut Value, x: f64, y: f64, size: f64) {
    if ENABLED.get() {
        edge["motionRect"] = json!([x, y, size, size]);
    }
}
