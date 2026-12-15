//! The command line and the persistent renderer use the same native sources.
pub use crate::semantic::rect::Output;
use crate::{semantic, Error, Mode, MAX_INPUT_BYTES};
use serde::Deserialize;
use serde_json::value::RawValue;
use std::io::{self, Read, Write};

pub fn serve(input: impl Read, output: impl Write) -> io::Result<()> {
    semiotic_chart_core::service::serve(input, output, MAX_INPUT_BYTES, |bytes| {
        render(bytes, Output::Evidence).unwrap_or_else(|error| {
            serde_json::to_vec(&serde_json::json!({ "error": error })).unwrap()
        })
    })
}

pub fn render(input: &[u8], output: Output) -> Result<Vec<u8>, Error> {
    // Preserve the existing one-pass line/bar parser on the hot path.
    let ordinary = match output {
        Output::Svg => crate::render(input, Mode::Svg),
        Output::Semantics { offset, limit } => semantic::render(input, offset, limit, false),
        Output::Evidence => semantic::render(input, 0, 100, true),
        Output::Scene => return Err("unsupportedMode"),
    };
    if !matches!(ordinary, Err("invalidInput")) {
        return ordinary;
    }
    #[derive(Deserialize)]
    struct Route<'a> {
        chart: Option<String>,
        #[serde(borrow)]
        view: Option<&'a RawValue>,
    }
    let route: Route = serde_json::from_slice(input).map_err(|_| "invalidInput")?;
    match (route.chart.as_deref(), route.view) {
        (Some("connected-scatterplot"), None) => semantic::connected(input, output),
        // A geographic camera is also named "view". A chart field
        // disambiguates it from the rectangle source/view envelope.
        (Some(name), _) => crate::solver::render(name, input, output),
        (None, Some(_)) => semantic::rect::render(input, output).map_err(|e| e.error),
        _ => ordinary,
    }
}
