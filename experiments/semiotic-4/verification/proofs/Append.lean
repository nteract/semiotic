import Lifecycle

open Aeneas Aeneas.Std Result

namespace semiotic_retention

/-- Appending a fresh identity to a bounded window yields the capacity-bounded
suffix of the previous records followed by that identity. The acknowledgement
contains the new revision, and eviction clears exactly the affected selection. -/
theorem Retention.append_spec (s : Retention) (id : U32)
    (positive : 0 < s.capacity.val) (bounded : s.ids.val.length ≤ s.capacity.val)
    (fresh : id ∉ s.ids.val) (canCommit : s.revision.val < U32.max) :
    Retention.step s s.revision (.Append id) ⦃ receipt t =>
      ∃ revision, receipt = .Ok revision ∧ revision.val = s.revision.val + 1 ∧
        t.revision = revision ∧ t.capacity = s.capacity ∧
        t.ids.val = (s.ids.val ++ [id]).drop (s.ids.val.length + 1 - s.capacity.val) ∧
        t.selected = s.selected.filter
          (fun x => !(s.ids.val.take (s.ids.val.length + 1 - s.capacity.val)).contains x) ⦄ := by
  obtain ⟨next, hsum, hnext⟩ := revision_can_increment s.revision canCommit
  unfold Retention.step
  rw [ite_eq_right (by simp)]
  dsimp only
  rw [slice_contains_u32]
  simp [alloc.vec.Vec.deref, fresh, hsum, lift, core.option.Option.ok_or, core.result.Result.Insts.CoreOpsTry.branch]
  let excess := s.ids.val.length + 1 - s.capacity.val
  have room :
      (if s.ids.len = UScalar.cast .Usize s.capacity then s.evict_oldest 1#usize else ok s) ⦃ u =>
        u.ids.val = s.ids.val.drop excess ∧ u.capacity = s.capacity ∧
          u.selected = s.selected.filter (fun x => !(s.ids.val.take excess).contains x) ⦄ := by
    split
    · rename_i hfull
      have eq : s.ids.val.length = s.capacity.val := by
        simpa using congrArg UScalar.val hfull
      have hone : excess = 1 := by dsimp [excess]; omega
      apply WP.spec_mono (Retention.evict_oldest_spec s 1#usize (by simp [eq]; omega))
      rintro u ⟨hids, hcap, _, hsel⟩
      exact ⟨by simpa [hone] using hids, hcap, by simpa [hone] using hsel⟩
    · rename_i hfree
      have ne : s.ids.val.length ≠ s.capacity.val := by
        intro heq
        apply hfree
        apply UScalar.eq_of_val_eq
        simpa using heq
      have hzero : excess = 0 := by dsimp [excess]; omega
      cases heq : s.selected <;> simp [hzero, heq, Option.filter]
  apply WP.spec_bind room
  rintro u ⟨hids, hcap, hsel⟩
  have capBound : s.capacity.val ≤ Usize.max := by
    scalar_tac
  have space : u.ids.val.length < Usize.max := by
    rw [hids, List.length_drop]
    dsimp [excess]
    omega
  apply WP.spec_bind (alloc.vec.Vec.push_spec u.ids id space)
  rintro out hout
  simp only [WP.spec_ok, WP.uncurry'_pair]
  refine ⟨trivial, hnext, hcap, ?_, by simpa [excess] using hsel⟩
  rw [hout, hids, List.drop_append_of_le_length (by omega)]

end semiotic_retention
