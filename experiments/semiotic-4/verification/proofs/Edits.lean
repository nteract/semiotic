import Resize
import Selection

open Aeneas Aeneas.Std Result

namespace semiotic_retention

theorem Retention.acknowledge_stale (s : Retention) (expected : U32)
    (stale : expected ≠ s.revision) :
    Retention.acknowledge s expected = ok (.Err .StaleRevision, s) := by
  simp [Retention.acknowledge, stale]

theorem Retention.acknowledge_overflow (s : Retention)
    (exhausted : s.revision.val = U32.max) :
    Retention.acknowledge s s.revision = ok (.Err .RevisionOverflow, s) := by
  simp [Retention.acknowledge, revision_exhausted s.revision exhausted, lift,
    core.result.Result.Insts.CoreOpsTry.branch,
    core.result.Result.Insts.CoreOpsTry_traitFromResidualResult.from_residual,
    core.convert.FromSame.from]

/-- A payload or viewport edit advances the counter and preserves the entire
identity window. This theorem refers only to the retention kernel. -/
theorem Retention.acknowledge_spec (s : Retention)
    (canCommit : s.revision.val < U32.max) :
    ∃ next, next.val = s.revision.val + 1 ∧
      Retention.acknowledge s s.revision = ok (.Ok next, { s with revision := next }) := by
  obtain ⟨next, checked, hnext⟩ := revision_can_increment s.revision canCommit
  exact ⟨next, hnext, by simp [Retention.acknowledge, checked, lift,
    core.result.Result.Insts.CoreOpsTry.branch]⟩

theorem Retention.commit_order_stale (s : Retention) (expected : U32)
    (ids : alloc.vec.Vec U32) (stale : expected ≠ s.revision) :
    Retention.commit_order s expected ids = ok (.Err .StaleRevision, s) := by
  simp [Retention.commit_order, s.acknowledge_stale expected stale,
    core.result.Result.Insts.CoreOpsTry.branch,
    core.result.Result.Insts.CoreOpsTry_traitFromResidualResult.from_residual,
    core.convert.FromSame.from]

theorem Retention.commit_order_overflow (s : Retention) (ids : alloc.vec.Vec U32)
    (exhausted : s.revision.val = U32.max) :
    Retention.commit_order s s.revision ids = ok (.Err .RevisionOverflow, s) := by
  simp [Retention.commit_order, s.acknowledge_overflow exhausted,
    core.result.Result.Insts.CoreOpsTry.branch,
    core.result.Result.Insts.CoreOpsTry_traitFromResidualResult.from_residual,
    core.convert.FromSame.from]

/-- The commit path, after the caller's duplicate-ID gate, keeps precisely
the bounded suffix and the old selection iff its handle remains in that suffix. -/
theorem Retention.commit_order_spec (s : Retention) (ids : alloc.vec.Vec U32)
    (canCommit : s.revision.val < U32.max) :
    Retention.commit_order s s.revision ids ⦃ receipt t =>
      ∃ revision, receipt = .Ok revision ∧ revision.val = s.revision.val + 1 ∧
        t.revision = revision ∧ t.capacity = s.capacity ∧
        t.ids.val = ids.val.drop (ids.val.length - s.capacity.val) ∧
        t.selected = s.selected.filter (fun id => (ids.val.drop (ids.val.length - s.capacity.val)).contains id) ⦄ := by
  obtain ⟨next, hnext, checked⟩ := s.acknowledge_spec canCommit
  simp [Retention.commit_order, checked, core.result.Result.Insts.CoreOpsTry.branch, lift]
  let excess := core.num.Usize.saturating_sub ids.len (UScalar.cast .Usize s.capacity)
  have hex : excess.val = ids.val.length - s.capacity.val := by
    simp [excess, usize_saturating_sub_val]
  let pending := { s with revision := next, ids := ids, selected := none }
  apply WP.spec_bind (Retention.evict_oldest_spec pending excess (by dsimp [pending]; rw [hex]; omega))
  rintro t ⟨hids, hcap, hrev, hsel⟩
  simp only [pending, hex] at hids hcap hrev hsel
  cases sel : s.selected with
  | none => simp [hids, hcap, hrev, hsel, hnext]
  | some id =>
    by_cases present : id ∈ ids.val.drop (ids.val.length - s.capacity.val) <;>
      simp [slice_contains_u32, alloc.vec.Vec.deref, hids, present, hcap, hrev, hsel, hnext, Option.filter]

end semiotic_retention
