import ProcessArrangement
import ProcessClearance

/-! Replay small timed drawings independently of the native branch and bound.
The display geometry used here is the exact-rational time-coordinate model. -/
namespace ProcessArrangementTimed
open ProcessArrangement

structure Problem where
  n : Nat
  flows : List Pair
  groups : List Pair
  transfers : List ProcessClearance.Transfer
  displacement : Nat
  crossing : Nat
  overlap : Nat

def geometry (p : Problem) (revOrder : List Nat) : Nat × Nat :=
  ProcessClearance.timeScore ((List.range p.n).map (fun v => rank v revOrder)) p.transfers

def scores (p : Problem) (revOrder : List Nat) (clearanceInCuts : Bool) : Nat × Nat :=
  let g := geometry p revOrder
  let s := rawObjective p.flows p.groups (fun r v => p.displacement * distance r v) revOrder
  let oc := p.overlap * g.2
  (s + p.crossing * g.1 + oc, if clearanceInCuts then s + oc else s)

def checkAll (p : Problem) (lower structural : Nat) (clearanceInCuts : Bool) : Bool :=
  (List.range p.n).permutations'.all fun order =>
    let score := scores p order clearanceInCuts
    decide (lower ≤ score.1 ∧ structural ≤ score.2)

theorem interval {p : Problem} {winner : List Nat} {lower upper structural : Nat} {c : Bool}
    (legal : winner.Perm (List.range p.n)) (cost : (scores p winner c).1 = upper)
    (all : checkAll p lower structural c = true) :
    winner.Perm (List.range p.n) ∧ (scores p winner c).1 = upper ∧
    ∀ order, order.Perm (List.range p.n) →
      lower ≤ (scores p order c).1 ∧ structural ≤ (scores p order c).2 := by
  refine ⟨legal, cost, ?_⟩
  intro order perm
  exact of_decide_eq_true (List.all_eq_true.mp all order (List.mem_permutations'.mpr perm))

end ProcessArrangementTimed
