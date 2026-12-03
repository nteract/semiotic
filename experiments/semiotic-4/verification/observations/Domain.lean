import Observations

open Aeneas Aeneas.Std Result ControlFlow
open observations observations.projection

namespace ScatterDomain

abbrev Bounds (N : Type) := Array N 2#usize
abbrev Axes (N : Type) := Option (Bounds N × Bounds N)

/-- An incomplete row contributes to the table but neither numeric domain. -/
def pair (r : SemanticRow N) : Option (N × N) := do
  let x ← r.x
  let y ← r.y
  pure (x, y)

def includePair (extend : Bounds N → N → Bounds N) (bounds : Axes N) (p : N × N) : Axes N :=
  match bounds with
  | none => some (Array.make 2#usize [p.1, p.1], Array.make 2#usize [p.2, p.2])
  | some (xs, ys) => some (extend xs p.1, extend ys p.2)

/-- Structural specification of the scan. Numeric range extension is a parameter. -/
def expected (extend : Bounds N → N → Bounds N) (rows : List (SemanticRow N)) : Axes N :=
  (rows.filterMap pair).foldl (includePair extend) none

variable {N F : Type} (call : core.ops.function.Fn F (Bounds N × N) (Bounds N))
variable (extend : F) (update : Bounds N → N → Bounds N)
variable (total : ∀ bounds v, call.call extend (bounds, v) = ok (update bounds v))

include total in
theorem scan_loop_exact (input : Slice (SemanticRow N)) :
    observation_domain.scan_loop call ⟨input,0⟩ extend none ⦃ result => result = expected update input.val ⦄ := by
  let inv := fun (p : core.slice.iter.Iter (SemanticRow N) × Axes N) =>
    p.1.slice = input ∧ p.1.i ≤ input.val.length ∧ p.2 = expected update (input.val.take p.1.i)
  unfold observation_domain.scan_loop
  apply loop.spec_decr_nat (fun p => input.val.length - p.1.i) inv
  · rintro ⟨⟨slice, i⟩, bounds⟩ ⟨rfl, cursor, current⟩
    dsimp only at current cursor ⊢
    simp only [observation_domain.scan_loop.body, core.slice.iter.IteratorSliceIter.next]
    split
    next more =>
      have live : i < slice.val.length := by simpa using more
      let row := slice.val[i]
      have take : slice.val.take (i + 1) = slice.val.take i ++ [row] :=
        List.take_succ_eq_append_getElem live
      have step : expected update (slice.val.take (i + 1)) =
          (([row].filterMap pair).foldl (includePair update) bounds) := by
        rw [take, current]
        simp [expected]
      change (do let (_, _) ← ok (some row, (⟨slice,i+1⟩ : core.slice.iter.Iter _)); _) ⦃ _ ⦄
      simp only [bind_ok]
      cases hx : row.x <;> cases hy : row.y <;>
        rcases hb : bounds with _ | ⟨xs, ys⟩ <;>
        simp [inv, step, pair, includePair, hx, hy, hb, total, live] <;> omega
    next done =>
      have last : i = slice.val.length := by simp at done; omega
      subst i
      simpa using current
  · simp [inv, expected]

include total in
theorem scan_exact (copy : core.marker.Copy N) (input : Slice (SemanticRow N)) :
    observation_domain.scan copy call input extend ⦃ result => result = expected update input.val ⦄ := by
  simp only [observation_domain.scan, SharedSlice.Insts.CoreIterTraitsCollectIntoIteratorSharedIter.into_iter, bind_ok]
  exact scan_loop_exact call extend update total input

private theorem has_bounds (p : List (N × N)) (initial : Axes N) :
    ((p.foldl (includePair update) initial).isSome = true) ↔ initial.isSome = true ∨ p ≠ [] := by
  induction p generalizing initial with
  | nil => simp
  | cons a rest ih => cases initial <;> simp [ih, includePair]

/-- A nonempty table containing only omissions still has no axes. The presence
of either numeric domain is exactly the existence of a complete input row. -/
theorem available_iff (rows : List (SemanticRow N)) :
    (expected update rows).isSome = true ↔ ∃ r ∈ rows, r.x.isSome = true ∧ r.y.isSome = true := by
  rw [expected, has_bounds]
  simp only [Option.isSome_none, Bool.false_eq_true, false_or]
  induction rows with
  | nil => simp
  | cons r rs ih =>
    cases hx : r.x <;> cases hy : r.y <;> simp [pair, hx, hy, ih]

end ScatterDomain
