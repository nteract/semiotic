import RowWindow

open Aeneas Aeneas.Std Result

namespace row_window

abbrev V (T : Type) := alloc.vec.Vec T

/-- Sequence contracts of the four bulk Vec edits in the Rust implementation.
The conditions state when each operation is defined and the result fits in usize. -/
structure BulkEdits {E T : Type} (ops : RowEdits E T) : Prop where
  removePrefix (v : V T) (n : Usize) (h : n.val ≤ v.val.length) :
    ops.remove_prefix v n ⦃ removed rest =>
      removed.val = v.val.take n.val ∧ rest.val = v.val.drop n.val ⦄
  extendTail (v b : V T) (n : Usize) (h : n.val ≤ b.val.length)
      (fits : v.val.length + (b.val.length - n.val) ≤ Usize.max) :
    ops.extend_tail v b n ⦃ out => out.val = v.val ++ b.val.drop n.val ⦄
  truncate (v : V T) (n : Usize) :
    ops.truncate v n ⦃ out => out.val = v.val.take n.val ⦄
  prepend (v front : V T) (fits : front.val.length + v.val.length ≤ Usize.max) :
    ops.prepend v front ⦃ out => out.val = front.val ++ v.val ⦄

private theorem sub_val (x y : Usize) :
    (core.num.Usize.saturating_sub x y).val = x.val - y.val := by
  have h : x.bv.toNat < 2 ^ UScalarTy.Usize.numBits := x.bv.isLt
  simp only [core.num.Usize.saturating_sub, UScalar.saturating_sub, Nat.zero_max,
    UScalar.val, BitVec.toNat_ofNat, Nat.mod_eq_of_lt
      (by omega : x.bv.toNat - y.bv.toNat < 2 ^ UScalarTy.Usize.numBits)]

/-- Successful stage: eviction journal, survivor count and ordered candidate. -/
def Staged {T : Type} (old batch : List T) (evict skip : Nat)
    (receipt : Option (V T × Usize)) (candidate : V T) : Prop :=
  ∃ front n, receipt = some (front, n) ∧
    front.val = old.take evict ∧ n.val = (old.drop evict).length ∧
    candidate.val = old.drop evict ++ batch.drop skip

private theorem stage_at {E T : Type} {ops : RowEdits E T} (bulk : BulkEdits ops)
    (old batch : V T) (evict skip : Usize)
    (e : evict.val ≤ old.val.length) (s : skip.val ≤ batch.val.length)
    (fits : (old.val.length - evict.val) + (batch.val.length - skip.val) ≤ Usize.max) :
    (do let (front, rest) ← ops.remove_prefix old evict
        let after ← ops.extend_tail rest batch skip
        ok (some (front, rest.len), after))
      ⦃ receipt candidate => Staged old.val batch.val evict.val skip.val receipt candidate ⦄ := by
  apply WP.spec_bind (bulk.removePrefix old evict e)
  rintro ⟨front, rest⟩ ⟨front_eq, rest_eq⟩
  apply WP.spec_bind (bulk.extendTail rest batch skip s (by simpa [rest_eq] using fits))
  intro after after_eq
  exact (WP.spec_ok _).mpr ⟨front, rest.len, rfl, front_eq, by simp [rest_eq], by simp [after_eq, rest_eq]⟩

private def evictions (n m cap : Nat) := n - (cap - m)
private def skipped (m cap : Nat) := m - cap

/-- On a capped feed the most recent rows take priority for all capacities
and all incoming batch sizes, even if old and incoming lengths cannot be added in usize. -/
theorem bounded_append {E T : Type} {ops : RowEdits E T} (bulk : BulkEdits ops)
    (old batch : V T) (cap : Usize) :
    append ops old batch (some cap) ⦃ receipt candidate =>
      Staged old.val batch.val (evictions old.val.length batch.val.length cap.val)
        (skipped batch.val.length cap.val) receipt candidate ∧
      candidate.val = (old.val ++ batch.val).drop (old.val.length + batch.val.length - cap.val) ∧
      candidate.val.length ≤ cap.val ⦄ := by
  let e := core.num.Usize.saturating_sub old.len (core.num.Usize.saturating_sub cap batch.len)
  let s := core.num.Usize.saturating_sub batch.len cap
  have he : e.val = evictions old.val.length batch.val.length cap.val := by simp [e, sub_val, evictions]
  have hs : s.val = skipped batch.val.length cap.val := by simp [s, sub_val, skipped]
  have capped : old.val.length - e.val + (batch.val.length - s.val) ≤ cap.val := by
    rw [he, hs]; unfold evictions skipped; omega
  have hc : cap.val ≤ Usize.max := by scalar_tac
  have core := stage_at bulk old batch e s (by rw [he]; exact Nat.sub_le ..)
    (by rw [hs]; exact Nat.sub_le ..) (le_trans capped hc)
  simp only [append, lift, bind_ok]
  apply WP.spec_mono core
  rintro ⟨receipt, candidate⟩ staged
  have stored := staged
  rcases stored with ⟨_, _, _, _, _, after⟩
  refine ⟨by simpa [he, hs] using staged, ?_, by simpa [after] using capped⟩
  rw [after, List.drop_append]
  congr 1
  · by_cases h : batch.val.length ≤ cap.val
    · have : e.val = old.val.length + batch.val.length - cap.val := by rw [he]; unfold evictions; omega
      rw [this]
    · have a : e.val = old.val.length := by rw [he]; unfold evictions; omega
      simp [a, List.drop_eq_nil_of_le (by omega : old.val.length ≤ old.val.length + batch.val.length - cap.val)]
  · congr 1
    rw [hs]; unfold skipped; omega

/-- The unbounded-policy row limit admits an exact fit and rejects oversize
before making any edit. A rejected push returns the original vector. -/
theorem uncapped_append {E T : Type} {ops : RowEdits E T} (bulk : BulkEdits ops) (old batch : V T) :
    append ops old batch none ⦃ receipt candidate =>
      if old.val.length + batch.val.length ≤ 50000
      then Staged old.val batch.val 0 0 receipt candidate
      else receipt = none ∧ candidate = old ⦄ := by
  have h50 : (50000#usize).val = 50000 := by scalar_tac
  have h0 : (0#usize).val = 0 := by scalar_tac
  have room : (core.num.Usize.saturating_sub 50000#usize old.len).val = 50000 - old.val.length := by simp [sub_val, h50]
  simp only [append, lift, bind_ok]
  split
  next full =>
    have f : 50000 < old.val.length := by change (50000#usize).val < old.len.val at full; simpa [h50] using full
    simp [show ¬ old.val.length + batch.val.length ≤ 50000 by omega]
  next fitsOld =>
    have f : old.val.length ≤ 50000 := by change ¬ (50000#usize).val < old.len.val at fitsOld; simpa [h50] using fitsOld
    split
    next full =>
      change (core.num.Usize.saturating_sub 50000#usize old.len).val < batch.len.val at full
      have gt : 50000 - old.val.length < batch.val.length := by simpa [room] using full
      simp [show ¬ old.val.length + batch.val.length ≤ 50000 by omega]
    next h =>
      change ¬ (core.num.Usize.saturating_sub 50000#usize old.len).val < batch.len.val at h
      have le : batch.val.length ≤ 50000 - old.val.length := by simpa [room] using h
      have total : old.val.length + batch.val.length ≤ 50000 := by omega
      have m : 50000 ≤ Usize.max := by scalar_tac
      simpa [h0, total] using stage_at bulk old batch 0#usize 0#usize (by simp) (by simp)
        (by simp [h0]; omega)

private theorem exact_result {A : Type} {r : Result A} {a : A} (h : r ⦃ value => value = a ⦄) :
    r = ok a := by
  cases r with
  | ret v => obtain rfl := (WP.spec_ok v).mp h; rfl
  | vis e k => exact False.elim ((WP.spec_vis e k).mp h)
  | div => exact False.elim (WP.spec_div.mp h)

/-- The extracted undo applies the journal in this exact order. -/
theorem restore_contract {E T : Type} {ops : RowEdits E T} (bulk : BulkEdits ops)
    (candidate before : V T) (n : Usize)
    (fits : before.val.length + (candidate.val.take n.val).length ≤ Usize.max) :
    restore ops candidate before n ⦃ restored => restored.val = before.val ++ candidate.val.take n.val ⦄ := by
  unfold restore
  apply WP.spec_bind (bulk.truncate candidate n)
  intro retained er
  apply WP.spec_mono (bulk.prepend retained before (by simpa [er] using fits))
  intro after eq
  simp [eq, er]

/-- Every successful staging journal restores the exact prior typed vector. -/
theorem restore_staged {E T : Type} {ops : RowEdits E T} (bulk : BulkEdits ops)
    (old batch candidate front : V T) (evict skip : Nat) (n : Usize)
    (journal : Staged old.val batch.val evict skip (some (front, n)) candidate) :
    restore ops candidate front n ⦃ restored => restored = old ⦄ := by
  obtain ⟨p, k, pair, earlier, survivors, after⟩ := journal
  cases pair
  have original : front.val ++ candidate.val.take n.val = old.val := by simp [after, survivors, earlier]
  have fits := congrArg List.length original
  simp only [List.length_append] at fits
  have same := restore_contract bulk candidate front n (fits ▸ old.len_ineq)
  exact WP.spec_mono same (fun v eq => alloc.vec.Vec.ext _ _ (eq.trans original))

/-- Aggregate output replaces all retained rows. A zero-survivor journal needs
only the old vector, independently of the size and values of the candidate. -/
theorem restore_replacement {E T : Type} {ops : RowEdits E T} (bulk : BulkEdits ops)
    (old candidate : V T) : restore ops candidate old 0#usize = ok old := by
  apply exact_result
  have same := restore_contract bulk candidate old 0#usize (by simp)
  exact WP.spec_mono same (fun v eq => alloc.vec.Vec.ext _ _ (by simpa using eq))

/-- Execute the extracted append and, if it supplied a journal, the extracted
restore. This is the visible-row part of a rejected ordinary push. -/
def rejectedPush {T E : Type} (ops : RowEdits E T)
    (old batch : V T) (cap : Option Usize) : Result (V T) := do
  let (receipt, candidate) ← append ops old batch cap
  match receipt with
  | none => ok candidate
  | some (front, n) => restore ops candidate front n

theorem rejected_push_restores {E T : Type} {ops : RowEdits E T} (bulk : BulkEdits ops)
    (old batch : V T) (cap : Option Usize) :
    rejectedPush ops old batch cap = ok old := by
  apply exact_result
  unfold rejectedPush
  cases cap with
  | some cap =>
    apply WP.spec_bind (bounded_append bulk old batch cap)
    rintro ⟨receipt, candidate⟩ ⟨staged, _, _⟩
    have witness := staged
    obtain ⟨front, n, eq, _⟩ := witness
    subst receipt
    exact restore_staged bulk old batch candidate front _ _ n staged
  | none =>
    apply WP.spec_bind (uncapped_append bulk old batch)
    rintro ⟨receipt, candidate⟩ outcome
    change (if _ then _ else _) at outcome
    split at outcome
    · have witness := outcome
      obtain ⟨front, n, eq, _⟩ := witness
      subst receipt
      exact restore_staged bulk old batch candidate front _ _ n outcome
    · obtain ⟨rfl, rfl⟩ := outcome
      exact (WP.spec_ok _).mpr rfl

/-- A concrete successful staging result supplies an exact inverse for the
outer feed transaction, where preparation may fail after the stage. -/
theorem stage_undo_inverse {E T : Type} {ops : RowEdits E T} (bulk : BulkEdits ops)
    (old batch candidate front : V T) (n : Usize) (cap : Option Usize)
    (staged : append ops old batch cap = ok (some (front,n), candidate)) :
    restore ops candidate front n = ok old := by
  simpa [rejectedPush, staged] using rejected_push_restores bulk old batch cap

end row_window
