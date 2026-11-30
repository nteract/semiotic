#![forbid(unsafe_code)]

mod chart;
mod live;
mod object;

use semiotic_scatter::{prepare_scatter, Coordinate, Error, Plot, Row, Scene};
use serde::Deserialize;
use serde_json::{json, value::RawValue, Value};
use std::fmt::Write as _;
use std::io::{self, Read, Write};
use std::process::ExitCode;

const MAX_INPUT_BYTES: u64 = 4 * 1024 * 1024;
const MAX_ROWS: usize = 50_000;

#[derive(Deserialize)]
struct Header {
    version: u32,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Request<'a> {
    #[serde(rename = "version")]
    _version: u32,
    source_revision: u32,
    #[serde(borrow, deserialize_with = "object::object")]
    plot: PlotInput<'a>,
    #[serde(borrow, deserialize_with = "object::objects")]
    rows: Vec<RowInput<'a>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PlotInput<'a> {
    #[serde(borrow)]
    width: &'a RawValue,
    #[serde(borrow)]
    height: &'a RawValue,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RowInput<'a, Id = u32> {
    id: Id,
    #[serde(default, borrow)]
    x: Option<&'a RawValue>,
    #[serde(default, borrow)]
    y: Option<&'a RawValue>,
}

impl PlotInput<'_> {
    fn plot(&self) -> Plot {
        Plot {
            width: number(self.width).unwrap_or(f64::NAN),
            height: number(self.height).unwrap_or(f64::NAN),
        }
    }
}

// The JSON reader has validated the token. Only actual JSON number literals
// enter binary64 conversion. Overflow reaches the semantic validator as infinity.
fn number(raw: &RawValue) -> Option<f64> {
    let token = raw.get();
    if matches!(token.as_bytes().first(), Some(b'-' | b'0'..=b'9')) {
        token.parse().ok()
    } else {
        None
    }
}

fn coordinate(raw: Option<&RawValue>) -> Coordinate {
    match raw {
        None => Coordinate::Missing,
        Some(value) => number(value).map_or(Coordinate::Invalid, Coordinate::Number),
    }
}

fn prepare(input: &[u8]) -> Result<Scene, Value> {
    let invalid = |_| json!({"error": "invalidInput"});
    let req: Request = serde_json::from_slice(input).map_err(invalid)?;
    if req.rows.len() > MAX_ROWS {
        return Err(json!({"error": "tooManyRows"}));
    }
    let plot = req.plot.plot();
    let rows: Vec<Row> = req
        .rows
        .into_iter()
        .map(|r| Row {
            id: r.id,
            x: coordinate(r.x),
            y: coordinate(r.y),
        })
        .collect();
    prepare_scatter(&rows, plot, req.source_revision).map_err(|err| match err {
        Error::DuplicateId(id) => json!({"error": "duplicateId", "id": id}),
        Error::InvalidPlot => json!({"error": "invalidPlot"}),
        Error::InvalidCoordinate { id, field } => {
            json!({"error": "invalidCoordinate", "id": id, "field": field})
        }
    })
}

fn scene_json(s: &Scene) -> Value {
    let rows: Vec<_> = s
        .rows
        .iter()
        .map(|r| json!({"id": r.id, "x": r.x, "y": r.y}))
        .collect();
    json!({
        "version": 1,
        "sourceRevision": s.source_revision,
        "plot": {"width": s.plot.width, "height": s.plot.height},
        "xDomain": s.x_domain,
        "yDomain": s.y_domain,
        "marks": s.marks,
        "omissions": s.omissions,
        "rows": rows,
    })
}

fn svg(s: &Scene) -> String {
    // JSON's shortest round-trip spelling of a finite number is valid SVG.
    let width = json!(s.plot.width);
    let height = json!(s.plot.height);
    let mut output = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" role="img" overflow="hidden" viewBox="0 0 {width} {height}" width="{width}" height="{height}" data-source-revision="{}"><title>Scatterplot</title><desc>{} of {} records have both coordinates. {} omitted.</desc><g fill="#2468ac">"##,
        s.source_revision,
        s.marks.len(),
        s.rows.len(),
        s.omissions.len()
    );
    for &(id, x, y) in &s.marks {
        write!(
            output,
            r#"<circle data-record-id="{id}" cx="{}" cy="{}" r="2.5"/>"#,
            json!(x),
            json!(y)
        )
        .unwrap();
    }
    output.push_str("</g></svg>");
    output
}

fn run() -> Result<(), Value> {
    let mut args = std::env::args().skip(1);
    let mode = args.next();
    if !matches!(mode.as_deref(), Some("scene" | "svg" | "trace")) || args.next().is_some() {
        return Err(
            json!({"error": "usage", "usage": "semiotic4-scatter <scene|svg|trace> < input.json"}),
        );
    }
    let mut input = Vec::new();
    io::stdin()
        .lock()
        .take(MAX_INPUT_BYTES + 1)
        .read_to_end(&mut input)
        .map_err(|_| json!({"error": "readFailed"}))?;
    if input.len() as u64 > MAX_INPUT_BYTES {
        return Err(json!({"error": "inputTooLarge"}));
    }
    let mode = mode.as_deref().unwrap();
    let object::Object(header): object::Object<Header> =
        serde_json::from_slice(&input).map_err(|_| json!({"error":"invalidInput"}))?;
    let output = match header.version {
        1 if mode == "trace" => return Err(json!({"error": "unsupportedMode"})),
        1 => {
            let scene = prepare(&input)?;
            if mode == "svg" {
                svg(&scene).into_bytes()
            } else {
                scene_json(&scene).to_string().into_bytes()
            }
        }
        2 => live::render(&input, mode)?,
        _ => return Err(json!({"error": "unsupportedVersion"})),
    };
    let mut out = io::BufWriter::new(io::stdout().lock());
    out.write_all(&output)
        .map_err(|_| json!({"error":"writeFailed"}))?;
    writeln!(out)
        .and_then(|_| out.flush())
        .map_err(|_| json!({"error": "writeFailed"}))
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(diagnostic) => {
            eprintln!("{diagnostic}");
            ExitCode::FAILURE
        }
    }
}
