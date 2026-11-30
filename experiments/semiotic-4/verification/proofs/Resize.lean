import Lifecycle

open Aeneas Aeneas.Std Result

namespace semiotic_retention

private theorem usize_saturating_sub_val (x y : Usize) :
    (core.num.Usize.saturating_sub x y).val = x.val - y.val := by
  have h : x.bv.toNat < 2 ^ UScalarTy.Usize.numBits := x.bv.isLt
  simp only [core.num.Usize.saturating_sub, UScalar.saturating_sub, Nat.zero_max,
    UScalar.val, BitVec.toNat_ofNat, Nat.mod_eq_of_lt (by omega : x.bv.toNat - y.bv.toNat < 2 ^ UScalarTy.Usize.numBits)]

/-- Shrinking discards the oldest excess IDs and reconciles selection. Growth
and same-capacity commits keep the complete sequence. Every success acknowledges
the new revision and records the requested capacity. -/
theorem Retention.resize_spec (s : Retention) (capacity : U32)
    (positive : capacity ≠ 0#u32) (canCommit : s.revision.val < U32.max) :
    Retention.step s s.revision (.Resize capacity) ⦃ receipt t =>
      ∃ revision, receipt = .Ok revision ∧ revision.val = s.revision.val + 1 ∧
        t.revision = revision ∧ t.capacity = capacity ∧
        t.ids.val = s.ids.val.drop (s.ids.val.length - capacity.val) ∧
        t.selected = s.selected.filter
          (fun id => !(s.ids.val.take (s.ids.val.length - capacity.val)).contains id) ⦄ := by
  obtain ⟨next, heq, hnext⟩ := revision_can_increment s.revision canCommit
  unfold Retention.step
  rw [ite_eq_right (by simp)]
  dsimp only
  split
  · contradiction
  · simp [heq, lift, core.result.Result.Insts.CoreOpsTry.branch]
    let excess := core.num.Usize.saturating_sub s.ids.len (UScalar.cast .Usize capacity)
    have hex : excess.val = s.ids.val.length - capacity.val := by
      simp [excess, usize_saturating_sub_val]
    apply WP.spec_bind (Retention.evict_oldest_spec s excess (by rw [hex]; omega))
    rintro t ⟨hids, _, _, hselection⟩
    simp only [WP.spec_ok, WP.uncurry'_pair]
    exact ⟨trivial, hnext, trivial, by simpa only [hex] using hids, by simpa [hex] using hselection⟩

end semiotic_retention
