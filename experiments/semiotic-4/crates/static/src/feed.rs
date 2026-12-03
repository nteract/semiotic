use crate::input::{parse, rows, trim, Request, Rows};
use crate::{render_scene, scene, Error, FrameEvidence, Mode, MAX_INPUT_BYTES};
use serde::Deserialize;
use serde_json::value::RawValue;

/// A line or bar dataset kept in its native typed representation between pushes.
/// Both initial data and committed batches use the same geometry and serializer.
pub struct RowFeed {
    request: Request,
    evidence: FrameEvidence,
}

impl RowFeed {
    /// Frame witnesses for the currently retained rows, after any committed pushes.
    pub fn semantic_frames(&self) -> Result<semiotic_chart_core::frames::Report, Error> {
        self.evidence.report()
    }

    pub fn open(bytes: &[u8], mode: Mode) -> Result<(Self, Vec<u8>), Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        let request = parse(bytes)?;
        let (output, evidence) = prepare(&request, mode)?;
        Ok((Self { request, evidence }, output))
    }

    pub fn push(&mut self, bytes: &[u8], mode: Mode) -> Result<Vec<u8>, Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Command {
            op: Op,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "lowercase")]
        enum Op {
            Flush,
            Clear,
        }
        let batch: &RawValue = serde_json::from_slice(bytes).map_err(|_| "invalidInput")?;
        let mut flush = false;
        if batch.get().starts_with('{') {
            if !matches!(self.request.rows, Rows::Line(_)) {
                return Err("invalidInput");
            }
            let command: Command = serde_json::from_str(batch.get()).map_err(|_| "invalidInput")?;
            match command.op {
                Op::Clear => {
                    let old = std::mem::replace(&mut self.request.rows, Rows::Line(Vec::new()));
                    let stream = self.request.stream.take();
                    self.request.stream = stream.as_ref().map(|s| s.empty());
                    return match prepare(&self.request, mode) {
                        Ok((output, evidence)) => {
                            self.evidence = evidence;
                            Ok(output)
                        }
                        Err(e) => {
                            self.request.rows = old;
                            self.request.stream = stream;
                            Err(e)
                        }
                    };
                }
                Op::Flush => flush = true,
            }
        }
        let capacity = self.request.capacity;
        let mut undo = None;
        let (removed, survivors) = match &mut self.request.rows {
            Rows::Line(old) => {
                let input = if flush { Vec::new() } else { rows(batch)? };
                let (removed, kept) = if let Some(stream) = &mut self.request.stream {
                    let (released, before) = stream.ingest(input, flush, old)?;
                    if stream.aggregated() {
                        undo = Some(before);
                        (std::mem::replace(old, released), 0)
                    } else {
                        match append(old, released, capacity) {
                            Ok(change) => {
                                undo = Some(before);
                                change
                            }
                            Err(e) => {
                                stream.rollback(before);
                                return Err(e);
                            }
                        }
                    }
                } else {
                    append(old, input, capacity)?
                };
                (Rows::Line(removed), kept)
            }
            Rows::Bar(old) => {
                let (removed, kept) = append(old, rows(batch)?, capacity)?;
                (Rows::Bar(removed), kept)
            }
        };
        let result = prepare(&self.request, mode);
        if result.is_err() {
            if let (Some(stream), Some(before)) = (&mut self.request.stream, undo) {
                stream.rollback(before);
            }
            match (&mut self.request.rows, removed) {
                (Rows::Line(old), Rows::Line(prefix)) => restore(old, prefix, survivors),
                (Rows::Bar(old), Rows::Bar(prefix)) => restore(old, prefix, survivors),
                _ => unreachable!("removed prefix has the chart's row type"),
            }
        }
        result.map(|(output, evidence)| {
            self.evidence = evidence;
            output
        })
    }
}

fn prepare(request: &Request, mode: Mode) -> Result<(Vec<u8>, FrameEvidence), Error> {
    let scene = scene::prepare(request)?;
    Ok((
        render_scene(&scene, mode)?,
        FrameEvidence::from_scene(&scene),
    ))
}

fn append<T>(
    old: &mut Vec<T>,
    mut new: Vec<T>,
    capacity: Option<usize>,
) -> Result<(Vec<T>, usize), Error> {
    let drop = match capacity {
        Some(cap) => {
            trim(&mut new, cap);
            (old.len() + new.len()).saturating_sub(cap)
        }
        None if old.len() + new.len() > 50_000 => return Err("tooManyRows"),
        None => 0,
    };
    let prefix = old.drain(..drop).collect();
    let survivors = old.len();
    old.extend(new);
    Ok((prefix, survivors))
}

fn restore<T>(old: &mut Vec<T>, prefix: Vec<T>, survivors: usize) {
    old.truncate(survivors);
    old.splice(..0, prefix);
}
