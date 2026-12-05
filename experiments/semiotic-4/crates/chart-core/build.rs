// The classifier needs IDs and requirements. Keep the authoring descriptions
// in the published vocabulary and out of each mounted chart's WASM module.
fn main() {
    #[cfg(feature = "frames")]
    frames();
    #[cfg(feature = "intent")]
    intent();
}

#[cfg(any(feature = "frames", feature = "intent"))]
fn read(source: &str) -> serde_json::Value {
    println!("cargo:rerun-if-changed={source}");
    serde_json::from_slice(&std::fs::read(source).unwrap()).unwrap()
}

#[cfg(any(feature = "frames", feature = "intent"))]
fn write(name: &str, generated: String) {
    let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    std::fs::write(out.join(name), generated).unwrap();
}

#[cfg(feature = "intent")]
fn ids(list: &serde_json::Value) -> Vec<&str> {
    list.as_array()
        .unwrap()
        .iter()
        .map(|entry| match entry {
            serde_json::Value::String(id) => id.as_str(),
            entry => entry["id"].as_str().unwrap(),
        })
        .collect()
}

#[cfg(feature = "intent")]
fn unique(what: &str, ids: &[&str]) {
    for (index, id) in ids.iter().enumerate() {
        assert!(!ids[..index].contains(id), "duplicate {what}: {id}");
    }
}

#[cfg(feature = "frames")]
fn frames() {
    use std::fmt::Write;

    let registry = read("../../contracts/frame-vocabulary.json");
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
    write("frame-vocabulary.rs", generated);
}

// An aim is a reading from the frame vocabulary or a condition named here.
// The table holds IDs only. Labels and descriptions stay in the contract.
#[cfg(feature = "intent")]
fn intent() {
    use std::fmt::Write;

    let frames = read("../../contracts/frame-vocabulary.json");
    let registry = read("../../contracts/intent-vocabulary.json");
    assert_eq!(registry["readings"], "frame-vocabulary.json");
    let readings = ids(&frames["frames"]);
    let mut aims = readings.clone();
    aims.extend(ids(&registry["conditions"]));
    unique("aim", &aims);
    let acts = ids(&registry["acts"]);
    unique("act", &acts);
    unique("task", &ids(&registry["tasks"]));
    let mut generated = format!(
        "Vocabulary {{ version: {}, aims: &{aims:?}, readings: {}, acts: &{acts:?}, \
         strengths: &{:?}, sources: &{:?}, stakes: &{:?}, modalities: &{:?}, tasks: &[",
        registry["version"].as_u64().unwrap(),
        readings.len(),
        ids(&registry["strengths"]),
        ids(&registry["sources"]),
        ids(&registry["stakes"]),
        ids(&registry["modalities"]),
    );
    for task in registry["tasks"].as_array().unwrap() {
        let id = task["id"].as_str().unwrap();
        let act = task["act"].as_str().unwrap();
        assert!(acts.contains(&act), "task {id} names an unknown act");
        let leans: Vec<usize> = ids(&task["readings"])
            .iter()
            .map(|reading| {
                readings
                    .iter()
                    .position(|known| known == reading)
                    .unwrap_or_else(|| panic!("task {id} names an unknown reading"))
            })
            .collect();
        assert!(!leans.is_empty(), "task {id} needs a reading");
        writeln!(
            generated,
            "Task {{ id: {id:?}, act: {act:?}, readings: &{leans:?} }},"
        )
        .unwrap();
    }
    generated.push_str("] }");
    write("intent-vocabulary.rs", generated);
}
