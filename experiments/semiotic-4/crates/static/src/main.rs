#![forbid(unsafe_code)]

use semiotic4_static::service;

use semiotic4_static::{
    annotation_placement, render, semantic_frames, Error, Mode, MAX_INPUT_BYTES,
};
use std::io::{self, Read, Write};
use std::process::ExitCode;

/// `input` keeps the request a refused render read, for its explanation.
fn run(input: &mut Vec<u8>) -> Result<(), Error> {
    let mut args = std::env::args().skip(1);
    let command = args.next();
    if command.as_deref() == Some("serve") && args.len() == 0 {
        return service::serve(io::stdin().lock(), io::stdout().lock())
            .map_err(|_| "invalidTransport");
    }
    let paging = if command.as_deref() == Some("semantics") {
        let offset = args
            .next()
            .map(|s| s.parse().map_err(|_| "invalidPageOffset"))
            .transpose()?
            .unwrap_or(0);
        let limit = args
            .next()
            .map(|s| s.parse().map_err(|_| "invalidPageSize"))
            .transpose()?
            .unwrap_or(100);
        Some((offset, limit))
    } else {
        None
    };
    let mode = match (command.as_deref(), args.next()) {
        (Some("axis-labels"), None) => Some(Mode::AxisLabels),
        (Some("scene"), None) => Some(Mode::Scene),
        (Some("svg"), None) => Some(Mode::Svg),
        (Some("frame"), None) => Some(Mode::Frame),
        (
            Some("bin-trace" | "frames" | "annotation-placement" | "evidence" | "semantics"),
            None,
        ) => None,
        _ => return Err("usage"),
    };
    io::stdin()
        .lock()
        .take(mode.map_or(MAX_INPUT_BYTES, Mode::input_limit) as u64 + 1)
        .read_to_end(input)
        .map_err(|_| "readFailed")?;
    let result = match (mode, paging) {
        (Some(Mode::Svg), _) => service::render(input, service::Output::Svg)?,
        (Some(mode), _) => render(input, mode)?,
        (None, Some((offset, limit))) => {
            service::render(input, service::Output::Semantics { offset, limit })?
        }
        #[cfg(not(target_arch = "wasm32"))]
        (None, None) if command.as_deref() == Some("bin-trace") => {
            semiotic4_static::count::bin_dashboard(input)?
        }
        (None, None) if command.as_deref() == Some("evidence") => {
            service::render(input, service::Output::Evidence)?
        }
        (None, None) if command.as_deref() == Some("annotation-placement") => {
            annotation_placement::solve_json(input)?
        }
        (None, None) => serde_json::to_vec(&semantic_frames(input)?).map_err(|_| "writeFailed")?,
    };
    let mut out = io::BufWriter::new(io::stdout().lock());
    out.write_all(&result)
        .and_then(|_| writeln!(out))
        .and_then(|_| out.flush())
        .map_err(|_| "writeFailed")
}

/// `theme` resolves a theme and style rules without a chart to draw.
fn theme() -> ExitCode {
    let mut input = Vec::new();
    if io::stdin()
        .lock()
        .take(MAX_INPUT_BYTES as u64 + 1)
        .read_to_end(&mut input)
        .is_err()
    {
        eprintln!("{}", serde_json::json!({ "error": "readFailed" }));
        return ExitCode::FAILURE;
    }
    match semiotic4_static::resolve_theme(&input) {
        Ok(output) => {
            println!("{}", String::from_utf8_lossy(&output));
            ExitCode::SUCCESS
        }
        Err(refusal) => {
            eprintln!("{}", String::from_utf8_lossy(&refusal));
            ExitCode::FAILURE
        }
    }
}

/// `rect svg|scene|evidence|semantics [offset] [limit]` runs a histogram, a heatmap
/// or a waterfall owner on stdin's job and prints what its rect presentation
/// draws: the scene a browser host receives, the same marks as one SVG, or a
/// reader's page of them.
fn rect(mut args: impl Iterator<Item = String>) -> ExitCode {
    use semiotic4_static::semantic::rect::{render, Output, Refusal, MAX_INPUT_BYTES};
    let mut job = || -> Result<Vec<u8>, Refusal> {
        let output = match args.next().as_deref() {
            Some("svg") => Output::Svg,
            Some("scene") => Output::Scene,
            Some("evidence") => Output::Evidence,
            Some("semantics") => {
                let mut page = |refusal: Error, default: usize| {
                    args.next()
                        .map_or(Ok(default), |text| text.parse().map_err(|_| refusal))
                };
                Output::Semantics {
                    offset: page("invalidPageOffset", 0)?,
                    limit: page("invalidPageSize", 100)?,
                }
            }
            _ => return Err("usage".into()),
        };
        if args.next().is_some() {
            return Err("usage".into());
        }
        let mut input = Vec::new();
        io::stdin()
            .lock()
            .take(MAX_INPUT_BYTES as u64 + 1)
            .read_to_end(&mut input)
            .map_err(|_| "readFailed")?;
        render(&input, output)
    };
    match job() {
        Ok(output) => {
            println!("{}", String::from_utf8_lossy(&output));
            ExitCode::SUCCESS
        }
        // A refused theme or rule says where and why.
        Err(refusal) => {
            eprintln!("{}", String::from_utf8_lossy(&refusal.to_json()));
            ExitCode::FAILURE
        }
    }
}

fn main() -> ExitCode {
    if std::env::args().skip(1).eq(["theme".to_owned()]) {
        return theme();
    }
    let mut args = std::env::args().skip(1);
    if args.next().as_deref() == Some("rect") {
        return rect(args);
    }
    let mut input = Vec::new();
    match run(&mut input) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            // A refused theme, rule or intent also says where and why.
            let explained = matches!(
                error,
                "invalidTheme" | "invalidStyleRules" | "invalidIntent"
            )
            .then(|| semiotic4_static::appearance_refusal(&input))
            .flatten();
            match explained {
                Some(refusal) => eprintln!("{}", String::from_utf8_lossy(&refusal)),
                None => eprintln!("{}", serde_json::json!({ "error": error })),
            }
            ExitCode::FAILURE
        }
    }
}
