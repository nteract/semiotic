//! Host calls render synchronously after writing bytes to this instance's input.
//! No exported operation accepts a caller-supplied address.
use semiotic4_network::{author::author_json, MAX_INPUT_BYTES};
use std::cell::RefCell;

#[derive(Default)]
struct Buffers {
    input: Vec<u8>,
    output: Vec<u8>,
}

thread_local! { static BUFFERS: RefCell<Buffers> = RefCell::default(); }

#[no_mangle]
pub extern "C" fn network_abi_version() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn network_input(len: u32) -> *mut u8 {
    BUFFERS.with_borrow_mut(|b| {
        if len == 0 || len as usize > MAX_INPUT_BYTES {
            b.input.clear();
            return std::ptr::null_mut();
        }
        b.input.resize(len as usize, 0);
        b.input.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn network_render() -> u32 {
    BUFFERS.with_borrow_mut(|b| {
        let result = author_json(&b.input);
        b.input.clear();
        match result {
            Ok(report) => {
                b.output = report.to_string().into_bytes();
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
pub extern "C" fn network_output_ptr() -> *const u8 {
    BUFFERS.with_borrow(|b| b.output.as_ptr())
}

#[no_mangle]
pub extern "C" fn network_output_len() -> u32 {
    BUFFERS.with_borrow(|b| b.output.len() as u32)
}

fn open_feed(bytes: &[u8]) -> Result<semiotic_chart_core::collection_feed::SourceFeed, String> {
    let request: serde_json::Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    let primary = if request.get("candidates").is_some() {
        "candidates"
    } else {
        "nodes"
    };
    semiotic_chart_core::collection_feed::SourceFeed::new(
        bytes,
        &[],
        &["nodes", "edges", "candidates"],
        primary,
    )
}

fn pending(bytes: &[u8]) -> Result<(), String> {
    // Run the same typed decoder as a full layout. Only known empty-data
    // outcomes can wait for nodes/candidates; misspelled or malformed options
    // and malformed records are rejected before the pending state is saved.
    match author_json(bytes) {
        Ok(_) => return Ok(()),
        Err(e) if matches!(e.as_str(),
            "use 1..64 nodes and at most 256 edges" |
            "expected 1..128 nodes and at most 256 edges" |
            "expected 1..128 flat circlepack leaves, zero edges, width 1..4096 and clearance 0..128" |
            "the first of 1..128 candidates must match authored") => {}
        Err(e) => return Err(e),
    }
    let request: serde_json::Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    let kind = request["kind"].as_str().unwrap_or("");
    let valid_text = |s: &str, limit| {
        !s.trim().is_empty() && s.len() <= limit && !s.chars().any(char::is_control)
    };
    if request.get("candidates").is_some() {
        if !request["authored"]
            .as_str()
            .is_some_and(|s| valid_text(s, 128))
        {
            return Err("expected authored candidate ID".into());
        }
        let measures = request["measures"]
            .as_object()
            .ok_or("expected shared measures")?;
        if measures.is_empty()
            || measures
                .values()
                .any(|v| !v.as_str().is_some_and(|s| valid_text(s, 512)))
        {
            return Err("define the shared units and meaning of each measure".into());
        }
        return Ok(());
    }
    let edges = request["edges"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let base = kind.strip_suffix("-optimal").unwrap_or(kind);
    if edges.len() > 256
        || (!edges.is_empty()
            && matches!(
                base,
                "circlepack" | "tree" | "cluster" | "partition" | "treemap" | "orbit"
            ))
    {
        return Err("invalid edge count for this network".into());
    }
    if kind == "circlepack-optimal"
        && (!(1..=4096).contains(&request["width"].as_u64().unwrap_or(128))
            || request["clearance"].as_u64().unwrap_or(4) > 128)
    {
        return Err("invalid circlepack width or clearance".into());
    }
    if matches!(kind, "process" | "circular" | "dag" | "sankey")
        && !(1..=100_000).contains(&request["budget"].as_u64().unwrap_or(512))
    {
        return Err("budget must be 1..100000".into());
    }
    // Validate metadata that can already be checked without endpoint nodes.
    // Endpoint membership and geometry are resolved on the first drawable batch.
    let mut ids = std::collections::BTreeSet::new();
    for edge in edges {
        let id = edge["id"].as_str().unwrap_or("");
        let a = edge["source"].as_str().unwrap_or("");
        let b = edge["target"].as_str().unwrap_or("");
        if ![id, a, b].into_iter().all(|s| valid_text(s, 128))
            || !ids.insert(id)
            || !(1..=1_000_000).contains(&edge["value"].as_u64().unwrap_or(1))
        {
            return Err("invalid pending edge ID, endpoints or value".into());
        }
        if base == "process" {
            if a == b
                || !matches!((edge["startTime"].as_u64(),edge["endTime"].as_u64()),(Some(start),Some(end)) if start<end)
            {
                return Err("expected a forward process step with a positive duration".into());
            }
        } else if edge.get("startTime").is_some() || edge.get("endTime").is_some() {
            return Err("timestamps require a process network".into());
        }
    }
    Ok(())
}

thread_local! { static MOTION_ROUTES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }

#[no_mangle]
pub extern "C" fn feed_enable_motion_routes() {
    MOTION_ROUTES.set(true);
}

fn present(bytes: &[u8]) -> Result<serde_json::Value, String> {
    if MOTION_ROUTES.get() {
        semiotic4_network::author::author_motion_json(bytes)
    } else {
        author_json(bytes)
    }
}
semiotic_chart_core::export_layout_feed!(open_feed, present, pending, MAX_INPUT_BYTES);
