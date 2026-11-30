import Projection

open Aeneas Aeneas.Std

namespace semiotic_projection

/-- Public observations of the complete fixed point layer. Mark order also
defines keyboard order and overlap precedence. Table values include omitted rows. -/
structure Observations (N : Type) where
  revision : U32
  clip : Plot N
  xDomain : Option (Array N 2#usize)
  yDomain : Option (Array N 2#usize)
  points : List (U32 × N × N)
  omitted : List (U32 × alloc.vec.Vec Str)
  table : List (SemanticRow N)

def sourceObservations (s : Scene N) : Observations N :=
  ⟨s.source_revision, s.plot, s.x_domain, s.y_domain, s.marks.val, s.omissions.val, s.rows.val⟩

def bodyObservations (b : SnapshotBody N) : Observations N :=
  ⟨b.source_revision, b.layer.clip, b.layer.x_domain, b.layer.y_domain, b.layer.points.val,
    b.semantics.omissions.val, b.semantics.table.val⟩

def Observations.valid (o : Observations N) : Prop :=
  (o.table.map SemanticRow.id).Nodup ∧
  o.points.map Prod.fst = (o.table.filter (fun r => r.x.isSome && r.y.isSome)).map SemanticRow.id ∧
  o.omitted.map Prod.fst = (o.table.filter (fun r => !(r.x.isSome && r.y.isSome))).map SemanticRow.id

/-- P09 for the all-fields point-layer body. The source's numeric payloads
are opaque. This result concerns projection after scene preparation. -/
theorem point_body_preserves (s : Scene N) :
    ∃ b, project_snapshot s = .ok b ∧ bodyObservations b = sourceObservations s := by
  exact ⟨_, rfl, rfl⟩

theorem point_body_valid (s : Scene N) (valid : (sourceObservations s).valid) :
    ∃ b, project_snapshot s = .ok b ∧ (bodyObservations b).valid ∧
      bodyObservations b = sourceObservations s := by
  obtain ⟨body, produced, observations⟩ := point_body_preserves s
  exact ⟨body, produced, observations ▸ valid, observations⟩

end semiotic_projection
