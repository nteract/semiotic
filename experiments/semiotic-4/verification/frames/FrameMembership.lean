import Std

/-! A frame describes a property of a single mark layer. Finite lists represent
sets of evidence by membership. The witness list keeps the view's layer order. -/
namespace SemanticFrame

structure Layer (Id Fact : Type) where
  id : Id
  facts : List Fact
  deriving DecidableEq

variable {Id Fact : Type}

def Supports (requirements facts : List Fact) : Prop :=
  ∀ fact ∈ requirements, fact ∈ facts

def Applies (requirements : List Fact) (view : List (Layer Id Fact)) : Prop :=
  ∃ layer ∈ view, Supports requirements layer.facts

def accepts [DecidableEq Fact] (requirements facts : List Fact) : Bool :=
  requirements.all fun fact => decide (fact ∈ facts)

def witnesses [DecidableEq Fact] (requirements : List Fact)
    (view : List (Layer Id Fact)) : List Id :=
  (view.filter fun layer => accepts requirements layer.facts).map Layer.id

theorem matches_iff [DecidableEq Fact] (requirements facts : List Fact) :
    accepts requirements facts = true ↔ Supports requirements facts := by
  simp [accepts, Supports, List.all_eq_true]

theorem witness_iff [DecidableEq Fact] (requirements : List Fact)
    (view : List (Layer Id Fact)) (id : Id) :
    id ∈ witnesses requirements view ↔
      ∃ layer ∈ view, Supports requirements layer.facts ∧ layer.id = id := by
  simp [witnesses, List.mem_map, List.mem_filter, matches_iff, and_assoc]

theorem applies_iff_witness [DecidableEq Fact] (requirements : List Fact)
    (view : List (Layer Id Fact)) :
    Applies requirements view ↔ ∃ id, id ∈ witnesses requirements view := by
  constructor
  · rintro ⟨layer, inView, support⟩
    exact ⟨layer.id, (witness_iff ..).2 ⟨layer, inView, support, rfl⟩⟩
  · rintro ⟨id, witness⟩
    obtain ⟨layer, inView, support, _⟩ := (witness_iff ..).1 witness
    exact ⟨layer, inView, support⟩

/-- Adding every requirement of the broader frame to the narrower one is
exactly what makes the implication valid for every possible evidence set. -/
theorem refinement_iff (broad narrow : List Fact) :
    (∀ facts, Supports narrow facts → Supports broad facts) ↔ broad ⊆ narrow := by
  constructor
  · intro h
    exact h narrow (fun _ hx => hx)
  · intro sub facts h fact mem
    exact h fact (sub mem)

theorem witness_of_refinement [DecidableEq Fact] {broad narrow : List Fact}
    (sub : broad ⊆ narrow) (view : List (Layer Id Fact)) :
    witnesses narrow view ⊆ witnesses broad view := by
  intro id hw
  obtain ⟨layer, mem, h, hid⟩ := (witness_iff ..).1 hw
  exact (witness_iff ..).2 ⟨layer, mem, (refinement_iff ..).2 sub _ h, hid⟩

/-- Each matching layer keeps its identity when its declaration gains facts
and when more layers are added to a view. -/
theorem witness_monotone [DecidableEq Fact] (requirements : List Fact)
    {before after : List (Layer Id Fact)}
    (preserved : ∀ old ∈ before, ∃ newLayer ∈ after,
      old.id = newLayer.id ∧ old.facts ⊆ newLayer.facts) :
    witnesses requirements before ⊆ witnesses requirements after := by
  intro id hw
  obtain ⟨layer, mem, h, hid⟩ := (witness_iff ..).1 hw
  obtain ⟨newLayer, present, keepId, facts⟩ := preserved layer mem
  exact (witness_iff ..).2
    ⟨newLayer, present, fun fact req => facts (h fact req), keepId.symm.trans hid⟩

theorem applies_append (requirements : List Fact) (a b : List (Layer Id Fact)) :
    Applies requirements (a ++ b) ↔ Applies requirements a ∨ Applies requirements b := by
  simp [Applies, List.mem_append, or_and_right, exists_or]

theorem witnesses_append [DecidableEq Fact] (requirements : List Fact)
    (a b : List (Layer Id Fact)) :
    witnesses requirements (a ++ b) = witnesses requirements a ++ witnesses requirements b := by
  simp [witnesses]

theorem supports_join (a b facts : List Fact) :
    Supports (a ++ b) facts ↔ Supports a facts ∧ Supports b facts := by
  constructor
  · intro h
    exact ⟨fun fact mem => h fact (List.mem_append_left b mem),
      fun fact mem => h fact (List.mem_append_right a mem)⟩
  · rintro ⟨ha, hb⟩ fact mem
    exact (List.mem_append.mp mem).elim (ha fact) (hb fact)

/-- To meet combined requirements there must be one shared witness. -/
theorem applies_join (a b : List Fact) (view : List (Layer Id Fact)) :
    Applies (a ++ b) view ↔
      ∃ layer ∈ view, Supports a layer.facts ∧ Supports b layer.facts := by
  simp [Applies, supports_join]

theorem join_implies_both (a b : List Fact) (view : List (Layer Id Fact))
    (joined : Applies (a ++ b) view) : Applies a view ∧ Applies b view := by
  obtain ⟨layer, present, ha, hb⟩ := (applies_join ..).1 joined
  exact ⟨⟨layer, present, ha⟩, ⟨layer, present, hb⟩⟩

/-- Selecting several frames asks each candidate layer to meet every selected
frame's requirements. An empty selection admits every layer. -/
def sharedWitnesses [DecidableEq Fact] (selected : List (List Fact))
    (view : List (Layer Id Fact)) : List Id :=
  witnesses selected.flatten view

theorem shared_witness_iff [DecidableEq Fact] (selected : List (List Fact))
    (view : List (Layer Id Fact)) (id : Id) :
    id ∈ sharedWitnesses selected view ↔ ∃ layer ∈ view,
      (∀ req ∈ selected, Supports req layer.facts) ∧ layer.id = id := by
  have allReq (facts : List Fact) :
      Supports selected.flatten facts ↔ ∀ req ∈ selected, Supports req facts := by
    constructor
    · intro h req included fact mem
      exact h fact (List.mem_flatten.mpr ⟨req, included, mem⟩)
    · intro h fact mem
      obtain ⟨req, included, hx⟩ := List.mem_flatten.mp mem
      exact h req included fact hx
  simp only [sharedWitnesses, witness_iff, allReq]

theorem shared_empty [DecidableEq Fact] (view : List (Layer Id Fact)) :
    sharedWitnesses [] view = view.map Layer.id := by
  induction view with
  | nil => rfl
  | cons x xs ih => simpa [sharedWitnesses, witnesses, accepts] using ih

/-- The registry's order determines report order. Frames with no witnesses are omitted. -/
def classify {FrameId : Type} [DecidableEq Fact] (registry : List (FrameId × List Fact))
    (view : List (Layer Id Fact)) : List (FrameId × List Id) :=
  registry.filterMap fun (name, requirements) =>
    let ids := witnesses requirements view
    if ids.isEmpty then none else some (name, ids)

theorem reported_iff {FrameId : Type} [DecidableEq Fact] (registry : List (FrameId × List Fact))
    (view : List (Layer Id Fact)) (name : FrameId) (ids : List Id) :
    (name, ids) ∈ classify registry view ↔
      ∃ requirements, (name, requirements) ∈ registry ∧
        ids = witnesses requirements view ∧ ids ≠ [] := by
  constructor
  · intro h
    obtain ⟨⟨key, requirements⟩, mem, reported⟩ := List.mem_filterMap.mp h
    simp only at reported
    split at reported
    · contradiction
    · rename_i nonempty
      cases reported
      exact ⟨requirements, mem, rfl, by simpa using nonempty⟩
  · rintro ⟨requirements, mem, rfl, nonempty⟩
    apply List.mem_filterMap.mpr
    exact ⟨(name, requirements), mem, by simp [nonempty]⟩

inductive LinkFact | endpoints | direction | amount deriving DecidableEq

private def splitView : List (Layer Nat LinkFact) :=
  [⟨0, [.endpoints, .direction]⟩, ⟨1, [.amount]⟩]

/-- Direction on an unweighted set of links and quantity on another layer
cannot witness a directed, weighted flow. Each shorter description does apply. -/
theorem separate_facts_do_not_imply_flow :
    Applies [.endpoints, .direction] splitView ∧ Applies [.amount] splitView ∧
      ¬ Applies [.endpoints, .direction, .amount] splitView := by
  simp [Applies, Supports, splitView]

end SemanticFrame
