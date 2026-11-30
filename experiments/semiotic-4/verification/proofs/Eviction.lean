import SemioticRetention

open Aeneas Aeneas.Std Result ControlFlow

namespace semiotic_retention

/-- Slots before the cursor already contain elements from the surviving suffix.
Slots at or beyond the cursor still contain their original contents. -/
private def Shifted (original current : List α) (count cursor : Nat) : Prop :=
  ∀ i : Nat, current[i]? = if i < cursor then original[count + i]? else original[i]?

private theorem shifted_write {original current : List α} {count cursor : Nat}
    (inv : Shifted original current count cursor) (inBounds : cursor + count < current.length) :
    Shifted original (current.set cursor current[cursor + count]) count (cursor + 1) := by
  intro i
  by_cases atCursor : cursor = i
  · subst i
    rw [List.getElem?_set_self (by omega), ite_eq_left (by omega)]
    have read := inv (cursor + count)
    rw [ite_eq_right (by omega), List.getElem?_eq_getElem inBounds] at read
    simpa only [Nat.add_comm cursor count] using read
  · rw [List.getElem?_set_ne atCursor, inv i]
    by_cases i < cursor <;> simp_all [show i < cursor + 1 ↔ i < cursor by omega]

private theorem shifted_done {original current : List α} {count retained : Nat}
    (hcount : count ≤ original.length) (hlen : retained = original.length - count)
    (inv : Shifted original current count retained) :
    current.take retained = original.drop count := by
  apply List.ext_getElem?
  intro i
  by_cases hi : i < retained
  · rw [List.getElem?_take_of_lt hi, inv i, ite_eq_left hi, List.getElem?_drop]
  · rw [List.getElem?_take_eq_none (by omega), List.getElem?_eq_none (by simp; omega)]

/-- The monadic equality used by the extracted Rust slice membership check
agrees with the ordered list's Boolean membership test. -/
theorem slice_contains_u32 (s : Slice U32) (id : U32) :
    core.slice.Slice.contains core.cmp.PartialEqU32 s id = ok (s.val.contains id) := by
  unfold core.slice.Slice.contains
  generalize s.val = xs
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    rw [List.anyM_cons, List.contains_cons]
    change (do if (← ok (decide (id = x))) then pure true else
      List.anyM (core.cmp.PartialEqU32.eq id) xs) = _
    by_cases h : id = x
    · simp [h]; rfl
    · simp [h, ih]

private theorem loop_suffix (original : alloc.vec.Vec U32) (count retained : Usize)
    (hcount : count.val ≤ original.length)
    (hret : retained.val = original.length - count.val) :
    Retention.evict_oldest_loop original count retained 0#usize ⦃ out =>
      out.length = original.length ∧ out.val.take retained.val = original.val.drop count.val ⦄ := by
  unfold Retention.evict_oldest_loop
  let inv := fun (p : alloc.vec.Vec U32 × Usize) =>
    p.1.length = original.length ∧ p.2.val ≤ retained.val ∧
      Shifted original.val p.1.val count.val p.2.val
  apply loop.spec_decr_nat (fun p => retained.val - p.2.val) inv _ _ _
  · rintro ⟨cur, cursor⟩ ⟨hlen, hcursor, hshift⟩
    dsimp only at hlen hcursor hshift ⊢
    unfold Retention.evict_oldest_loop.body
    split
    · rename_i more
      have hlt : cursor.val < retained.val := (UScalar.lt_equiv _ _).mp more
      have hbound : cursor.val + count.val < cur.length := by omega
      have hidx : cursor.val < cur.length := by omega
      have hmax : cur.length ≤ Usize.max := cur.property
      apply WP.spec_bind (Usize.add_spec (x := cursor) (y := count) (by omega))
      intro src hsrc
      rw [alloc.vec.Vec.index_slice_index]
      have hin : src.val < cur.length := by omega
      apply WP.spec_bind (alloc.vec.Vec.index_usize_spec cur src hin)
      rintro _ rfl
      rw [alloc.vec.Vec.index_mut_slice_index]
      apply WP.spec_bind (alloc.vec.Vec.index_mut_usize_spec cur cursor hidx)
      rintro ⟨_, back⟩ ⟨_, rfl⟩
      apply WP.spec_bind (Usize.add_spec (x := cursor) (y := 1#usize) (by scalar_tac))
      intro next hnext
      have hn : next.val = cursor.val + 1 := by simpa using hnext
      simp only [WP.spec_ok]
      dsimp only [inv, Prod.fst, Prod.snd]
      refine ⟨⟨by simpa using hlen, by omega, ?_⟩, by omega⟩
      rw [alloc.vec.Vec.set_val_eq]
      simpa only [hsrc, hn] using shifted_write hshift hbound
    · rename_i done
      have hdone : cursor.val = retained.val := by
        simp only [UScalar.lt_equiv] at done
        omega
      refine (WP.spec_ok _).mpr ⟨hlen, shifted_done hcount hret ?_⟩
      simpa only [hdone] using hshift
  · refine ⟨rfl, by simp, ?_⟩
    intro i
    simp

/-- Every successful call removes precisely the specified prefix and reconciles
selection against that prefix. The total specification also rules out panic or
divergence under the count bound. -/
theorem Retention.evict_oldest_spec (s : Retention) (count : Usize)
    (hcount : count.val ≤ s.ids.val.length) :
    Retention.evict_oldest s count ⦃ t =>
      t.ids.val = s.ids.val.drop count.val ∧ t.capacity = s.capacity ∧
      t.revision = s.revision ∧
      t.selected = s.selected.filter (fun id => !(s.ids.val.take count.val).contains id) ⦄ := by
  unfold Retention.evict_oldest
  split
  · rename_i h
    subst count
    cases heq : s.selected <;> simp [heq, Option.filter]
  · apply WP.spec_bind (Pₘ := fun o =>
        o = s.selected.filter (fun id => !(s.ids.val.take count.val).contains id))
    · cases heq : s.selected with
      | none => simp
      | some id =>
        apply WP.spec_bind (alloc.vec.Vec.index_RangeTo_spec s.ids
            { «end» := count } hcount)
        rintro pre ⟨hp, _⟩
        rw [slice_contains_u32]
        have hs : pre.val = s.ids.val.take count.val := by simpa [List.slice] using hp
        by_cases hm : (s.ids.val.take count.val).contains id <;> simp_all [Option.filter]
    · rintro _ rfl
      apply WP.spec_bind (Usize.sub_spec (x := alloc.vec.Vec.len s.ids) (y := count)
        (by simpa using hcount))
      intro kept hk
      have hkept : kept.val = s.ids.val.length - count.val := by simpa using hk.1
      apply WP.spec_bind (loop_suffix s.ids count kept hcount hkept)
      rintro out ⟨hlen, hsuffix⟩
      apply WP.spec_bind (alloc.vec.Vec.resize_spec core.clone.CloneU32 out kept
        0#u32 (by rfl))
      rintro out' hresize
      have bound : kept.val ≤ out.val.length := by rw [show out.val.length = s.ids.val.length from hlen, hkept]; omega
      simp only [WP.spec_ok]
      refine ⟨?_, trivial, trivial, trivial⟩
      rw [hresize]
      simpa only [List.resize, Nat.zero_le, ite_true, Nat.sub_eq_zero_of_le bound, List.replicate_zero, List.append_nil] using hsuffix

end semiotic_retention
