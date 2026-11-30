// Drive the original and mutated kernels through their public revisioned API.
use semiotic_retention::{Command, Retention};

fn main() {
    let mut state = Retention::new(5).unwrap();
    for id in [11, 29, 7, 14, 3] {
        state.step(state.revision(), Command::Append(id)).unwrap();
    }
    state
        .step(state.revision(), Command::Select(Some(7)))
        .unwrap();
    let receipt = state.step(state.revision(), Command::Resize(3)).unwrap();
    println!(
        "ids={:?} selected={:?} revision={} receipt={}",
        state.ids(), state.selected(), state.revision(), receipt
    );
}
