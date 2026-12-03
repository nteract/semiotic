//! Commit points shared by chart renderers and retained layout owners.
/// Append a complete encoded chunk within the logical output budget.
/// An over-budget write leaves the prefix available to the caller.
pub fn append_chunk(output: &mut Vec<u8>, chunk: &[u8], limit: usize) -> bool {
    if chunk.len() > limit.saturating_sub(output.len()) {
        return false;
    }
    output.extend_from_slice(chunk);
    true
}

/// Staging borrows the installed owner. Install the replacement only after its
/// report is ready, so an error during preparation preserves the old owner.
pub fn publish<S, Report, E>(
    current: &mut Option<S>,
    stage: impl FnOnce(&Option<S>) -> Result<(S, Report), E>,
) -> Result<Report, E> {
    match stage(current) {
        Ok((next, report)) => {
            *current = Some(next);
            Ok(report)
        }
        Err(error) => Err(error),
    }
}
