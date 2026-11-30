import Lifecycle

open Aeneas Aeneas.Std Result

namespace semiotic_retention

/-- Every admitted selection, including deselection and a repeat of the
current selection, commits one revision. The remaining state is preserved. -/
theorem Retention.select_spec (s : Retention) (requested : Option U32)
    (live : ∀ id, requested = some id → id ∈ s.ids.val)
    (canCommit : s.revision.val < U32.max) :
    ∃ next, next.val = s.revision.val + 1 ∧
      Retention.step s s.revision (.Select requested) =
        ok (.Ok next, { s with revision := next, selected := requested }) := by
  obtain ⟨next, checked, hnext⟩ := revision_can_increment s.revision canCommit
  refine ⟨next, hnext, ?_⟩
  cases requested with
  | none =>
    simp [Retention.step, checked, lift, core.result.Result.Insts.CoreOpsTry.branch]
  | some id =>
    have present := live id rfl
    simp [Retention.step, slice_contains_u32, alloc.vec.Vec.deref, present,
      checked, lift, core.result.Result.Insts.CoreOpsTry.branch]

private theorem revision_exhausted (r : U32) (exhausted : r.val = U32.max) :
    U32.checked_add r 1#u32 = none := by
  have inc := U32.checked_add_bv_spec r 1#u32
  cases eq : U32.checked_add r 1#u32 with
  | none => rfl
  | some val =>
    rw [eq] at inc
    have bound : r.val + 1 ≤ U32.max := by simpa using inc.1
    omega

private theorem overflow_residual :
    core.result.Result.Insts.CoreOpsTry_traitFromResidualResult.from_residual U32
        (core.convert.FromSame Rejection) (.Err Rejection.RevisionOverflow) =
      ok (.Err Rejection.RevisionOverflow) := by
  simp [core.result.Result.Insts.CoreOpsTry_traitFromResidualResult.from_residual,
    core.convert.FromSame.from]

/-- With the expected revision and successful operation-specific admission,
an exhausted counter rejects every command and preserves the complete state. -/
theorem Retention.overflow_preserves_state (s : Retention) (cmd : Command)
    (exhausted : s.revision.val = U32.max)
    (admitted : match cmd with
      | .Append id => id ∉ s.ids.val
      | .Resize capacity => capacity ≠ 0#u32
      | .Select none => True
      | .Select (some id) => id ∈ s.ids.val) :
    Retention.step s s.revision cmd = ok (.Err .RevisionOverflow, s) := by
  have overflow := revision_exhausted s.revision exhausted
  cases cmd with
  | Append id =>
    simp [Retention.step, slice_contains_u32, alloc.vec.Vec.deref, admitted, overflow,
      lift, core.result.Result.Insts.CoreOpsTry.branch, overflow_residual]
  | Select selected =>
    cases selected with
    | none =>
      simp [Retention.step, overflow, lift, core.result.Result.Insts.CoreOpsTry.branch, overflow_residual]
    | some id =>
      simp [Retention.step, slice_contains_u32, alloc.vec.Vec.deref, admitted, overflow,
        lift, core.result.Result.Insts.CoreOpsTry.branch, overflow_residual]
  | Resize capacity =>
    unfold Retention.step
    rw [ite_eq_right (by simp)]
    dsimp only
    split
    · contradiction
    · simp [overflow, lift, core.result.Result.Insts.CoreOpsTry.branch, overflow_residual]

end semiotic_retention
