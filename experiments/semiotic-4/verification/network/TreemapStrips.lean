import Mathlib.Algebra.Order.Field.Rat
import Mathlib.Algebra.Order.BigOperators.Group.Finset
import Mathlib.Data.Fintype.BigOperators
import Mathlib.Tactic.Linarith
import Mathlib.Tactic.Ring

/-! Ordered shelves across a fixed rectangle. All dimensions, areas and
aspect ratios are exact rationals. A prefix potential certifies arbitrary
numbers of children independently of any particular DP implementation. -/
namespace TreemapStrips
open Finset
abbrev RatCost := Nat → Nat → ℚ

def finish (xs : List Nat) : Nat := xs.head?.getD 0

/-- Endpoints in reverse strip order; every prefix is tiled exactly once. -/
def legal (n : Nat) : List Nat → Bool
  | [] => true
  | j :: rest => decide (finish rest < j ∧ j ≤ n) && legal n rest

def worst (row : RatCost) : List Nat → ℚ
  | [] => 1
  | j :: rest => max (worst row rest) (row (finish rest) j)

structure Terms where
  small : Nat
  big : Nat
  deep : Nat
  deriving DecidableEq

def terms (width height : Nat) (weights : List Nat) (i j : Nat) : Terms :=
  let batch := (weights.drop i).take (j-i)
  let a := width * weights.sum
  ⟨a*(batch.min?.getD 1), a*(batch.max?.getD 1), height*batch.sum^2⟩

def Terms.aspect (t : Terms) : ℚ := max ((t.big : ℚ)/t.deep) ((t.deep : ℚ)/t.small)
def rowCost (w h : Nat) (weights : List Nat) (i j : Nat) : ℚ := (terms w h weights i j).aspect

def Terms.test (t : Terms) (strict : Bool) (p q : Nat) : Bool :=
  if strict then decide (t.big*q < p*t.deep ∧ t.deep*q < p*t.small)
  else decide (t.big*q ≤ p*t.deep ∧ t.deep*q ≤ p*t.small)

theorem ltTest (t : Terms) (p q : Nat) (hq : 0<q) (hs : 0<t.small) (hd : 0<t.deep) :
    t.test true p q = true ↔ t.aspect < (p : ℚ)/q := by
  have den : (0 : ℚ) < q := by exact_mod_cast hq
  have deep : (0 : ℚ) < t.deep := by exact_mod_cast hd
  have small : (0 : ℚ) < t.small := by exact_mod_cast hs
  simp only [Terms.test, ↓reduceIte, decide_eq_true_eq, Terms.aspect, max_lt_iff,
    div_lt_div_iff₀ deep den, div_lt_div_iff₀ small den]
  norm_cast

theorem leTest (t : Terms) (p q : Nat) (hq : 0<q) (hs : 0<t.small) (hd : 0<t.deep) :
    t.test false p q = true ↔ t.aspect ≤ (p : ℚ)/q := by
  have den : (0 : ℚ) < q := by exact_mod_cast hq
  have deep : (0 : ℚ) < t.deep := by exact_mod_cast hd
  have small : (0 : ℚ) < t.small := by exact_mod_cast hs
  simp only [Terms.test, Bool.false_eq_true, ↓reduceIte, decide_eq_true_eq, Terms.aspect, max_le_iff,
    div_le_div_iff₀ deep den, div_le_div_iff₀ small den]
  norm_cast

def passAll (test : Nat → Nat → Bool) : List Nat → Bool
  | [] => true
  | j :: rest => test (finish rest) j && passAll test rest

theorem thresholdLower (n : Nat) (t : Nat → Nat → Terms) (reach : Nat → Bool) (p q : Nat)
    (hq : 0 < q) (start : reach 0 = true) (blocked : reach n = false)
    (positive : ∀ i j : Fin (n+1), i < j → 0 < (t i j).small ∧ 0 < (t i j).deep)
    (closed : ∀ i j : Fin (n+1), i < j → reach i = true → (t i j).test true p q = true → reach j = true)
    (xs : List Nat) (ok : legal n xs = true) (full : finish xs = n) :
    (p : ℚ)/q ≤ worst (fun i j => (t i j).aspect) xs := by
  have paths (ys : List Nat) (hy : legal n ys = true)
      (cheap : worst (fun i j => (t i j).aspect) ys < (p : ℚ)/q) : reach (finish ys) = true := by
    induction ys with
    | nil => exact start
    | cons j rest ih =>
      simp only [legal, Bool.and_eq_true, decide_eq_true_eq] at hy
      simp only [worst, max_lt_iff] at cheap
      let a : Fin (n+1) := ⟨finish rest, by omega⟩
      let b : Fin (n+1) := ⟨j, by omega⟩
      have valid := positive a b hy.1.1
      exact closed a b hy.1.1 (ih hy.2 cheap.1) ((ltTest (t a b) p q hq valid.1 valid.2).mpr cheap.2)
  by_contra! cheaper
  have r := paths xs ok cheaper
  simp [full,blocked] at r

theorem thresholdUpper (n : Nat) (t : Nat → Nat → Terms) (p q : Nat) (hq : 0 < q)
    (base : (1 : ℚ) ≤ (p : ℚ)/q)
    (xs : List Nat) (ok : legal n xs = true) (pass : passAll (fun i j => decide (0 < (t i j).small ∧ 0 < (t i j).deep) && (t i j).test false p q) xs = true) :
    worst (fun i j => (t i j).aspect) xs ≤ (p : ℚ)/q := by
  induction xs with
  | nil => exact base
  | cons j rest ih =>
    simp only [legal, Bool.and_eq_true, decide_eq_true_eq] at ok
    simp only [passAll, Bool.and_eq_true, decide_eq_true_eq] at pass
    let a : Fin (n+1) := ⟨finish rest, by omega⟩
    let b : Fin (n+1) := ⟨j, by omega⟩
    exact max_le (ih ok.2 pass.2) ((leTest (t a b) p q hq pass.1.1.1 pass.1.1.2).mp pass.1.2)

theorem ratio_and_area (w h t s x : ℚ) (hs : 0 < s) :
    (w*x/s)*(h*s/t) = w*h*x/t ∧
    max ((w*x/s)/(h*s/t)) ((h*s/t)/(w*x/s)) =
      max ((w*t*x)/(h*s^2)) ((h*s^2)/(w*t*x)) := by
  constructor
  · calc
      _ = (w*h*x/t)*(s/s) := by ring
      _ = _ := by rw [div_self hs.ne', mul_one]
  · congr 1 <;> simp only [div_eq_mul_inv, mul_inv_rev, inv_inv, pow_two] <;> ring

/-- The largest width-to-height ratio occurs at the greatest child weight;
the largest inverse ratio occurs at the least. -/
theorem extremes (a b lo x hi : ℚ) (ha : 0 < a) (hb : 0 < b) (hl : 0 < lo)
    (left : lo ≤ x) (right : x ≤ hi) :
    max (a*x/b) (b/(a*x)) ≤ max (a*hi/b) (b/(a*lo)) := by
  apply max_le_max
  · exact div_le_div_of_nonneg_right (mul_le_mul_of_nonneg_left right ha.le) hb.le
  · exact div_le_div_of_nonneg_left hb.le (mul_pos ha hl) (mul_le_mul_of_nonneg_left left ha.le)

theorem extremes_exact {n : Nat} (w : Fin n → ℚ) (lo hi : Fin n)
    (a b cap : ℚ) (ha : 0 < a) (hb : 0 < b) (hl : 0 < w lo)
    (limits : ∀ i, w lo ≤ w i ∧ w i ≤ w hi) :
    max (a*w hi/b) (b/(a*w lo)) ≤ cap ↔
    ∀ i, max (a*w i/b) (b/(a*w i)) ≤ cap := by
  constructor
  · intro bound i
    exact (extremes a b (w lo) (w i) (w hi) ha hb hl (limits i).1 (limits i).2).trans bound
  · intro bound
    exact max_le ((le_max_left _ _).trans (bound hi)) ((le_max_right _ _).trans (bound lo))

theorem unitLower (row : RatCost) (xs : List Nat) : 1 ≤ worst row xs := by
  induction xs with
  | nil => rfl
  | cons j rest ih => exact ih.trans (le_max_left _ _)

theorem bellmanLower (n : Nat) (row : RatCost) (d : Nat → ℚ) (base : d 0 ≤ 1)
    (step : ∀ i j : Fin (n+1), i < j → d j ≤ max (d i) (row i j))
    (xs : List Nat) (ok : legal n xs = true) : d (finish xs) ≤ worst row xs := by
  induction xs with
  | nil => exact base
  | cons j rest ih =>
    simp only [legal, Bool.and_eq_true, decide_eq_true_eq] at ok
    let a : Fin (n+1) := ⟨finish rest, by omega⟩
    let b : Fin (n+1) := ⟨j, by omega⟩
    have bound : d j ≤ max (d (finish rest)) (row (finish rest) j) := step a b ok.1.1
    exact bound.trans (max_le_max_right _ (ih ok.2))

theorem endpoint_witness (n : Nat) (row : RatCost) (d : Nat → ℚ)
    (base : d 0 ≤ 1) (step : ∀ i j : Fin (n+1), i < j → d j ≤ max (d i) (row i j))
    (chosen : List Nat) (ok : legal n chosen = true) (ends : finish chosen = n)
    (tight : worst row chosen = d n) :
    legal n chosen = true ∧ finish chosen = n ∧
    ∀ xs, legal n xs = true → finish xs = n → worst row chosen ≤ worst row xs := by
  refine ⟨ok, ends, ?_⟩
  intro xs legalXs finishXs
  rw [tight, ← finishXs]
  exact bellmanLower n row d base step xs legalXs

/-- Any k nonempty rows whose lengths sum to n contain a row no longer
than floor(n/k), and another no shorter than ceil(n/k), using the defining
division inequalities. This bounds every equal-area strip partition. -/
theorem uniformExtremes (k n q long : Nat) (sizes : Fin k → Nat)
    (total : ∑ i, sizes i = n)
    (below : n < k*(q+1)) (above : k*(long-1) < n) :
    (∃ i, sizes i ≤ q) ∧ (∃ i, long ≤ sizes i) := by
  constructor
  · by_contra! no
    have tooLarge : ∑ i : Fin k, (q+1) ≤ ∑ i, sizes i :=
      Finset.sum_le_sum (fun i _ => by have hi := no i; omega)
    simp [total] at tooLarge
    omega
  · by_contra! no
    have tooSmall : ∑ i, sizes i ≤ ∑ _i : Fin k, (long-1) :=
      Finset.sum_le_sum (fun i _ => by have hi := no i; omega)
    simp [total] at tooSmall
    omega

theorem uniformBound (k n q long : Nat) (sizes : Fin k → Nat) (a cap : ℚ)
    (total : ∑ i, sizes i = n) (below : n < k*(q+1)) (above : k*(long-1) < n)
    (positive : ∀ i, 0 < sizes i) (ha : 0 < a)
    (bound : ∀ i, max (a/(sizes i : ℚ)^2) ((sizes i : ℚ)^2/a) ≤ cap) :
    max (a/(q : ℚ)^2) ((long : ℚ)^2/a) ≤ cap := by
  obtain ⟨⟨i, hi⟩, ⟨j,hj⟩⟩ := uniformExtremes k n q long sizes total below above
  have small : (sizes i : ℚ) ≤ q := by exact_mod_cast hi
  have big : (long : ℚ) ≤ sizes j := by exact_mod_cast hj
  have pos : (0 : ℚ) < sizes i := by exact_mod_cast positive i
  apply max_le
  · apply le_trans _ ((le_max_left _ _).trans (bound i))
    apply div_le_div_of_nonneg_left ha.le (sq_pos_of_pos pos)
    exact pow_le_pow_left₀ pos.le small 2
  · apply le_trans _ ((le_max_right _ _).trans (bound j))
    apply div_le_div_of_nonneg_right _ ha.le
    exact pow_le_pow_left₀ (by positivity) big 2

theorem uniformBalanced_minimax (k n q long : Nat) (alt chosen : Fin k → Nat) (a cap : ℚ)
    (total : ∑ i, alt i = n) (below : n < k*(q+1)) (above : k*(long-1) < n)
    (positive : ∀ i, 0 < alt i) (hq : 0 < q) (ha : 0 < a)
    (balanced : ∀ i, q ≤ chosen i ∧ chosen i ≤ long)
    (bound : ∀ i, max (a/(alt i : ℚ)^2) ((alt i : ℚ)^2/a) ≤ cap) :
    ∀ i, max (a/(chosen i : ℚ)^2) ((chosen i : ℚ)^2/a) ≤ cap := by
  intro i
  apply le_trans _ (uniformBound k n q long alt a cap total below above positive ha bound)
  apply max_le_max
  · have left : (q : ℚ) ≤ chosen i := by exact_mod_cast (balanced i).1
    have pos : (0 : ℚ) < q := by exact_mod_cast hq
    exact div_le_div_of_nonneg_left ha.le (sq_pos_of_pos pos) (pow_le_pow_left₀ pos.le left 2)
  · have right : (chosen i : ℚ) ≤ long := by exact_mod_cast (balanced i).2
    exact div_le_div_of_nonneg_right (pow_le_pow_left₀ (by positivity) right 2) ha.le

end TreemapStrips
