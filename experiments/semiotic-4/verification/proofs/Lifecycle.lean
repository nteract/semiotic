import Eviction

open Aeneas Aeneas.Std

namespace semiotic_retention

/-- A zero-capacity chart cannot acquire a live state. -/
theorem initialize_zero :
    Retention.new 0#u32 = .ok (.Err .InvalidCapacity) := by
  simp [Retention.new]

/-- Every positive capacity starts with an empty window and no selected identity. -/
theorem initialize_positive (capacity : U32) (h : capacity ≠ 0#u32) :
    ∃ state, Retention.new capacity = .ok (.Ok state) ∧
      state.capacity = capacity ∧ state.revision.val = 0 ∧
      state.ids.val = [] ∧ state.selected = none := by
  simp [Retention.new, h, alloc.vec.Vec.new]

/-- The revision check precedes every command, including otherwise invalid ones. -/
theorem stale_preserves_state (state : Retention) (expected : U32)
    (cmd : Command) (stale : expected ≠ state.revision) :
    Retention.step state expected cmd = .ok (.Err .StaleRevision, state) := by
  simp [Retention.step, stale]

/-- Invalid capacity is rejected before the revision overflow check. -/
theorem resize_zero_preserves_state (s : Retention) :
    Retention.step s s.revision (.Resize 0#u32) = .ok (.Err .InvalidCapacity, s) := by
  simp [Retention.step]
  rfl

/-- A full window still rejects a duplicate before evicting any record. -/
theorem duplicate_preserves_state (s : Retention) (id : U32) (present : id ∈ s.ids.val) :
    Retention.step s s.revision (.Append id) = .ok (.Err .DuplicateId, s) := by
  simp [Retention.step, slice_contains_u32, alloc.vec.Vec.deref, present]

/-- Selecting an unknown ID cannot change an existing selection. -/
theorem missing_selection_preserves_state (s : Retention) (id : U32) (missing : id ∉ s.ids.val) :
    Retention.step s s.revision (.Select (some id)) = .ok (.Err .MissingId, s) := by
  simp [Retention.step, slice_contains_u32, alloc.vec.Vec.deref, missing]

theorem revision_can_increment (r : U32) (h : r.val < U32.max) :
    ∃ next, U32.checked_add r 1#u32 = some next ∧ next.val = r.val + 1 := by
  have inc := U32.checked_add_bv_spec r 1#u32
  cases eq : U32.checked_add r 1#u32 with
  | some next =>
    rw [eq] at inc
    exact ⟨next, rfl, by simpa using inc.2.1⟩
  | none =>
    simp [eq] at inc
    omega

end semiotic_retention
