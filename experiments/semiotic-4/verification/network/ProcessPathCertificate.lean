import ProcessPathGeometry

/-! A compact instance certificate: Lean checks one permutation, its edges
and a lower bound valid for every competitor without evaluating n! orders. -/
namespace ProcessPathCertificate
open ProcessClearance ProcessPathGeometry

/-- Extend a finite rank permutation by the identity beyond its domain. -/
def ranks (rows : List Nat) (i : Nat) : Nat :=
  if h : i < rows.length then rows[i] else i

private theorem injectiveRanks {rows : List Nat} {n : Nat} (perm : rows.Perm (List.range n)) :
    Function.Injective (ranks rows) := by
  have length : rows.length = n := by simpa using perm.length_eq
  have bound (i : Nat) (hi : i < rows.length) : rows[i] < n :=
    List.mem_range.mp (perm.mem_iff.mp (List.getElem_mem hi))
  have unique := perm.nodup_iff.mpr List.nodup_range
  intro i j eqn
  by_cases hi : i < rows.length <;> by_cases hj : j < rows.length
  · simp [ranks, hi, hj] at eqn
    exact unique.getElem_inj.mp eqn
  · have := bound i hi
    simp [ranks,hi,hj] at eqn; omega
  · have := bound j hj
    simp [ranks,hi,hj] at eqn; omega
  · simpa [ranks,hi,hj] using eqn

def adjacentTransfer (rows : List Nat) (e : Transfer) : Bool :=
  let a := ranks rows e.source
  let b := ranks rows e.target
  decide (e.source < rows.length ∧ e.target < rows.length ∧
    e.start < e.finish ∧ 0 < e.amount ∧ (a+1=b ∨ b+1=a))

def extras (rows : List Nat) (groups : List (Nat × Nat)) (groupPrice movePrice : Nat) :=
  groupPrice * (groups.map (fun (a,b) =>
    max (ranks rows a) (ranks rows b) - min (ranks rows a) (ranks rows b) - 1)).sum +
  movePrice * ((List.range rows.length).map (fun a =>
    max a (ranks rows a) - min a (ranks rows a))).sum

def cost (rows : List Nat) (es : List Transfer) (groups : List (Nat × Nat))
    (cross room flow group move : Nat) :=
  let (x,b) := timeScore rows es
  cross*x + room*b + flow * span (ranks rows) es + extras rows groups group move

/-- Concrete ordinal and temporal inputs determine every term. Nonnegative
optional group and movement costs are allowed when this witness attains zero
on those active terms. -/
theorem optimal (n : Nat) (rows : List Nat) (es : List Transfer) (groups : List (Nat × Nat))
    (cross room flow group move : Nat) (perm : rows.Perm (List.range n))
    (valid : es.all (adjacentTransfer rows) = true) (free : extras rows groups group move = 0) :
    timeScore rows es = (0,0) ∧ span (ranks rows) es = (es.map Transfer.amount).sum ∧
    cost rows es groups cross room flow group move = flow * (es.map Transfer.amount).sum ∧
    ∀ other : List Nat, other.Perm (List.range n) →
      cost rows es groups cross room flow group move ≤ cost other es groups cross room flow group move := by
  have hv (e : Transfer) (h : e ∈ es) := of_decide_eq_true (List.all_eq_true.mp valid e h)
  have timed := zeroTimeScore rows es (ranks rows) (injectiveRanks perm)
    (fun i hi => by simp [ranks,hi]) (fun e h => hv e h)
  have travel := adjacentSpan es (fun e h => (hv e h).2.2.2.2)
  have exactCost : cost rows es groups cross room flow group move = flow*(es.map Transfer.amount).sum := by
    simp [cost, timed, travel, free]
  refine ⟨timed,travel,exactCost,?_⟩
  intro other legal
  have lo := spanLowerBound (injectiveRanks legal) es (fun e h eqn => by
    have adj : Adjacent (ranks rows e.source) (ranks rows e.target) := (hv e h).2.2.2.2
    rw [eqn] at adj
    rcases adj with bad | bad <;> omega)
  rw [exactCost]
  unfold cost
  obtain ⟨x,b⟩ := timeScore other es
  have amount := Nat.mul_le_mul_left flow lo
  exact amount.trans ((Nat.le_add_left _ _).trans (Nat.le_add_right _ _))

end ProcessPathCertificate
