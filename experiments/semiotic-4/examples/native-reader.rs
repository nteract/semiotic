//! Read a chart directly from the Rust libraries, without spawning the renderers.
#![forbid(unsafe_code)]

use semiotic4_static::{ChartPage, RenderedChart};
use serde_json::{json, Value};
use std::io::{self, Read};

fn read_chart(engine: &str, input: &[u8]) -> Result<(RenderedChart, ChartPage), String> {
    let (chart, page) = match engine {
        "static" => (
            semiotic4_static::render_chart(input)?,
            semiotic4_static::semantic_page(input, 1, 1)?,
        ),
        "network" => (
            semiotic4_network::render_chart(input)?,
            semiotic4_network::semantic_page(input, 1, 1)?,
        ),
        "scatter" => (
            semiotic4_scatter::render_chart(input)?,
            semiotic4_scatter::semantic_page(input, 1, 1)?,
        ),
        _ => return Err("Unknown chart engine".into()),
    };
    let table = &chart.semantic_scene.table;
    if chart.evidence.aria_label.is_empty() || chart.evidence.mark_count == 0 {
        return Err("Expected a named chart with marks".into());
    }
    let second = table.rows.get(1).ok_or("Expected two readings")?;
    let reading = page.table.rows.first().ok_or("Expected a reading")?;
    if second.id != reading.id || second.cells != reading.cells || page.table.offset != 1 {
        return Err("The paged reading changed".into());
    }
    Ok((chart, page))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut input = Vec::new();
    io::stdin().read_to_end(&mut input)?;
    let cases: Vec<Value> = serde_json::from_slice(&input)?;
    for case in cases {
        let source = serde_json::to_vec(&case["input"])?;
        match read_chart(case["engine"].as_str().ok_or("Missing engine")?, &source) {
            Ok((frame, page)) => println!("{}", json!({ "frame": frame, "page": page })),
            Err(error) => println!("{}", json!({ "error": error })),
        }
    }
    Ok(())
}
