import Observations

open Aeneas Aeneas.Std Result ControlFlow
open observations observations.projection

namespace ScatterPartition

def markOf {N : Type} (geometry : N → N → N × N) (row : SemanticRow N) : Option (U32 × N × N) :=
  match row.x, row.y with
  | some x, some y => some (row.id, geometry x y)
  | _, _ => none

def omissionOf {N : Type} (row : SemanticRow N) : Option (U32 × List Str) :=
  match row.x, row.y with
  | some _, some _ => none
  | none, none => some (row.id, [toStr "x", toStr "y"])
  | none, some _ => some (row.id, [toStr "x"])
  | some _, none => some (row.id, [toStr "y"])

def omittedFields (v : U32 × alloc.vec.Vec Str) : U32 × List Str := (v.1, v.2.val)

/-- Native field labels and their order, including a row missing both coordinates. -/
theorem missing_exact (x y : Bool) :
    observation.missing x y ⦃ fields => fields.val =
      (if x then [toStr "x"] else []) ++ (if y then [toStr "y"] else []) ⦄ := by
  cases x <;> cases y <;> simp [observation.missing, alloc.vec.Vec.with_capacity,
    alloc.vec.Vec.push, alloc.vec.Vec.new, U32.max, U32.numBits, UScalarTy.numBits]

/-- Geometry need only return normally for complete pairs in the supplied rows. -/
def GeometryOn {N F : Type} (call : core.ops.function.Fn F (N × N) (N × N)) (position : F)
    (geometry : N → N → N × N) (rows : List (SemanticRow N)) : Prop :=
  ∀ r ∈ rows, ∀ x y, r.x = some x → r.y = some y → call.call position (x,y) = ok (geometry x y)

abbrev Marks (N : Type) := alloc.vec.Vec (U32 × N × N)
abbrev Omissions := alloc.vec.Vec (U32 × alloc.vec.Vec Str)

private theorem next_row {T : Type} (slice : Slice T) (i : Nat) (h : i < slice.val.length) :
    core.slice.iter.IteratorSliceIter.next ⟨slice,i⟩ = ok (some slice.val[i], ⟨slice,i+1⟩) := by
  unfold core.slice.iter.IteratorSliceIter.next
  split
  · rfl
  · rename_i stop
    exact False.elim (stop (by simpa using h))

private theorem next_end {T : Type} (slice : Slice T) :
    core.slice.iter.IteratorSliceIter.next ⟨slice,slice.val.length⟩ = ok (none, ⟨slice,slice.val.length⟩) := by
  simp [core.slice.iter.IteratorSliceIter.next]

theorem scan {N F : Type} (call : core.ops.function.Fn F (N × N) (N × N))
    (position : F) (geometry : N → N → N × N) (rows : Slice (SemanticRow N))
    (maps : GeometryOn call position geometry rows.val) :
    observation.project_rows_loop call ⟨rows,0⟩ position (alloc.vec.Vec.new _) (alloc.vec.Vec.new _)
    ⦃ marks omissions => marks.val = rows.val.filterMap (markOf geometry) ∧
      omissions.val.map omittedFields = rows.val.filterMap omissionOf ⦄ := by
  let inv := fun (p : core.slice.iter.Iter (SemanticRow N) × Marks N × Omissions) =>
    p.1.slice = rows ∧ p.1.i ≤ rows.val.length ∧
    p.2.1.val = (rows.val.take p.1.i).filterMap (markOf geometry) ∧
    p.2.2.val.map omittedFields = (rows.val.take p.1.i).filterMap omissionOf
  unfold observation.project_rows_loop
  apply loop.spec_decr_nat (fun p => rows.val.length - p.1.i) inv
  · rintro ⟨⟨slice, i⟩, marks, omissions⟩ ⟨rfl, cursor, hm, ho⟩
    dsimp only at cursor hm ho ⊢
    unfold observation.project_rows_loop.body
    by_cases h : i < slice.val.length
    · rw [next_row slice i h]
      let row := slice.val[i]
      have member : row ∈ slice.val := List.getElem_mem h
      have take : slice.val.take (i + 1) = slice.val.take i ++ [row] := List.take_succ_eq_append_getElem h
      have room := slice.property
      have markRoom : marks.val.length < Usize.max := by
        have := List.length_filterMap_le (markOf geometry) (slice.val.take i)
        rw [← hm] at this
        simp at this
        omega
      have omitRoom : omissions.val.length < Usize.max := by
        have := List.length_filterMap_le omissionOf (slice.val.take i)
        rw [← ho, List.length_map] at this
        simp at this
        omega
      simp only [bind_ok, Aeneas.Std.uncurry]
      rw [show slice.val[i] = row from rfl]
      cases hx : row.x with
      | none =>
        cases hy : row.y with
        | none =>
          apply WP.spec_bind (missing_exact true true)
          intro fields hf
          apply WP.spec_bind (alloc.vec.Vec.push_spec omissions (row.id,fields) omitRoom)
          intro next hn
          apply (WP.spec_ok _).mpr
          simp [inv, take, hm, ho, hn, hf, markOf, omissionOf, omittedFields, hx, hy, h]; omega
        | some y =>
          apply WP.spec_bind (missing_exact true false)
          intro fields hf
          apply WP.spec_bind (alloc.vec.Vec.push_spec omissions (row.id,fields) omitRoom)
          intro next hn
          apply (WP.spec_ok _).mpr
          simp [inv, take, hm, ho, hn, hf, markOf, omissionOf, omittedFields, hx, hy, h]; omega
      | some x =>
        cases hy : row.y with
        | none =>
          apply WP.spec_bind (missing_exact false true)
          intro fields hf
          apply WP.spec_bind (alloc.vec.Vec.push_spec omissions (row.id,fields) omitRoom)
          intro next hn
          apply (WP.spec_ok _).mpr
          simp [inv, take, hm, ho, hn, hf, markOf, omissionOf, omittedFields, hx, hy, h]; omega
        | some y =>
          simp only [maps row member x y hx hy]
          cases hg : geometry x y with
          | mk px py =>
            simp only [bind_ok, Aeneas.Std.uncurry]
            apply WP.spec_bind (alloc.vec.Vec.push_spec marks (row.id,px,py) markRoom)
            intro next hn
            apply (WP.spec_ok _).mpr
            simp [inv, take, hm, ho, hn, markOf, omissionOf, hx, hy, hg, h]; omega
    · have hi : i = slice.val.length := by omega
      subst i
      rw [next_end]
      simpa using And.intro hm ho
  · simp [inv, alloc.vec.Vec.new]

/-- The shipping partition moves the whole input table intact. Its output lists
are precisely the two stable filters, for every representable vector length. -/
theorem project_rows_exact {N F : Type} (copy : core.marker.Copy N)
    (call : core.ops.function.Fn F (N × N) (N × N)) (position : F) (geometry : N → N → N × N)
    (rows : alloc.vec.Vec (SemanticRow N)) (plot : Plot N) (rev : U32)
    (xd yd : Option (Array N 2#usize)) (maps : GeometryOn call position geometry rows.val) :
    observation.project_rows copy call rows plot rev xd yd position ⦃ scene =>
      scene.rows = rows ∧ scene.marks.val = rows.val.filterMap (markOf geometry) ∧
      scene.omissions.val.map omittedFields = rows.val.filterMap omissionOf ∧
      scene.plot = plot ∧ scene.source_revision = rev ∧ scene.x_domain = xd ∧ scene.y_domain = yd ⦄ := by
  simp only [observation.project_rows, core.slice.Slice.iter, bind_ok]
  have hd : rows.deref.val = rows.val := by simp [alloc.vec.Vec.deref]
  apply WP.spec_bind (scan call position geometry rows.deref (hd ▸ maps))
  rintro ⟨marks, omissions⟩ ⟨hm, ho⟩
  rw [hd] at hm ho
  exact (WP.spec_ok _).mpr ⟨rfl, hm, ho, rfl, rfl, rfl, rfl⟩

end ScatterPartition
