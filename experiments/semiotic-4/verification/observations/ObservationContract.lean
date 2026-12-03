import Partition
import Domain

open Aeneas Aeneas.Std Result
open observations observations.projection ScatterPartition

namespace ScatterObservation

/-- Observable body fields in the order supplied by the source. -/
def Exact {N : Type} (body : SnapshotBody N) (rows : alloc.vec.Vec (SemanticRow N))
    (geometry : N → N → N × N) (plot : Plot N) (rev : U32)
    (xd yd : Option (ScatterDomain.Bounds N)) : Prop :=
  body.semantics.table = rows ∧ body.layer.points.val = rows.val.filterMap (markOf geometry) ∧
  body.semantics.omissions.val.map omittedFields = rows.val.filterMap omissionOf ∧
  body.source_revision = rev ∧ body.layer.clip = plot ∧ body.layer.x_domain = xd ∧ body.layer.y_domain = yd

/-- Compose the two extracted functions used to build and export a point scene. -/
theorem snapshot_exact {N F : Type} (copy : core.marker.Copy N)
    (call : core.ops.function.Fn F (N × N) (N × N)) (position : F) (geometry : N → N → N × N)
    (rows : alloc.vec.Vec (SemanticRow N)) (plot : Plot N) (rev : U32)
    (xd yd : Option (ScatterDomain.Bounds N)) (maps : GeometryOn call position geometry rows.val) :
    (do let scene ← observation.project_rows copy call rows plot rev xd yd position
        projection.project_snapshot scene) ⦃ body => Exact body rows geometry plot rev xd yd ⦄ := by
  apply WP.spec_bind (project_rows_exact copy call position geometry rows plot rev xd yd maps)
  intro scene h
  simpa only [projection.project_snapshot, Exact, WP.spec_ok] using
    And.intro h.1 ⟨h.2.1, h.2.2.1, h.2.2.2.2.1, h.2.2.2.1, h.2.2.2.2.2⟩

/-- The static scan supplies a pair of domains whenever a drawable row requests them.
The numeric callbacks specify how to extend bounds and compute pixel locations. -/
theorem static_snapshot_exact {N F E : Type} (copy : core.marker.Copy N)
    (ecall : core.ops.function.Fn E (ScatterDomain.Bounds N × N) (ScatterDomain.Bounds N))
    (extend : E) (update : ScatterDomain.Bounds N → N → ScatterDomain.Bounds N)
    (total : ∀ bounds v, ecall.call extend (bounds, v) = ok (update bounds v))
    (call : core.ops.function.Fn F (N × N) (N × N)) (position : ScatterDomain.Axes N → F)
    (geometry : ScatterDomain.Axes N → N → N → N × N)
    (rows : alloc.vec.Vec (SemanticRow N)) (plot : Plot N) (rev : U32)
    (ready : ∀ bounds, GeometryOn call (position (some bounds)) (geometry (some bounds)) rows.val) :
    (do let axes ← observation_domain.scan copy ecall rows.deref extend
        let scene ← observation.project_rows copy call rows plot rev (axes.map Prod.fst) (axes.map Prod.snd) (position axes)
        projection.project_snapshot scene) ⦃ body =>
          let axes := ScatterDomain.expected update rows.val
          Exact body rows (geometry axes) plot rev (axes.map Prod.fst) (axes.map Prod.snd) ⦄ := by
  apply WP.spec_bind (ScatterDomain.scan_exact ecall extend update total copy rows.deref)
  intro axes h
  have same : rows.deref.val = rows.val := by simp [alloc.vec.Vec.deref]
  rw [same] at h
  subst axes
  apply snapshot_exact
  cases ha : ScatterDomain.expected update rows.val with
  | some bounds => exact ready bounds
  | none =>
    intro r member x y hx hy
    have existsPair : ∃ s ∈ rows.val, s.x.isSome = true ∧ s.y.isSome = true := ⟨r, member, by simp [hx, hy]⟩
    have present := (ScatterDomain.available_iff update rows.val).mpr existsPair
    simp [ha] at present

private theorem geometry_preserves_ids {N : Type} (before after : N → N → N × N) (rs : List (SemanticRow N)) :
    ((rs.filterMap (markOf before)).map Prod.fst) = ((rs.filterMap (markOf after)).map Prod.fst) := by
  induction rs with
  | nil => rfl
  | cons r rs ih => cases hx : r.x <;> cases hy : r.y <;> simp [markOf, hx, hy, ih]

/-- Evict a prefix of any length, then append any batch. Each output list loses
only its own items from the prefix. Changing the geometry preserves surviving
point IDs in order, while the actual positions come from the new geometry. -/
theorem reproject_window {N : Type} (before after : N → N → N × N)
    (old added : List (SemanticRow N)) (n : Nat) :
    let gone := old.take n
    let kept := old.drop n
    let marks := fun g (rs : List (SemanticRow N)) => rs.filterMap (markOf g)
    let omitted := fun (rs : List (SemanticRow N)) => rs.filterMap omissionOf
    (marks before old).drop (marks before gone).length ++ marks before added = marks before (kept ++ added) ∧
    ((marks before old).drop (marks before gone).length).map Prod.fst ++ (marks after added).map Prod.fst =
      (marks after (kept ++ added)).map Prod.fst ∧
    (omitted old).drop (omitted gone).length ++ omitted added = omitted (kept ++ added) := by
  dsimp only
  have suffix {A : Type} (f : SemanticRow N → Option A) :
      (old.filterMap f).drop ((old.take n).filterMap f).length = (old.drop n).filterMap f := by
    conv => lhs; arg 2; rw [← List.take_append_drop n old, List.filterMap_append]
    simp
  simp only [suffix, List.filterMap_append, List.map_append, geometry_preserves_ids before after (old.drop n), and_self]

end ScatterObservation
