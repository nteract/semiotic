//! Each connection accepts one u32-LE length and UTF-8 source per request.
//! Complete invalid sources receive diagnostics and leave the next frame readable.
//! Owned results shared by native callers of the static, scatter and network crates.
//! Keep family-specific fields when forwarding a result to another consumer.
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::io::{self, Read, Write};

/// An SVG and the first bounded page of observations behind that exact image.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderedChart {
    pub svg: String,
    pub evidence: ChartEvidence,
    pub semantic_scene: ChartPage,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartEvidence {
    pub component: String,
    pub aria_label: String,
    pub mark_count: usize,
    #[serde(flatten)]
    pub attributes: Map<String, Value>,
}

/// Read the next page with the same input bytes and `table.next_offset`.
#[derive(Debug, Deserialize, Serialize)]
pub struct ChartPage {
    pub table: ChartTable,
    pub evidence: ChartEvidence,
    #[serde(flatten)]
    pub attributes: Map<String, Value>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartTable {
    pub columns: [String; 2],
    pub rows: Vec<ChartReading>,
    pub total_rows: usize,
    pub offset: usize,
    pub next_offset: Option<usize>,
    #[serde(flatten)]
    pub attributes: Map<String, Value>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartReading {
    /// Numeric and string identities remain distinct.
    pub id: Value,
    pub row_index: usize,
    pub cells: [Value; 2],
    #[serde(flatten)]
    pub attributes: Map<String, Value>,
}

pub fn serve(
    mut input: impl Read,
    mut output: impl Write,
    input_limit: usize,
    render: impl Fn(&[u8]) -> Vec<u8>,
) -> io::Result<()> {
    let mut bytes = Vec::new();
    loop {
        let mut header = [0; 4];
        // A clean EOF is distinct from a truncated header.
        if input.read(&mut header[..1])? == 0 {
            return Ok(());
        }
        input.read_exact(&mut header[1..])?;
        let len = u32::from_le_bytes(header) as usize;
        if len > input_limit {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "inputTooLarge"));
        }
        bytes.resize(len, 0);
        input.read_exact(&mut bytes)?;
        let mut result = render(&bytes);
        if result.len() > crate::MAX_OUTPUT_BYTES {
            result = br#"{"error":"outputTooLarge"}"#.to_vec();
        }
        let size = u32::try_from(result.len()).map_err(|_| io::ErrorKind::InvalidData)?;
        output.write_all(&size.to_le_bytes())?;
        output.write_all(&result)?;
        output.flush()?;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_truncated_and_oversized_frames_without_allocating_the_payload() {
        for bytes in [&[1u8, 0][..], &[1, 0, 0, 0][..], &[255; 4][..]] {
            assert!(serve(bytes, Vec::new(), 1024, |_| unreachable!()).is_err());
        }
        assert!(serve(&[][..], Vec::new(), 1024, |_| unreachable!()).is_ok());
    }
}
