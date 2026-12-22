use crate::input::{parse, rows, Appearance, Request, Rows};
use crate::line_stream::{LineStream, Undo};
use crate::transaction::{transact, ReversiblePush};
use crate::{render_scene, scene, Error, FrameEvidence, Mode, MAX_INPUT_BYTES};
use semiotic_chart_core::semantic::{validate_page, ReadingIndex};
use serde::Deserialize;
use serde_json::value::RawValue;
use std::sync::OnceLock;

/// A line or bar dataset kept in its native typed representation between pushes.
/// Both initial data and committed batches use the same geometry and serializer.
pub struct RowFeed {
    revision: u32,
    request: Request,
    evidence: FrameEvidence,
    reading: OnceLock<Result<ReadingIndex<String>, Error>>,
}

impl RowFeed {
    /// Frame witnesses for the currently retained rows, after any committed pushes.
    pub fn semantic_frames(&self) -> Result<semiotic_chart_core::frames::Report, Error> {
        self.evidence.report()
    }

    pub fn semantic_page(&self, offset: usize, limit: usize) -> Result<Vec<u8>, Error> {
        validate_page(limit)?;
        let index = self
            .reading
            .get_or_init(|| super::semantic::index(&self.request, self.revision))
            .as_ref()
            .map_err(|e| *e)?;
        let mut bytes = Vec::new();
        crate::json(&mut bytes, &index.page(offset, limit)?)?;
        Ok(bytes)
    }

    pub fn open(bytes: &[u8], mode: Mode) -> Result<(Self, Vec<u8>), Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        let request = parse(bytes)?;
        let (output, evidence) = prepare(&request, mode)?;
        Ok((
            Self {
                request,
                evidence,
                revision: 0,
                reading: OnceLock::new(),
            },
            output,
        ))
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
        let edit = if batch.get().starts_with('{') {
            if !matches!(self.request.rows, Rows::Line(_)) {
                return Err("invalidInput");
            }
            let command: Command = serde_json::from_str(batch.get()).map_err(|_| "invalidInput")?;
            match command.op {
                Op::Clear => Edit::Clear,
                Op::Flush => Edit::Batch(None),
            }
        } else {
            Edit::Batch(Some(batch))
        };
        let revision = self.revision.checked_add(1).ok_or("revisionOverflow")?;
        let output = transact(&mut self.request, &mut self.evidence, edit, mode)?;
        self.reading.take();
        self.revision = revision;
        Ok(output)
    }
}

impl RowFeed {
    pub fn horizontal_margin(&self) -> f64 {
        self.evidence.horizontal_margin
    }

    /// Reproject the retained rows without advancing the data revision or
    /// resetting event-time windows, held observations or computed statistics.
    pub fn resize_width(
        &mut self,
        width: f64,
        measured_text: f64,
        mode: Mode,
    ) -> Result<Vec<u8>, Error> {
        if !(width > 0.0 && width <= 16_384.0 && (0.0..=1_000_000.0).contains(&measured_text)) {
            return Err("invalidPlot");
        }
        let previous = std::mem::replace(&mut self.request.plot.width, width);
        let previous_text = self.request.measured_text.replace(measured_text);
        match prepare(&self.request, mode) {
            Ok((output, evidence)) => {
                self.reading.take();
                self.evidence = evidence;
                Ok(output)
            }
            Err(error) => {
                self.request.plot.width = previous;
                self.request.measured_text = previous_text;
                Err(error)
            }
        }
    }

    /// Replace the chart's theme and style rules, keeping its rows. The input
    /// is `{ "theme"?, "styleRules"? }`; a key left out returns to the
    /// built-in default. A refused restyle leaves the chart as it was.
    pub fn restyle(&mut self, bytes: &[u8], mode: Mode) -> Result<Vec<u8>, Error> {
        if bytes.len() > MAX_INPUT_BYTES {
            return Err("inputTooLarge");
        }
        let appearance: Appearance = serde_json::from_slice(bytes).map_err(|_| "invalidInput")?;
        let (theme, rules) = appearance
            .resolve(self.request.chart)
            .map_err(|refusal| refusal.code)?;
        let theme = std::mem::replace(&mut self.request.theme, theme);
        let rules = std::mem::replace(&mut self.request.rules, rules);
        match prepare(&self.request, mode) {
            Ok((output, evidence)) => {
                self.reading.take();
                self.evidence = evidence;
                Ok(output)
            }
            Err(error) => {
                self.request.theme = theme;
                self.request.rules = rules;
                Err(error)
            }
        }
    }
}

enum Edit<'a> {
    // No new input releases the event-time queue on an explicit flush.
    Batch(Option<&'a RawValue>),
    Clear,
}

enum FeedUndo {
    Batch(BatchUndo),
    Clear {
        rows: Rows,
        stream: Option<LineStream>,
    },
}

#[derive(Default)]
struct BatchUndo {
    rows: Option<(Rows, usize)>,
    stream: Option<Undo>,
}

impl Request {
    fn stage_batch(
        &mut self,
        batch: Option<&RawValue>,
        journal: &mut BatchUndo,
    ) -> Result<(), Error> {
        let capacity = self.capacity;
        let change = match &mut self.rows {
            Rows::Line(old) => {
                let input = match batch {
                    Some(data) => rows(data)?,
                    None => Vec::new(),
                };
                crate::input::check_series(&self.series, &input)?;
                let (prefix, survivors) = if let Some(stream) = &mut self.stream {
                    let undo = journal.stream.insert(stream.checkpoint());
                    let released = stream.ingest(input, batch.is_none(), old, undo)?;
                    if stream.aggregated() {
                        (std::mem::replace(old, released), 0)
                    } else {
                        append(old, released, capacity)?
                    }
                } else {
                    append(old, input, capacity)?
                };
                (Rows::Line(prefix), survivors)
            }
            Rows::Bar(old) => {
                let (prefix, survivors) =
                    append(old, rows(batch.ok_or("invalidInput")?)?, capacity)?;
                (Rows::Bar(prefix), survivors)
            }
        };
        journal.rows = Some(change);
        Ok(())
    }
}

impl ReversiblePush<Edit<'_>, Mode> for Request {
    type Journal = FeedUndo;
    type Output = Vec<u8>;
    type Evidence = FrameEvidence;
    type Error = Error;

    fn stage(&mut self, edit: Edit<'_>) -> (Result<(), Error>, FeedUndo) {
        match edit {
            Edit::Batch(batch) => {
                let mut journal = BatchUndo::default();
                let result = self.stage_batch(batch, &mut journal);
                (result, FeedUndo::Batch(journal))
            }
            Edit::Clear => {
                let empty = self.stream.as_ref().map(LineStream::empty);
                let stream = std::mem::replace(&mut self.stream, empty);
                let rows = std::mem::replace(&mut self.rows, Rows::Line(Vec::new()));
                (Ok(()), FeedUndo::Clear { rows, stream })
            }
        }
    }

    fn prepare(&self, mode: Mode) -> Result<(Vec<u8>, FrameEvidence), Error> {
        prepare(self, mode)
    }

    fn restore(&mut self, journal: FeedUndo) {
        match journal {
            FeedUndo::Clear { rows, stream } => {
                self.rows = rows;
                self.stream = stream;
            }
            FeedUndo::Batch(journal) => {
                if let (Some(stream), Some(undo)) = (&mut self.stream, journal.stream) {
                    stream.rollback(undo);
                }
                if let Some((prefix, survivors)) = journal.rows {
                    match (&mut self.rows, prefix) {
                        (Rows::Line(rows), Rows::Line(prefix)) => restore(rows, prefix, survivors),
                        (Rows::Bar(rows), Rows::Bar(prefix)) => restore(rows, prefix, survivors),
                        _ => unreachable!("undo has the chart's row type"),
                    }
                }
            }
        }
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
    new: Vec<T>,
    capacity: Option<usize>,
) -> Result<(Vec<T>, usize), Error> {
    crate::row_window::append::<T, crate::row_window::Bulk>(old, new, capacity).ok_or("tooManyRows")
}

fn restore<T>(old: &mut Vec<T>, prefix: Vec<T>, survivors: usize) {
    crate::row_window::restore::<T, crate::row_window::Bulk>(old, prefix, survivors);
}

#[cfg(test)]
mod reading_tests {
    use super::*;

    #[test]
    fn the_index_is_lazy_and_survives_only_reads_and_rejected_edits() {
        let (mut feed, _) = RowFeed::open(br#"{"version":3,"chart":"line","plot":{"width":100,"height":60},"rows":[{"id":"a","x":1,"y":2}]}"#, Mode::Scene).unwrap();
        assert!(feed.semantic_page(0, 0).is_err());
        assert!(feed.reading.get().is_none());
        let first = feed.semantic_page(0, 1).unwrap();
        assert!(feed.reading.get().is_some());
        assert!(feed
            .push(br#"[{"id":"a","x":1,"y":7}]"#, Mode::Scene)
            .is_err());
        assert!(feed.restyle(br#"{"theme":1234}"#, Mode::Scene).is_err());
        assert!(feed.reading.get().is_some());
        assert_eq!(feed.semantic_page(0, 1).unwrap(), first);
        assert_eq!(feed.resize_width(0.0, 0.0, Mode::Scene), Err("invalidPlot"));
        assert_eq!(feed.semantic_page(0, 1).unwrap(), first);
        feed.resize_width(50.0, 0.0, Mode::Scene).unwrap();
        assert!(feed.reading.get().is_none());
        assert_ne!(feed.semantic_page(0, 1).unwrap(), first);
        assert_eq!(feed.revision, 0);
        let resized = feed.semantic_page(0, 1).unwrap();
        feed.restyle(b"{}", Mode::Scene).unwrap();
        assert!(feed.reading.get().is_none());
        assert_eq!(feed.semantic_page(0, 1).unwrap(), resized);
        feed.push(br#"[{"id":"b","x":5,"y":1}]"#, Mode::Scene)
            .unwrap();
        assert!(feed.reading.get().is_none());
        assert_ne!(feed.semantic_page(0, 1).unwrap(), resized);
        feed.push(br#"{"op":"clear"}"#, Mode::Scene).unwrap();
        assert!(feed.reading.get().is_none());
    }
}
