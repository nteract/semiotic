import ReturnTracks
import Mathlib.Algebra.BigOperators.Group.Finset.Basic
import Mathlib.Algebra.Order.BigOperators.Group.Finset
import Mathlib.Algebra.BigOperators.Ring.Finset
import Mathlib.Data.Fintype.BigOperators
import Mathlib.Data.Fintype.Card

/-! A dual certificate for the two-sided circular Sankey problem. A column
price is charged once per full return traversing that column. Faded returns
have empty spans and retain their actual endpoint-access costs and side pins. -/
namespace CircularAssignment
open Finset

structure Link where
  first : Nat
  stop : Nat
  topOK : Bool
  bottomOK : Bool
  topCost : Nat
  bottomCost : Nat
  deriving DecidableEq, Repr

abbrev Links (n : Nat) := Fin n → Link
abbrev Sides (n : Nat) := Fin n → Bool
abbrev Prices (columns : Nat) := Fin columns → Nat

def touches (l : Link) (j : Nat) : Bool := decide (l.first ≤ j ∧ j < l.stop)

def permitted (l : Link) (s : Bool) : Bool := if s then l.topOK else l.bottomOK

def charge (l : Link) (s priced : Bool) : Nat :=
  if priced then (if s then l.topCost else l.bottomCost) else 0

def hits (l : Link) (assigned side : Bool) (j : Nat) : Nat :=
  if assigned == side && touches l j then 1 else 0

def load {n : Nat} (ls : Links n) (s : Sides n) (side : Bool) (j : Nat) : Nat :=
  ∑ i, hits (ls i) (s i) side j

def Fits {n : Nat} (cols : Nat) (ls : Links n) (s : Sides n) (k : Nat) : Prop :=
  (∀ i, permitted (ls i) (s i) = true) ∧
  (∀ j : Fin cols, load ls s true j ≤ k ∧ load ls s false j ≤ k)

def access {n : Nat} (ls : Links n) (s : Sides n) (priced : Bool) : Nat :=
  ∑ i, charge (ls i) (s i) priced

def priceMass {c : Nat} (t b : Prices c) : Nat := ∑ j, (t j + b j)

def toll {c : Nat} (l : Link) (side : Bool) (t b : Prices c) : Nat :=
  ∑ j : Fin c, (hits l side true j * t j + hits l side false j * b j)

def cheapest (l : Link) (t b : Nat) : Nat :=
  if l.topOK then (if l.bottomOK then min t b else t) else b

def floorCost {n c : Nat} (ls : Links n) (priced : Bool) (t b : Prices c) : Nat :=
  ∑ i, cheapest (ls i) (charge (ls i) true priced + toll (ls i) true t b)
                        (charge (ls i) false priced + toll (ls i) false t b)

private theorem cheapest_le (l : Link) (s : Bool) (ok : permitted l s = true) (t b : Nat) :
    cheapest l t b ≤ (if s then t else b) := by
  cases l with | mk first stop top bottom tc bc =>
    cases s <;> cases top <;> cases bottom <;> simp_all [permitted, cheapest]

/-- Every legal assignment pays at least the dual floor after crediting its
per-column track capacity. This applies to arbitrary chart and column counts. -/
theorem weakDual {n c : Nat} (ls : Links n) (s : Sides n) (k : Nat)
    (ok : Fits c ls s k) (priced : Bool) (t b : Prices c) :
    floorCost ls priced t b ≤ access ls s priced + k * priceMass t b := by
  have hc : ∀ i, cheapest (ls i) (charge (ls i) true priced + toll (ls i) true t b)
        (charge (ls i) false priced + toll (ls i) false t b) ≤
      charge (ls i) (s i) priced + toll (ls i) (s i) t b := by
    intro i
    have h := cheapest_le (ls i) (s i) (ok.1 i)
      (charge (ls i) true priced + toll (ls i) true t b)
      (charge (ls i) false priced + toll (ls i) false t b)
    cases v : s i <;> simpa [v] using h
  unfold floorCost
  calc
    _ ≤ ∑ i, (charge (ls i) (s i) priced + toll (ls i) (s i) t b) :=
      sum_le_sum (fun i _ => hc i)
    _ = access ls s priced + ∑ j : Fin c, (load ls s true j * t j + load ls s false j * b j) := by
      rw [sum_add_distrib]
      congr 1
      simp only [toll, load, sum_mul, ← sum_add_distrib]
      exact sum_comm
    _ ≤ access ls s priced + ∑ j, (k*t j + k*b j) := by
      apply Nat.add_le_add_left
      apply sum_le_sum
      intro j _
      exact Nat.add_le_add (Nat.mul_le_mul_right _ (ok.2 j).1) (Nat.mul_le_mul_right _ (ok.2 j).2)
    _ = _ := by simp [priceMass, mul_sum, Nat.mul_add]

theorem minimumAccess {n c : Nat} (ls : Links n) (chosen : Sides n) (k : Nat)
    (t b : Prices c) (feasible : Fits c ls chosen k)
    (tight : access ls chosen true + k * priceMass t b = floorCost ls true t b) :
    Fits c ls chosen k ∧ ∀ s, Fits c ls s k → access ls chosen true ≤ access ls s true := by
  refine ⟨feasible, ?_⟩
  intro s ok
  have h := weakDual ls s k ok true t b
  omega

theorem minimumPeak {n c : Nat} (ls : Links n) (chosen : Sides n) (k : Nat)
    (t b : Prices c) (feasible : Fits c ls chosen k)
    (blocked : k = 0 ∨ (k-1) * priceMass t b < floorCost ls false t b) :
    Fits c ls chosen k ∧ ∀ s m, Fits c ls s m → k ≤ m := by
  refine ⟨feasible, ?_⟩
  intro s m ok
  by_contra! lt
  have weak := weakDual ls s m ok false t b
  have free : access ls s false = 0 := by simp [access, charge]
  have cap := Nat.mul_le_mul_right (priceMass t b) (show m ≤ k-1 by omega)
  omega

/-- Two horizontal runs can share a track when their closed spans are disjoint
or they occupy opposite sides. Side labels 0 and 1 represent top and bottom. -/
def Packed (spans : List ReturnTracks.Span) (k : Nat) (side slot : Fin spans.length → Nat) : Prop :=
  (∀ i, side i < 2 ∧ slot i < k) ∧ ∀ i j, i ≠ j → ReturnTracks.Overlap (spans.get i) (spans.get j) →
    side i = side j → slot i ≠ slot j

/-- Split the colors of an optimal ordinary interval packing between two
sides. Its peak is optimal over every two-sided placement and track coloring.
No upper bound on the number of intervals or columns appears in the theorem. -/
theorem splitMinimum (spans : List ReturnTracks.Span) (w : Nat) (color : Fin spans.length → Nat)
    (h : ReturnTracks.Minimum spans w color) :
    Packed spans ((w+1)/2) (fun i => color i % 2) (fun i => color i / 2) ∧
    ∀ k sides slots, Packed spans k sides slots → (w+1)/2 ≤ k := by
  constructor
  · constructor
    · intro i
      have hi := h.1.1 i
      change color i % 2 < 2 ∧ color i/2 < (w+1)/2
      constructor <;> omega
    · intro i j ne overlap sideEq slotEq
      have hi := h.1.2 i j ne overlap
      change color i % 2 = color j % 2 at sideEq
      change color i / 2 = color j / 2 at slotEq
      omega
  · intro k sides slots legal
    have uniform : ReturnTracks.Legal spans (2*k) (fun i => 2*(slots i)+sides i) := by
      constructor
      · intro i
        have hs := legal.1 i
        change 2*slots i + sides i < 2*k
        omega
      · intro i j ne overlap equal
        change 2*slots i+sides i = 2*slots j+sides j at equal
        have hi := legal.1 i
        have hj := legal.1 j
        have same : sides i = sides j := by omega
        have different := legal.2 i j ne overlap same
        omega
    have lower := h.2 (2*k) _ uniform
    omega

end CircularAssignment
