//! Each connection accepts one u32-LE length and UTF-8 source per request.
//! Complete invalid sources receive diagnostics and leave the next frame readable.
use semiotic4_static::{semantic, MAX_INPUT_BYTES};
use std::io::{self, Read, Write};

pub fn serve(mut input: impl Read, mut output: impl Write) -> io::Result<()> {
    let mut bytes = Vec::new();
    loop {
        let mut header = [0; 4];
        // A clean EOF is distinct from a truncated header.
        if input.read(&mut header[..1])? == 0 {
            return Ok(());
        }
        input.read_exact(&mut header[1..])?;
        let len = u32::from_le_bytes(header) as usize;
        if len > MAX_INPUT_BYTES {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "inputTooLarge"));
        }
        bytes.resize(len, 0);
        input.read_exact(&mut bytes)?;
        let result = semantic::render(&bytes, 0, 100, true).unwrap_or_else(|error| {
            serde_json::to_vec(&serde_json::json!({ "error": error })).unwrap()
        });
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
            assert!(serve(bytes, Vec::new()).is_err());
        }
        assert!(serve(&[][..], Vec::new()).is_ok());
    }
}
