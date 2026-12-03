//! Every mutable part of event-time ingestion participates in the same checkpoint.
use super::journal_core;

pub(super) trait Journaled {
    type Changes;
    fn begin(&self) -> Self::Changes;
    fn rewind(&mut self, changes: Self::Changes);
}

pub(super) struct StreamState<S, H, I, W> {
    pub(super) scalars: S,
    pub(super) held: H,
    pub(super) held_ids: I,
    pub(super) windows: W,
}

impl<S: Copy, H: Journaled, I: Journaled, W: Journaled> StreamState<S, H, I, W> {
    pub(super) fn checkpoint(&self) -> StreamState<S, H::Changes, I::Changes, W::Changes> {
        StreamState {
            scalars: journal_core::checkpoint(&self.scalars),
            held: self.held.begin(),
            held_ids: self.held_ids.begin(),
            windows: self.windows.begin(),
        }
    }

    pub(super) fn restore(&mut self, undo: StreamState<S, H::Changes, I::Changes, W::Changes>) {
        journal_core::rewind(&mut self.scalars, undo.scalars);
        self.held.rewind(undo.held);
        self.held_ids.rewind(undo.held_ids);
        self.windows.rewind(undo.windows);
    }
}
