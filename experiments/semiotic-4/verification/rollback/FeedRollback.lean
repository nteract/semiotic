import RowWindowSpec
import JournalSpec
import FieldSpec
import TransactionSpec

open Aeneas.Std Result
open fields.stream_state

namespace FeedRollback

abbrev Table (K V : Type) := K → Option V
abbrev Entries (K V : Type) := List (K × Option V)

/-- A journal may enumerate its original entries in any order. All writes are
calls to the extracted sparse Rust implementation, including repeated keys. -/
def Logged {K V : Type} [DecidableEq K] (before after : Table K V) (entries : Entries K V) : Prop :=
  let model := StreamJournal.lookupStorage K V
  ∃ edits saved, StreamJournal.writes model edits before (fun _ => none) = ok (after, saved) ∧
    ∀ k v, (k, v) ∈ entries ↔ saved k = some v

def field (K V : Type) [DecidableEq K] : Journaled (Table K V) (Entries K V) where
  begin := fun _ => ok []
  rewind := line_journal.journal_core.restore (StreamJournal.lookupStorage K V).table
    (StreamJournal.lookupStorage K V).entries

theorem logged_inverse {K V : Type} [DecidableEq K] (before after : Table K V)
    (j : Entries K V) (logged : Logged before after j) : (field K V).rewind after j = ok before := by
  obtain ⟨edits, saved, staged, iter⟩ := logged
  let m := StreamJournal.lookupStorage K V
  have values := staged
  rw [StreamJournal.writes_exact] at values
  have values' : edits.foldl (StreamJournal.applyEdit m) (before, fun _ => none) = (after, saved) := by
    simpa [m] using values
  obtain ⟨restored, run, same⟩ := StreamJournal.rollback_history m before (fun _ => none) edits j
    (fun _ => rfl) (by rw [values']; exact iter)
  have restores : restored = before := funext same
  simpa [staged, restores, field, m] using run

structure Types where
  Row : Type
  Scalars : Type
  HeldKey : Type
  Id : Type
  Window : Type
  Stats : Type

abbrev Stream (t : Types) := StreamState t.Scalars (Table t.HeldKey t.Row) (Table t.Id Unit) (Table t.Window t.Stats)
abbrev StreamLog (t : Types) := StreamState t.Scalars (Entries t.HeldKey t.Row) (Entries t.Id Unit) (Entries t.Window t.Stats)
abbrev State (t : Types) := row_window.V t.Row × Stream t
abbrev RowLog (t : Types) := Option (row_window.V t.Row × Usize)

inductive Journal (t : Types) where
  | batch (rows : RowLog t) (stream : StreamLog t)
  | clear (original : State t)

variable {t : Types} {B : Type}
variable (ops : row_window.RowEdits B t.Row) (copy : core.marker.Copy t.Scalars)

/-- These are the three row edit forms used by stage_batch: untouched, ordinary
append/eviction, and complete replacement by aggregated rows. -/
inductive RowChange (ops : row_window.RowEdits B t.Row) (before : row_window.V t.Row) :
    row_window.V t.Row → RowLog t → Prop where
  | untouched : RowChange ops before before none
  | appended {batch candidate front : row_window.V t.Row} {cap : Option Usize} {n : Usize}
      (staged : row_window.append ops before batch cap = ok (some (front,n), candidate)) :
      RowChange ops before candidate (some (front,n))
  | replaced (candidate : row_window.V t.Row) : RowChange ops before candidate (some (before,0#usize))

def restoreRows (candidate : row_window.V t.Row) : RowLog t → Result (row_window.V t.Row)
  | none => ok candidate
  | some (front, n) => row_window.restore ops candidate front n

private theorem rows_inverse (bulk : row_window.BulkEdits ops) {before candidate j}
    (h : RowChange ops before candidate j) : restoreRows ops candidate j = ok before := by
  cases h with
  | untouched => rfl
  | appended staged => exact row_window.stage_undo_inverse bulk _ _ _ _ _ _ staged
  | replaced candidate => exact row_window.restore_replacement bulk _ _

variable [DecidableEq t.HeldKey] [DecidableEq t.Id] [DecidableEq t.Window]

/-- A precise staged-write obligation on the Rust adapter, expressed only in
terms of what it edited and saved. It does not assume rollback succeeds. -/
def Recorded (before candidate : State t) : Journal t → Prop
  | .clear saved => saved = before
  | .batch r j => RowChange ops before.1 candidate.1 r ∧ j.scalars = before.2.scalars ∧
      Logged before.2.held candidate.2.held j.held ∧
      Logged before.2.held_ids candidate.2.held_ids j.held_ids ∧
      Logged before.2.windows candidate.2.windows j.windows

def restore (candidate : State t) : Journal t → Result (State t)
  | .clear saved => ok saved
  | .batch r j => do
    let stream ← StreamState.restore copy (field t.HeldKey t.Row) (field t.Id Unit) (field t.Window t.Stats) candidate.2 j
    let rows ← restoreRows ops candidate.1 r
    ok (rows, stream)

theorem complete_inverse (bulk : row_window.BulkEdits ops) (before candidate : State t) (j : Journal t)
    (tracked : Recorded ops before candidate j) : restore ops copy candidate j = ok before := by
  cases j with
  | clear saved => simp [Recorded] at tracked; simp [restore, tracked]
  | batch rows log =>
    obtain ⟨hr, hs, hh, hi, hw⟩ := tracked
    have fields := StreamFields.restore_fields copy (field t.HeldKey t.Row) (field t.Id Unit) (field t.Window t.Stats)
      candidate.2 log before.2.held before.2.held_ids before.2.windows
      (logged_inverse _ _ _ hh) (logged_inverse _ _ _ hi) (logged_inverse _ _ _ hw)
    simp [restore, fields, rows_inverse ops bulk hr, hs]

variable {Cmd Mode Out Evidence Err : Type}
variable (p : transaction.Engine (State t) Cmd Mode (Journal t) Out Evidence Err)

/-- Every normally returning stage, including one that encounters an error
partway through the batch, reports edits of the supported kinds. -/
def Tracks : Prop :=
  ∀ s c status j next, p.stage s c = ok ((status,j),next) → Recorded ops s next j

/-- Any mix of successes, errors, flushes and clears produces exactly the
same sequence of receipts, final data and evidence as logical snapshots.
Premises describe concrete storage and staging integration, never the
conclusion that a failed push restored state. -/
theorem feed_history (bulk : row_window.BulkEdits ops) (tracks : Tracks ops p)
    (dispatch : p.restore = restore ops copy) (s : State t) (e : Evidence) (history : List (Cmd × Mode)) :
    transaction.run (transaction.transact p) s e history = transaction.run (transaction.snapshotStep p) s e history := by
  apply transaction.history_refines_snapshots
  intro before c status j next staged
  rw [dispatch]
  exact complete_inverse ops copy bulk before next j (tracks _ _ _ _ _ staged)

/-- Deleting one rejected call leaves even an arbitrary subsequent retry/flush
history indistinguishable, including every future returned frame and error. -/
theorem feed_retry (bulk : row_window.BulkEdits ops) (tracks : Tracks ops p)
    (dispatch : p.restore = restore ops copy) (s after : State t) (d next : Evidence)
    (c : Cmd) (m : Mode) (e : Err) (failed : transaction.transact p s d c m = ok (.Err e, after, next))
    (future : List (Cmd × Mode)) :
    after = s ∧ next = d ∧ transaction.run (transaction.transact p) after next future =
      transaction.run (transaction.transact p) s d future := by
  apply transaction.retry_transparent p _ s after d next c m e failed future
  intro before cmd status journal candidate staged
  rw [dispatch]
  exact complete_inverse ops copy bulk before candidate journal (tracks _ _ _ _ _ staged)

end FeedRollback
