import ProcessArrangement
import Mathlib.Data.List.Sort

/-! Exact display-order objectives for endpoint-alternation charts and symmetric
matrices. Sizes and prices are unbounded natural numbers. -/
namespace OrderedLayouts
open ProcessArrangement

def inside (a b x : Nat) : Prop := (a < x ∧ x < b) ∨ (b < x ∧ x < a)
instance (a b x) : Decidable (inside a b x) := inferInstanceAs (Decidable (_ ∨ _))
def alt (a b c d : Nat) : Prop := (inside a b c ↔ ¬inside a b d)
instance (a b c d) : Decidable (alt a b c d) := inferInstanceAs (Decidable (_ ↔ _))

set_option maxHeartbeats 2000000 in
/-- Of the three possible pairings of four different endpoints on a line
or around a circle, precisely one alternates. -/
theorem oneMatching {a b c d : Nat} (ab : a ≠ b) (ac : a ≠ c) (ad : a ≠ d)
    (bc : b ≠ c) (bd : b ≠ d) (cd : c ≠ d) :
    (alt a b c d ∧ ¬alt a c b d ∧ ¬alt a d b c) ∨
    (¬alt a b c d ∧ alt a c b d ∧ ¬alt a d b c) ∨
    (¬alt a b c d ∧ ¬alt a c b d ∧ alt a d b c) := by
  rcases lt_or_gt_of_ne ab with h | h <;> rcases lt_or_gt_of_ne ac with i | i <;>
    rcases lt_or_gt_of_ne ad with j | j <;> rcases lt_or_gt_of_ne bc with k | k <;>
    rcases lt_or_gt_of_ne bd with l | l <;> rcases lt_or_gt_of_ne cd with m | m <;>
    first | omega | simp [alt,inside,h,i,j,k,l,m,lt_asymm h,lt_asymm i,lt_asymm j,lt_asymm k,lt_asymm l,lt_asymm m]

structure Quartet where
  a : Nat
  b : Nat
  c : Nat
  d : Nat
  ab : Nat
  ac : Nat
  ad : Nat

def crossing (q : Quartet) (r : Nat → Nat) : Nat :=
  (if alt (r q.a) (r q.b) (r q.c) (r q.d) then q.ab else 0) +
  (if alt (r q.a) (r q.c) (r q.b) (r q.d) then q.ac else 0) +
  (if alt (r q.a) (r q.d) (r q.b) (r q.c) then q.ad else 0)

def distinct (q : Quartet) (r : Nat → Nat) :=
  r q.a ≠ r q.b ∧ r q.a ≠ r q.c ∧ r q.a ≠ r q.d ∧
    r q.b ≠ r q.c ∧ r q.b ≠ r q.d ∧ r q.c ≠ r q.d

def floor (q : Quartet) := min q.ab (min q.ac q.ad)

theorem matchingFloor (q : Quartet) (r : Nat → Nat) (legal : distinct q r) :
    floor q ≤ crossing q r := by
  obtain ⟨ab,ac,ad,bc,bd,cd⟩ := legal
  rcases oneMatching ab ac ad bc bd cd with ⟨h,i,j⟩ | ⟨h,i,j⟩ | ⟨h,i,j⟩ <;>
    simp [crossing,h,i,j,floor]

def crossings (qs : List Quartet) (r : Nat → Nat) := (qs.map (fun q => crossing q r)).sum
def quartetFloor (qs : List Quartet) := (qs.map floor).sum

theorem quartetBound (qs : List Quartet) (r : Nat → Nat)
    (legal : ∀ q ∈ qs, distinct q r) : quartetFloor qs ≤ crossings qs r := by
  induction qs with
  | nil => rfl
  | cons q qs ih =>
    exact Nat.add_le_add (matchingFloor q r (legal q List.mem_cons_self))
      (ih (fun a h => legal a (List.mem_cons_of_mem _ h)))

/-- Adding a new final row v introduces exactly one authored-order inversion
for each previously placed node with an authored index greater than v. -/
def inversions : List Nat → Nat
  | [] => 0
  | v :: vs => inversions vs + vs.countP (fun u => v < u)

def matrixCost (flows groups : List Pair) (move : Nat) (vs : List Nat) :=
  rawObjective flows groups (fun _ _ => 0) vs + move * inversions vs

def MatrixStep (n : Nat) (pairs : List Pair) (move : Nat) (D : Nat → Nat) (m v : Nat) :=
  m.testBit v = false → D (m ||| 2^v) ≤ D m + cut pairs (m ||| 2^v)
    + move * (members n m).countP (fun u => v < u)

instance (n) (pairs) (move) (D) (m v) : Decidable (MatrixStep n pairs move D m v) :=
  inferInstanceAs (Decidable (_ → _))

theorem matrixDual (n : Nat) (pairs : List Pair) (move : Nat) (D : Nat → Nat)
    (zero : D 0 = 0) (steps : ∀ m < 2^n, ∀ v < n, MatrixStep n pairs move D m v)
    (vs : List Nat) (hn : vs.Nodup) (hb : ∀ v ∈ vs, v < n) :
    D (mask vs) ≤ prefixCost pairs (fun _ _ => 0) vs + move * inversions vs := by
  induction vs with
  | nil => simp [mask, prefixCost, inversions, zero]
  | cons v vs ih =>
    obtain ⟨hv,ht⟩ := List.nodup_cons.mp hn
    have hb' : ∀ x ∈ vs, x < n := fun x hx => hb x (List.mem_cons_of_mem _ hx)
    have h := steps (mask vs) (mask_lt n vs hb') v (hb v List.mem_cons_self) (by simp [mem_mask,hv])
    have cnt := (members_perm n vs ht hb').countP_eq (fun u => decide (v < u))
    rw [cnt] at h
    have prior := ih ht hb'
    simp only [mask,prefixCost,inversions,Nat.mul_add,Nat.add_zero] at *
    omega

/-- A feasible Bellman table and a tight displayed witness prove the global
matrix optimum for any number of vertices, including mixed inversion prices. -/
theorem matrixOptimal (n : Nat) (flows groups : List Pair) (move : Nat) (D : Nat → Nat)
    (winner : List Nat) (legal : winner.Perm (List.range n))
    (valid : groupEndpoints groups winner) (zero : D 0 = 0)
    (steps : ∀ m < 2^n, ∀ v < n, MatrixStep n (flows ++ groups) move D m v)
    (tight : D (mask winner) = matrixCost flows groups move winner + groupOffset groups) :
    ∀ vs, vs.Perm (List.range n) → matrixCost flows groups move winner ≤ matrixCost flows groups move vs := by
  intro vs hp
  have hn := hp.nodup_iff.mpr List.nodup_range
  have p := hp.trans legal.symm
  have h := matrixDual n (flows ++ groups) move D zero steps vs hn (fun v hv => List.mem_range.mp (hp.mem_iff.mp hv))
  have ok : groupEndpoints groups vs := fun e he =>
    let ⟨a,b,ne⟩ := valid e he
    ⟨p.mem_iff.mpr a,p.mem_iff.mpr b,ne⟩
  rw [mask_perm p, tight,cut_decomposition _ _ vs hn,objective_with_offset _ _ _ vs hn ok] at h
  unfold matrixCost
  unfold matrixCost at h
  omega

def circleCost (qs : List Quartet) (price drift : Nat) (vs : List Nat) :=
  price * crossings qs (fun v => rank v vs) + drift * inversions vs

def quartetOK (n : Nat) (q : Quartet) := q.a < q.b ∧ q.b < q.c ∧ q.c < q.d ∧ q.d < n
instance (n q) : Decidable (quartetOK n q) := inferInstanceAs (Decidable (_ ∧ _))

theorem orderFloor (n : Nat) (qs : List Quartet) (price drift : Nat)
    (valid : ∀ q ∈ qs, quartetOK n q) (vs : List Nat) (perm : vs.Perm (List.range n)) :
    price * quartetFloor qs ≤ circleCost qs price drift vs := by
  have hn := perm.nodup_iff.mpr List.nodup_range
  have mem (i : Nat) (h : i < n) : i ∈ vs := perm.mem_iff.mpr (List.mem_range.mpr h)
  have separate : ∀ q ∈ qs, distinct q (fun v => rank v vs) := by
    intro q hq
    obtain ⟨a,b,c,d⟩ := valid q hq
    unfold distinct
    repeat' constructor
    all_goals apply distinct_ranks hn <;> first | apply mem; omega | omega
  exact Nat.le_add_right_of_le (Nat.mul_le_mul_left price (quartetBound qs _ separate))

/-- Minimum total distance between all pairs in a complete block. -/
def triangle : Nat → Nat
  | 0 => 0
  | k+1 => triangle k + (k+1)
def compact : Nat → Nat
  | 0 => 0
  | k+1 => compact k + triangle k
def fromRow (x : Nat) (xs : List Nat) := (xs.map (distance x)).sum
def allPairs : List Nat → Nat
  | [] => 0
  | x :: xs => fromRow x xs + allPairs xs

private theorem sameSum {a b : List Nat} (h : a.Perm b) : a.sum = b.sum := by
  induction h with
  | nil => rfl
  | cons x _ ih => simp [ih]
  | swap x y xs => simp; omega
  | trans _ _ a b => exact a.trans b

theorem pairPermutation {a b : List Nat} (h : a.Perm b) : allPairs a = allPairs b := by
  induction h with
  | nil => rfl
  | cons x hp ih => simp only [allPairs,fromRow,ih,sameSum (hp.map (distance x))]
  | swap x y xs => simp [allPairs,fromRow,distance]; omega
  | trans _ _ a b => exact a.trans b

private theorem otherRows (x y : Nat) (xs : List Nat) (hxy : x < y)
    (ys : ∀ z ∈ xs, y < z) : fromRow y xs + xs.length ≤ fromRow x xs := by
  induction xs with
  | nil => simp [fromRow]
  | cons z zs ih =>
    have hz := ys z List.mem_cons_self
    specialize ih (fun j hj => ys j (List.mem_cons_of_mem _ hj))
    simp only [fromRow,List.map_cons,List.sum_cons,List.length_cons,distance] at *
    omega

private theorem fromSorted (x : Nat) (xs : List Nat) (sorted : (x :: xs).Pairwise (· < ·)) :
    triangle xs.length ≤ fromRow x xs := by
  induction xs generalizing x with
  | nil => simp [triangle,fromRow]
  | cons y ys ih =>
    obtain ⟨xall,rest⟩ := List.pairwise_cons.mp sorted
    have xy := xall y List.mem_cons_self
    have hy := (List.pairwise_cons.mp rest).1
    have ex := otherRows x y ys xy hy
    have lo := ih y rest
    simp only [triangle,List.length_cons,fromRow,List.map_cons,List.sum_cons,distance] at *
    omega

private theorem compactSorted (xs : List Nat) (sorted : xs.Pairwise (· < ·)) :
    compact xs.length ≤ allPairs xs := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    have a := ih (List.pairwise_cons.mp sorted).2
    have b := fromSorted x xs sorted
    simp only [List.length_cons,compact,allPairs]
    omega

theorem cliqueFloor (rows : List Nat) (hn : rows.Nodup) : compact rows.length ≤ allPairs rows := by
  let sorted := rows.mergeSort (fun a b => decide (a ≤ b))
  have perm : sorted.Perm rows := List.mergeSort_perm _ _
  have le : sorted.Pairwise (· ≤ ·) := List.pairwise_mergeSort' (· ≤ ·) rows
  have ne : sorted.Pairwise (· ≠ ·) := perm.nodup_iff.mpr hn
  have lt : sorted.Pairwise (· < ·) := (List.pairwise_and_iff.mpr ⟨le,ne⟩).imp (fun h => by omega)
  simpa only [perm.length_eq,pairPermutation perm] using compactSorted sorted lt

/-- Independent, factorial reference for small positive-gap certificates. -/
theorem checkedInterval {n lo hi : Nat} (score : List Nat → Nat) (winner : List Nat)
    (ok : winner.Perm (List.range n)) (attain : score winner = hi)
    (lower : ((List.range n).permutations'.all fun p => decide (lo ≤ score p)) = true) :
    (winner.Perm (List.range n) ∧ score winner = hi) ∧
    ∀ p, p.Perm (List.range n) → lo ≤ score p := by
  exact ⟨⟨ok,attain⟩,fun p h => of_decide_eq_true (List.all_eq_true.mp lower p (List.mem_permutations'.mpr h))⟩

end OrderedLayouts
