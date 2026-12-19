use std::io::{self, Read};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut bytes = Vec::new();
    io::stdin()
        .take(semiotic4_chart_solvers::MAX_INPUT_BYTES as u64 + 1)
        .read_to_end(&mut bytes)?;
    // Report the sentence alone, as this tool always has.
    let scene = semiotic4_chart_solvers::solve(&bytes).map_err(|refused| refused.to_string())?;
    serde_json::to_writer(io::stdout().lock(), &scene)?;
    Ok(())
}
