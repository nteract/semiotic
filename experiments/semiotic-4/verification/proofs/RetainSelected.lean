import Selection

open Aeneas Aeneas.Std Result

namespace semiotic_retention

theorem Retention.retain_selected_stale (s : Retention) (expected : U32)
    (stale : expected ≠ s.revision) :
    Retention.retain_selected s expected = ok (.Err .StaleRevision, s) := by
  simp [Retention.retain_selected, stale]

theorem Retention.retain_selected_overflow (s : Retention)
    (exhausted : s.revision.val = U32.max) :
    Retention.retain_selected s s.revision = ok (.Err .RevisionOverflow, s) := by
  simp [Retention.retain_selected, revision_exhausted s.revision exhausted, lift,
    core.result.Result.Insts.CoreOpsTry.branch, overflow_residual]

/-- Refine the shipping keep-selection operation to the selected handle's
optional singleton. A successful empty or singleton no-op also advances once. -/
theorem Retention.retain_selected_spec (s : Retention)
    (canCommit : s.revision.val < U32.max) :
    Retention.retain_selected s s.revision ⦃ receipt t =>
      ∃ revision, receipt = .Ok revision ∧ revision.val = s.revision.val + 1 ∧
        t.revision = revision ∧ t.capacity = s.capacity ∧
        t.ids.val = s.selected.toList ∧ t.selected = s.selected ⦄ := by
  obtain ⟨next, checked, hnext⟩ := revision_can_increment s.revision canCommit
  simp [Retention.retain_selected, checked, lift, core.option.Option.ok_or,
    core.result.Result.Insts.CoreOpsTry.branch]
  apply WP.spec_bind (alloc.vec.Vec.resize_spec core.clone.CloneU32 s.ids 0#usize 0#u32 (by rfl))
  rintro empty hresize
  have hempty : empty.val = [] := by simpa [List.resize] using hresize
  cases selected : s.selected with
  | none => simp [hempty, hnext]
  | some id =>
    have room : empty.val.length < Usize.max := by rw [hempty]; scalar_tac
    apply WP.spec_bind (alloc.vec.Vec.push_spec empty id room)
    rintro one hone
    simp [hone, hempty, hnext]

end semiotic_retention
