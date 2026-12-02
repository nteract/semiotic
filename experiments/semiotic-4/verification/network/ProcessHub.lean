import Mathlib.Data.Finset.Max
import Mathlib.Algebra.BigOperators.Ring.Finset
import Mathlib.Algebra.Order.BigOperators.Group.Finset
import ProcessArrangement
import ProcessClearance

/-! Closed-form minimum weighted lane distance for a hub with any finite
number of spokes. Index leaves in descending aggregate incident price. -/
namespace ProcessHub
open Finset
open ProcessArrangement (distance)

def radius (i : Nat) := i / 2 + 1

/-- Give each non-hub row a distinct slot. At each radius there are at most
two slots, one below the hub and one above it. -/
private def slot (hub row : Nat) :=
  if row < hub then 2 * (hub-row-1) else 2 * (row-hub-1)+1

private theorem slot_injective {h a b : Nat} (ha : a ≠ h) (hb : b ≠ h)
    (eqn : slot h a = slot h b) : a = b := by
  unfold slot at eqn
  split_ifs at eqn <;> omega

private theorem slot_radius {h r : Nat} (ne : r ≠ h) : radius (slot h r) = distance h r := by
  unfold slot radius distance
  split <;> omega

private theorem sum_lowest (s : Finset Nat) (f : Nat → Nat) (increasing : Monotone f) :
    ∑ i ∈ range s.card, f i ≤ ∑ x ∈ s, f x := by
  induction s using Finset.induction_on_max with
  | empty => simp
  | insert a s largest ih =>
    have absent : a ∉ s := fun mem => (Nat.lt_irrefl a) (largest a mem)
    have under : s ⊆ range a := fun v mem => mem_range.mpr (largest v mem)
    have count : s.card ≤ a := by simpa using card_le_card under
    rw [card_insert_of_notMem absent, sum_range_succ, sum_insert absent, Nat.add_comm (f a)]
    exact Nat.add_le_add ih (increasing count)

/-- The k most expensive leaves already pay at least 1+1+2+2+...,
regardless of where they and the cheaper leaves were placed. -/
theorem prefixLowerBound {hub k : Nat} (row : Nat → Nat)
    (separate : ∀ i < k, row i ≠ hub)
    (injective : ∀ i < k, ∀ j < k, row i = row j → i = j) :
    ∑ i ∈ range k, radius i ≤ ∑ i ∈ range k, distance hub (row i) := by
  let place := fun i => slot hub (row i)
  have distinct : Set.InjOn place ↑(range k) := by
    intro i hi j hj eqn
    have a := mem_range.mp hi
    have b := mem_range.mp hj
    exact injective i a j b (slot_injective (separate i a) (separate j b) eqn)
  have card : ((range k).image place).card = k := (card_image_of_injOn distinct).trans (card_range k)
  have bound := sum_lowest ((range k).image place) radius (by intro a b h; unfold radius; omega)
  rw [card, sum_image distinct] at bound
  apply bound.trans_eq
  apply sum_congr rfl
  intro i hi
  exact slot_radius (separate i (mem_range.mp hi))

private def weighted (n : Nat) (price d : Nat → Nat) := ∑ i ∈ range n, price i * d i

/-- Peel one common nonnegative price off all leaves of the current prefix. -/
private theorem peel (n : Nat) (w d : Nat → Nat) (sorted : ∀ i < n, w n ≤ w i) :
    weighted (n+1) w d = weighted n (fun i => w i - w n) d +
      w n * (∑ i ∈ range (n+1), d i) := by
  have decompose : (∑ i ∈ range n, w i * d i) =
      (∑ i ∈ range n, (w i-w n)*d i) + ∑ i ∈ range n, w n * d i := by
    rw [← sum_add_distrib]
    apply sum_congr rfl
    intro i hi
    rw [← Nat.add_mul, Nat.sub_add_cancel (sorted i (mem_range.mp hi))]
  unfold weighted
  rw [sum_range_succ, decompose, sum_range_succ, Nat.mul_add, Finset.mul_sum]
  exact Nat.add_assoc _ _ _

private theorem prefixDominance (n : Nat) (w a b : Nat → Nat)
    (sorted : ∀ i < n, ∀ j < n, i ≤ j → w j ≤ w i)
    (prefixes : ∀ k ≤ n, (∑ i ∈ range k, a i) ≤ ∑ i ∈ range k, b i) :
    weighted n w a ≤ weighted n w b := by
  induction n generalizing w with
  | zero => simp [weighted]
  | succ n ih =>
    have cheap (i : Nat) (hi : i < n) := sorted i (by omega) n (by omega) (by omega)
    rw [peel n w a cheap, peel n w b cheap]
    apply Nat.add_le_add _ (Nat.mul_le_mul_left _ (prefixes _ (by omega)))
    apply ih
    · intro i hi j hj le
      exact Nat.sub_le_sub_right (sorted i (by omega) j (by omega) le) _
    · intro k hk
      exact prefixes k (by omega)

/-- Even-numbered spokes use the next row on the left, odd spokes the next
row on the right. The hub and k leaves occupy precisely k+1 available rows. -/
def hubRank (k : Nat) := (k+1)/2
def leafRank (k i : Nat) :=
  if i%2 = 0 then hubRank k - radius i else hubRank k + radius i

theorem greedy_feasible (n : Nat) :
    hubRank n ≤ n ∧ (∀ i < n, leafRank n i ≤ n ∧ leafRank n i ≠ hubRank n ∧
      distance (hubRank n) (leafRank n i) = radius i) ∧
    (∀ i < n, ∀ j < n, leafRank n i = leafRank n j → i = j) := by
  unfold leafRank hubRank radius distance
  refine ⟨by omega, ?_, ?_⟩
  · intro i hi; split <;> omega
  · intro i hi j hj eqn; split_ifs at eqn <;> omega

/-- Global optimum over *all* choices of hub and all distinct leaf rows,
with arbitrary additional space or isolates. The formula uses only sorted
weights and the two available lane positions per radius. -/
theorem greedy_minimal (n : Nat) (price : Nat → Nat)
    (sorted : ∀ i < n, ∀ j < n, i ≤ j → price j ≤ price i)
    (hub : Nat) (row : Nat → Nat) (separate : ∀ i < n, row i ≠ hub)
    (distinct : ∀ i < n, ∀ j < n, row i = row j → i = j) :
    (∑ i ∈ range n, price i * distance (hubRank n) (leafRank n i)) ≤
      ∑ i ∈ range n, price i * distance hub (row i) := by
  have equal : (∑ i ∈ range n, price i * distance (hubRank n) (leafRank n i)) =
      weighted n price radius := by
    apply sum_congr rfl
    intro i hi
    rw [((greedy_feasible n).2.1 i (mem_range.mp hi)).2.2]
  rw [equal]
  apply prefixDominance n price radius _ sorted
  intro k hk
  apply prefixLowerBound
  · intro i hi; exact separate i (by omega)
  · intro i hi j hj; exact distinct i (by omega) j (by omega)

/-- Transfers touching the same hub have zero open centerline crossings for
all times and all lane orders under the shared geometric scorer. -/
theorem hubNoCrossings (hub : Nat) (es : List ProcessClearance.Ribbon)
    (star : ∀ e ∈ es, e.source = hub ∨ e.target = hub) :
    ProcessClearance.pairCrossings es = 0 := by
  induction es with
  | nil => rfl
  | cons e es ih =>
    have head := star e List.mem_cons_self
    have tail := fun f h => star f (List.mem_cons_of_mem e h)
    have zero : es.countP (ProcessClearance.crosses e) = 0 := by
      apply List.countP_eq_zero.mpr
      intro f hf
      rcases head with a | a <;> rcases tail f hf with b | b <;>
        simp [ProcessClearance.crosses, a, b]
    simp [ProcessClearance.pairCrossings, zero, ih tail]

/-- Subtract the one unavoidable rank step paid by each spoke. This is the
per-hub excess used to strengthen the lower bound on arbitrary graphs. -/
theorem excessLowerBound (n : Nat) (price : Nat → Nat)
    (sorted : ∀ i < n, ∀ j < n, i ≤ j → price j ≤ price i)
    (hub : Nat) (row : Nat → Nat) (separate : ∀ i < n, row i ≠ hub)
    (distinct : ∀ i < n, ∀ j < n, row i = row j → i = j) :
    (∑ i ∈ range n, price i * (i/2)) ≤
      ∑ i ∈ range n, price i * (distance hub (row i) - 1) := by
  have splitSum (d : Nat → Nat) (pos : ∀ i < n, 0 < d i) :
      (∑ i ∈ range n, price i * d i) =
      (∑ i ∈ range n, price i * (d i-1)) + ∑ i ∈ range n, price i := by
    rw [← sum_add_distrib]
    apply sum_congr rfl
    intro i hi
    have h := pos i (mem_range.mp hi)
    calc
      price i * d i = price i * ((d i-1) + 1) := by rw [Nat.sub_add_cancel h]
      _ = _ := by rw [Nat.mul_add, Nat.mul_one]
  have ideal (i : Nat) (hi : i < n) : 0 < distance (hubRank n) (leafRank n i) := by
    rw [((greedy_feasible n).2.1 i hi).2.2]; unfold radius; omega
  have actual (i : Nat) (hi : i < n) : 0 < distance hub (row i) := by
    have ne := separate i hi; unfold distance; omega
  have lower := greedy_minimal n price sorted hub row separate distinct
  rw [splitSum _ ideal, splitSum _ actual] at lower
  apply le_trans _ (Nat.le_of_add_le_add_right lower)
  apply sum_le_sum
  intro i hi
  rw [((greedy_feasible n).2.1 i (mem_range.mp hi)).2.2]
  simp [radius]

structure Charge where
  a : Nat
  b : Nat
  excess : Nat

def incident (es : List Charge) (v : Nat) := (es.map (fun e =>
  (if v = e.a then e.excess else 0) + (if v = e.b then e.excess else 0))).sum

private theorem twice (n : Nat) (es : List Charge) (bounded : ∀ e ∈ es, e.a < n ∧ e.b < n) :
    ∑ i ∈ range n, incident es i = 2 * (es.map Charge.excess).sum := by
  induction es with
  | nil => simp [incident]
  | cons e es ih =>
    obtain ⟨a,b⟩ := bounded e List.mem_cons_self
    have tail := ih (fun f hf => bounded f (List.mem_cons_of_mem _ hf))
    have atRow (i : Nat) : incident (e::es) i =
        ((if i = e.a then e.excess else 0) + (if i = e.b then e.excess else 0)) + incident es i := rfl
    simp only [atRow, sum_add_distrib, tail, List.map_cons, List.sum_cons]
    simp [a,b]; omega

/-- The excess on each distinct-endpoint pair is counted at both endpoints.
Hence both the greatest local bound and the ceiling of half their sum are
valid global lower bounds. Values can include aggregated parallel transfers. -/
theorem degreeAggregation (n : Nat) (es : List Charge) (localBound : Nat → Nat)
    (bounded : ∀ e ∈ es, e.a < n ∧ e.b < n ∧ e.a ≠ e.b)
    (valid : ∀ i < n, localBound i ≤ incident es i) :
    (∀ i < n, localBound i ≤ (es.map Charge.excess).sum) ∧
      ((∑ i ∈ range n, localBound i)+1)/2 ≤ (es.map Charge.excess).sum := by
  constructor
  · intro i hi
    apply (valid i hi).trans
    clear valid
    induction es with
    | nil => rfl
    | cons e es ih =>
      have separate := (bounded e List.mem_cons_self).2.2
      have single : (if i=e.a then e.excess else 0)+(if i=e.b then e.excess else 0) ≤ e.excess := by
        split_ifs <;> omega
      have tail : incident es i ≤ (es.map Charge.excess).sum := by
        -- The individual bound only needs the absence of self loops.
        apply ih (fun f hf => bounded f (List.mem_cons_of_mem _ hf))
      exact Nat.add_le_add single tail
  · have summed := sum_le_sum (s := range n) (fun i hi => valid i (mem_range.mp hi))
    rw [twice n es (fun e h => ⟨(bounded e h).1,(bounded e h).2.1⟩)] at summed
    omega

end ProcessHub
