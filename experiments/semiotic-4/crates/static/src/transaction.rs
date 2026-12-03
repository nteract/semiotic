//! One decision point for every in-place feed push, flush and clear.
pub(crate) trait ReversiblePush<Command, Mode> {
    type Journal;
    type Output;
    type Evidence;
    type Error;

    /// Return the undo record even when staging fails partway through the input.
    fn stage(&mut self, command: Command) -> (Result<(), Self::Error>, Self::Journal);
    fn prepare(&self, mode: Mode) -> Result<(Self::Output, Self::Evidence), Self::Error>;
    fn restore(&mut self, journal: Self::Journal);
}

pub(crate) fn transact<State, Command, Mode>(
    state: &mut State,
    evidence: &mut State::Evidence,
    command: Command,
    mode: Mode,
) -> Result<State::Output, State::Error>
where
    State: ReversiblePush<Command, Mode>,
{
    let (staged, journal) = state.stage(command);
    let result = match staged {
        Ok(()) => state.prepare(mode),
        Err(error) => Err(error),
    };
    match result {
        Ok((output, next_evidence)) => {
            *evidence = next_evidence;
            Ok(output)
        }
        Err(error) => {
            state.restore(journal);
            Err(error)
        }
    }
}
