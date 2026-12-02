import Mathlib.Data.Fintype.Card

/-! An interval is the closed span of a continuously drawn return on one side
of a circular Sankey. Two horizontal ribbon runs can share a track precisely
when these column spans are disjoint. Each side is certified separately. -/
namespace ReturnTracks

structure Span where
  first : Nat
  last : Nat
  deriving DecidableEq, Repr

def Overlap (a b : Span) : Prop := a.first ≤ b.last ∧ b.first ≤ a.last
def Contains (s : Span) (column : Nat) : Prop := s.first ≤ column ∧ column ≤ s.last

def Legal (spans : List Span) (k : Nat) (slot : Fin spans.length → Nat) : Prop :=
  (∀ i, slot i < k) ∧ ∀ i j, i ≠ j → Overlap (spans.get i) (spans.get j) → slot i ≠ slot j

def Clique (spans : List Span) (k column : Nat) (ids : Fin k → Fin spans.length) : Prop :=
  (∀ i j, ids i = ids j → i = j) ∧ ∀ i, Contains (spans.get (ids i)) column

def Minimum (spans : List Span) (k : Nat) (slot : Fin spans.length → Nat) : Prop :=
  Legal spans k slot ∧ ∀ (m : Nat) (other : Fin spans.length → Nat), Legal spans m other → k ≤ m

/-- A valid packing uses k tracks. Its k distinct intervals through one
column must receive distinct tracks in *every* competing packing. -/
theorem minimum_of_clique (spans : List Span) (k : Nat) (slot : Fin spans.length → Nat)
    (column : Nat) (ids : Fin k → Fin spans.length)
    (valid : Legal spans k slot) (crowded : Clique spans k column ids) : Minimum spans k slot := by
  refine ⟨valid, ?_⟩
  intro m other legal
  let assign : Fin k → Fin m := fun i => ⟨other (ids i), legal.1 _⟩
  have distinct : Function.Injective assign := by
    intro i j equalSlot
    by_contra different
    have differ : ids i ≠ ids j := fun eq => different (crowded.1 i j eq)
    have ci := crowded.2 i
    have cj := crowded.2 j
    have overlap : Overlap (spans.get (ids i)) (spans.get (ids j)) :=
      ⟨ci.1.trans cj.2, cj.1.trans ci.2⟩
    exact legal.2 _ _ differ overlap (congrArg Fin.val equalSlot)
  simpa only [Fintype.card_fin] using Fintype.card_le_of_injective assign distinct

end ReturnTracks
