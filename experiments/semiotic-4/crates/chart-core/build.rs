// The classifier needs IDs and requirements. Keep the authoring descriptions
// in the published vocabulary and out of each mounted chart's WASM module.
#[cfg(feature = "frames")]
fn main() {
    use std::fmt::Write;
    use std::path::PathBuf;

    let source = "../../contracts/frame-vocabulary.json";
    println!("cargo:rerun-if-changed={source}");
    let registry: serde_json::Value =
        serde_json::from_slice(&std::fs::read(source).unwrap()).unwrap();
    let version = registry["version"].as_u64().unwrap();
    let facts: Vec<_> = registry["facts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|fact| fact["id"].as_str().unwrap())
        .collect();
    let mut generated = format!("Vocabulary {{ version: {version}, facts: &{facts:?}, frames: &[");
    for frame in registry["frames"].as_array().unwrap() {
        let id = frame["id"].as_str().unwrap();
        let requires: Vec<_> = frame["requires"]
            .as_array()
            .unwrap()
            .iter()
            .map(|fact| fact.as_str().unwrap())
            .collect();
        writeln!(
            generated,
            "Frame {{ id: {id:?}, requires: &{requires:?} }},"
        )
        .unwrap();
    }
    generated.push_str("] }");
    let out = PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    std::fs::write(out.join("frame-vocabulary.rs"), generated).unwrap();
}

#[cfg(not(feature = "frames"))]
fn main() {}
