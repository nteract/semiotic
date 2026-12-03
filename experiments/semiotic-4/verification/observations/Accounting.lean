import Partition

open Aeneas Aeneas.Std Result
open observations observations.projection ScatterPartition

namespace ScatterAccounting

private theorem partition_ids (geometry : N → N → N × N) (rows : List (SemanticRow N)) :
    ((rows.filterMap (markOf geometry)).map Prod.fst ++
      (rows.filterMap omissionOf).map Prod.fst).Perm (rows.map SemanticRow.id) := by
  induction rows with
  | nil => simp
  | cons row tail ih =>
    cases hx : row.x <;> cases hy : row.y <;>
      simp [markOf, omissionOf, hx, hy] <;>
      first | exact ih | exact List.perm_middle.trans (ih.cons row.id)

def occurrences (scene : Scene N) (id : U32) : Nat :=
  (scene.marks.val.map Prod.fst).count id + (scene.omissions.val.map Prod.fst).count id

/-- Counts refer to source occurrences, so these guarantees also apply before enforcing unique IDs. -/
structure AccountsFor (scene : Scene N) (sourceIds : List U32) : Prop where
  total : scene.marks.val.length + scene.omissions.val.length = sourceIds.length
  perId : ∀ id, occurrences scene id = sourceIds.count id
  absent : ∀ id ∉ sourceIds, occurrences scene id = 0
  unique : sourceIds.Nodup → ∀ id ∈ sourceIds, occurrences scene id = 1

/-- Every occurrence reaches one output in the shipping Rust partition. -/
theorem project_rows_accounted {N F : Type} (copy : core.marker.Copy N)
    (call : core.ops.function.Fn F (N × N) (N × N)) (position : F) (geometry : N → N → N × N)
    (rows : alloc.vec.Vec (SemanticRow N)) (plot : Plot N) (rev : U32)
    (xd yd : Option (Array N 2#usize)) (maps : GeometryOn call position geometry rows.val) :
    observation.project_rows copy call rows plot rev xd yd position ⦃ scene =>
      AccountsFor scene (rows.val.map SemanticRow.id) ⦄ := by
  apply WP.spec_mono (project_rows_exact copy call position geometry rows plot rev xd yd maps)
  rintro scene ⟨_, marks, omissions, _⟩
  have omissionIds : scene.omissions.val.map Prod.fst = (rows.val.filterMap omissionOf).map Prod.fst := by
    rw [← omissions]
    simp [List.map_map, Function.comp_def, omittedFields]
  have allIds : (scene.marks.val.map Prod.fst ++ scene.omissions.val.map Prod.fst).Perm
      (rows.val.map SemanticRow.id) := by
    rw [marks, omissionIds]
    exact partition_ids geometry rows.val
  have counts (id : U32) : occurrences scene id = (rows.val.map SemanticRow.id).count id := by
    simpa [occurrences, List.count_append] using allIds.count_eq id
  exact ⟨by simpa using allIds.length_eq, counts,
    fun id absent => (counts id).trans (List.count_eq_zero_of_not_mem absent),
    fun unique id member => (counts id).trans (List.nodup_iff_count_of_mem.mp unique id member)⟩

end ScatterAccounting
