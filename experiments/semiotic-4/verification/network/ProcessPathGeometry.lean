import ProcessClearance
import Mathlib.Data.Nat.Choose.Basic
import Mathlib.Data.Fintype.Card

/-! Arbitrary finite process Sankeys with adjacent transfer endpoints.
The definitions of `crosses`, `covers` and `score` are shared with the timed
process replay checker. Time extents are independent for every transfer and
activity. All heights may be translated by a common vertical origin. -/
namespace ProcessPathGeometry
open ProcessClearance

abbrev Lanes := Nat → Nat

def Adjacent (a b : Nat) : Prop := a + 1 = b ∨ b + 1 = a

def height (origin : ℚ) (rank : Nat) : ℚ := origin + 56 * rank

/-- Pixel sides of a straight, constant-width ribbon. -/
def shape (row : Lanes) (origin : ℚ) (e : Ribbon) : Prop :=
    ∃ w : ℚ, 0 ≤ w ∧ w ≤ 7 ∧
      e.topL = height origin (row e.source) - w ∧
      e.bottomL = height origin (row e.source) + w ∧
      e.topR = height origin (row e.target) - w ∧
      e.bottomR = height origin (row e.target) + w

def placed (row : Lanes) (origin : ℚ) (e : Ribbon) : Prop :=
  e.left < e.right ∧ Adjacent (row e.source) (row e.target) ∧ shape row origin e

def placedBand (row : Lanes) (origin : ℚ) (b : Band) : Prop :=
  b.top = height origin (row b.id) - 7 ∧ b.bottom = height origin (row b.id) + 7

private theorem intervalBounds {e : Ribbon} {x a b lo hi : ℚ}
    (duration : e.left < e.right) (left : e.left ≤ x) (right : x ≤ e.right)
    (al : lo ≤ a) (ar : a ≤ hi) (bl : lo ≤ b) (br : b ≤ hi) :
    lo ≤ atX e a b x ∧ atX e a b x ≤ hi := by
  let s := (x - e.left) / (e.right - e.left)
  have den : 0 < e.right - e.left := sub_pos.mpr duration
  have s₀ : 0 ≤ s := div_nonneg (sub_nonneg.mpr left) den.le
  have s₁ : s ≤ 1 := (div_le_one₀ den).mpr (sub_le_sub_right right _)
  have hh := affine_bounds a b s s₀ s₁
  have hEq : atX e a b x = (1-s)*a + s*b := by unfold atX; dsimp [s]; ring
  rw [hEq]
  exact ⟨(le_min al bl).trans hh.1, hh.2.trans (max_le ar br)⟩

private theorem hMono (o : ℚ) : StrictMono (height o) := by
  intro a b h
  have h' : (a : ℚ) < b := by exact_mod_cast h
  unfold height
  linarith

private theorem centerBounds {row : Lanes} {o : ℚ} {e : Ribbon} {x : ℚ}
    (p : placed row o e) (l : e.left ≤ x) (r : x ≤ e.right) :
    height o (min (row e.source) (row e.target)) ≤ center e x ∧
    center e x ≤ height o (max (row e.source) (row e.target)) := by
  obtain ⟨d, _, w, _, _, a, b, c, f⟩ := p
  unfold center
  rw [a, b, c, f]
  have midpoint (z : ℚ) : (z-w + (z+w))/2 = z := by ring
  rw [midpoint, midpoint]
  apply intervalBounds d l r <;> apply (hMono o).monotone
  · exact min_le_left _ _
  · exact le_max_left _ _
  · exact min_le_right _ _
  · exact le_max_right _ _

private theorem separateIntervals {a b c d : Nat}
    (ab : Adjacent a b) (cd : Adjacent c d) (ac : a ≠ c) (ad : a ≠ d)
    (bc : b ≠ c) (bd : b ≠ d) :
    max a b < min c d ∨ max c d < min a b := by
  rcases ab with h | h <;> rcases cd with h' | h' <;> omega

/-- Every pair in the exact process replay scorer returns false. Shared
endpoints, time clipping, and either travel direction are included. -/
theorem noCrossing {row : Lanes} (injective : Function.Injective row)
    {o : ℚ} {e f : Ribbon} (pe : placed row o e) (pf : placed row o f) :
    crosses e f = false := by
  simp only [crosses, decide_eq_false_iff_not]
  rintro ⟨ss, st, ts, tt, overlap, inversion⟩
  let l := max e.left f.left
  let r := min e.right f.right
  have separated := separateIntervals pe.2.1 pf.2.1 (injective.ne ss) (injective.ne st)
    (injective.ne ts) (injective.ne tt)
  have el : e.left ≤ l := le_max_left _ _
  have fl : f.left ≤ l := le_max_right _ _
  have er : r ≤ e.right := min_le_left _ _
  have fr : r ≤ f.right := min_le_right _ _
  have lr : l ≤ r := overlap.le
  have a := centerBounds pe el (lr.trans er)
  have b := centerBounds pf fl (lr.trans fr)
  have c := centerBounds pe (el.trans lr) er
  have d := centerBounds pf (fl.trans lr) fr
  change (center e l - center f l < 0 ∧ 0 < center e r - center f r) ∨
    (center e r - center f r < 0 ∧ 0 < center e l - center f l) at inversion
  rcases separated with sep | sep <;> have gap := hMono o sep <;>
    rcases inversion with v | v <;> linarith [a.1, a.2, b.1, b.2, c.1, c.2, d.1, d.2]

private theorem pitchGap {a b : Nat} (o : ℚ) (lt : a < b) :
    height o a + 14 ≤ height o b := by
  have step : (a : ℚ) + 1 ≤ b := by exact_mod_cast lt
  unfold height
  linarith

/-- A distinct band lies outside the entire strip swept by the ribbon.
The lane pitch is 56; the greatest combined half-width is 14. -/
theorem noCover {row : Lanes} (injective : Function.Injective row)
    {o : ℚ} {e : Ribbon} {b : Band} (pe : placed row o e) (pb : placedBand row o b) :
    covers e b = false := by
  simp only [covers, decide_eq_false_iff_not]
  rintro ⟨src, dst, overlap, top, bot⟩
  obtain ⟨dur, adj, w, w₀, w₁, tl, bl, tr, br⟩ := pe
  have bs := injective.ne src
  have bt := injective.ne dst
  have sides : (row e.source < row b.id ∧ row e.target < row b.id) ∨
      (row b.id < row e.source ∧ row b.id < row e.target) := by
    rcases adj with h | h <;> omega
  let l := max e.left b.left
  let r := min e.right b.right
  have el : e.left ≤ l := le_max_left _ _
  have er : r ≤ e.right := min_le_left _ _
  have lr : l ≤ r := overlap.le
  rcases sides with ⟨s, t⟩ | ⟨s, t⟩
  · have gs := pitchGap o s
    have gt := pitchGap o t
    have left : e.bottomL ≤ b.top := by rw [bl,pb.1]; linarith
    have right : e.bottomR ≤ b.top := by rw [br,pb.1]; linarith
    have h (x : ℚ) (xl : e.left ≤ x) (xr : x ≤ e.right) :
        atX e e.bottomL e.bottomR x ≤ b.top :=
      (intervalBounds dur xl xr (min_le_left _ _) left (min_le_right _ _) right).2
    exact (not_lt_of_ge (max_le (h l el (lr.trans er)) (h r (el.trans lr) er))) bot
  · have gs := pitchGap o s
    have gt := pitchGap o t
    have left : b.bottom ≤ e.topL := by rw [tl,pb.2]; linarith
    have right : b.bottom ≤ e.topR := by rw [tr,pb.2]; linarith
    have h (x : ℚ) (xl : e.left ≤ x) (xr : x ≤ e.right) :
        b.bottom ≤ atX e e.topL e.topR x :=
      (intervalBounds dur xl xr left (le_max_left _ _) right (le_max_right _ _)).1
    exact (not_lt_of_ge (le_min (h l el (lr.trans er)) (h r (el.trans lr) er))) top

/-- A universal result over finite networks of arbitrary size. The two
components are the actual integer scores used by the replay checker. -/
theorem zeroGeometry {row : Lanes} (injective : Function.Injective row) {o : ℚ}
    (es : List Ribbon) (bs : List Band) (he : ∀ e ∈ es, placed row o e)
    (hb : ∀ b ∈ bs, placedBand row o b) : score es bs = (0, 0) := by
  induction es with
  | nil => rfl
  | cons e es ih =>
    have tail := ih (fun t ht => he t (List.mem_cons_of_mem _ ht))
    have first := he e List.mem_cons_self
    have pc : es.countP (crosses e) = 0 := List.countP_eq_zero.mpr (fun f hf =>
      Bool.eq_false_iff.mp (noCrossing injective first (he f (List.mem_cons_of_mem _ hf))))
    have cov : bs.countP (covers e) = 0 := List.countP_eq_zero.mpr (fun b h =>
      Bool.eq_false_iff.mp (noCover injective first (hb b h)))
    simpa [score, pairCrossings, pc, cov] using tail

/-- The exact input-time scorer, including its normalization by the greatest
transfer value and its incident activity intervals. The permutation is extended
to an injection on naturals; only actual node IDs occur in the scorer. -/
theorem zeroTimeScore (rows : List Nat) (es : List Transfer) (row : Lanes)
    (injective : Function.Injective row)
    (ranks : ∀ i < rows.length, rows[i]?.getD 0 = row i)
    (valid : ∀ e ∈ es, e.source < rows.length ∧ e.target < rows.length ∧
      e.start < e.finish ∧ 0 < e.amount ∧ Adjacent (row e.source) (row e.target)) :
    timeScore rows es = (0, 0) := by
  unfold timeScore
  apply zeroGeometry (row := row) (o := 0) injective
  · intro r hr
    obtain ⟨e, mem, rfl⟩ := List.mem_map.mp hr
    obtain ⟨src, dst, dur, pos, adj⟩ := valid e mem
    let amounts := es.map Transfer.amount
    have member : e.amount ∈ amounts := List.mem_map_of_mem mem
    have nonempty := List.ne_nil_of_mem member
    have bounded : e.amount ≤ amounts.max?.getD 1 := by
      rw [List.max?_eq_some_max nonempty]
      exact List.le_max_of_mem member
    have large : (0 : ℚ) < amounts.max?.getD 1 := by exact_mod_cast pos.trans_le bounded
    have enough : (e.amount : ℚ) ≤ amounts.max?.getD 1 := by exact_mod_cast bounded
    refine ⟨by change (e.start : ℚ) < e.finish; exact_mod_cast dur, adj, (7 * (e.amount : ℚ)) / amounts.max?.getD 1,
      div_nonneg (by positivity) large.le, (div_le_iff₀ large).mpr (by linarith), ?_⟩
    simp [height, amounts, ranks _ src, ranks _ dst]
  · intro b hb
    obtain ⟨i, hi, rfl⟩ := List.mem_map.mp hb
    simp [placedBand, height, ranks i (List.mem_range.mp hi)]

def span (row : Lanes) : List Transfer → Nat
  | [] => 0
  | e :: es => e.amount * (max (row e.source) (row e.target) -
      min (row e.source) (row e.target)) + span row es

/-- Every transfer between distinct nodes must traverse at least one rank
step in every legal order, regardless of its time, direction or amount. -/
theorem spanLowerBound {row : Lanes} (injective : Function.Injective row)
    (es : List Transfer) (valid : ∀ e ∈ es, e.source ≠ e.target) :
    (es.map Transfer.amount).sum ≤ span row es := by
  induction es with
  | nil => rfl
  | cons e es ih =>
    have distinct := injective.ne (valid e List.mem_cons_self)
    have step : 1 ≤ max (row e.source) (row e.target) - min (row e.source) (row e.target) := by omega
    have paid := Nat.mul_le_mul_left e.amount step
    simp only [Nat.mul_one] at paid
    exact Nat.add_le_add paid (ih (fun x h => valid x (List.mem_cons_of_mem _ h)))

theorem adjacentSpan {row : Lanes} (es : List Transfer)
    (adjacent : ∀ e ∈ es, Adjacent (row e.source) (row e.target)) :
    span row es = (es.map Transfer.amount).sum := by
  induction es with
  | nil => rfl
  | cons e es ih =>
    have unit : max (row e.source) (row e.target) - min (row e.source) (row e.target) = 1 := by
      rcases adjacent e List.mem_cons_self with h | h <;> omega
    simp [span, unit, ih (fun x h => adjacent x (List.mem_cons_of_mem _ h))]

private def sumBelow (f : Nat → Nat) : Nat → Nat
  | 0 => 0
  | k+1 => sumBelow f k + f k

private theorem sumBelowMono {f g : Nat → Nat} (k : Nat) (h : ∀ i < k, f i ≤ g i) :
    sumBelow f k ≤ sumBelow g k := by
  induction k with
  | zero => rfl
  | succ k ih =>
    exact Nat.add_le_add (ih (fun i hi => h i (by omega))) (h k (by omega))

/-- Intervening rows summed once per unordered same-group pair. For the member
in position j of the sorted group, d indexes its earlier members backwards. -/
def groupGaps (k : Nat) (r : Nat → Nat) : Nat :=
  sumBelow (fun j => sumBelow (fun d => r j - r (j - (d+1)) - 1) j) k

private theorem increasingSteps (r : Nat → Nat) (incr : StrictMono r) (i s : Nat) :
    r i + s ≤ r (i+s) := by
  induction s with
  | zero => simp
  | succ s ih =>
    have h := incr (Nat.lt_succ_self (i+s))
    change r i + (s+1) ≤ r (i+s).succ
    omega

private theorem sumIndices (j : Nat) : sumBelow id j = j.choose 2 := by
  induction j with
  | zero => rfl
  | succ j ih => simp [sumBelow, Nat.choose_succ_succ, ih, Nat.add_comm]

private theorem sumPairs (k : Nat) : sumBelow (fun j => j.choose 2) k = k.choose 3 := by
  induction k with
  | zero => rfl
  | succ k ih => simp [sumBelow, Nat.choose_succ_succ, ih, Nat.add_comm]

/-- Every group of k distinct members costs at least choose(k,3): each triple
forces its middle member between the two outer ones. -/
theorem groupLowerBound (k : Nat) (r : Nat → Nat) (incr : StrictMono r) :
    k.choose 3 ≤ groupGaps k r := by
  unfold groupGaps
  rw [← sumPairs]
  apply sumBelowMono
  intro j _
  rw [← sumIndices]
  apply sumBelowMono
  intro d hd
  have steps := increasingSteps r incr (j - (d+1)) (d+1)
  have eqn : j - (d+1) + (d+1) = j := by omega
  rw [eqn] at steps
  change d ≤ _
  omega

/-- A group occupying k consecutive lanes attains the lower bound at every
starting position. -/
theorem contiguousGroupGaps (k offset : Nat) :
    groupGaps k (fun i => offset+i) = k.choose 3 := by
  apply Nat.le_antisymm _ (groupLowerBound k _ (by intro a b h; dsimp; omega))
  unfold groupGaps
  rw [← sumPairs]
  apply sumBelowMono
  intro j _
  rw [← sumIndices]
  apply sumBelowMono
  intro d hd
  change offset+j - (offset+(j-(d+1))) - 1 ≤ d
  omega

/-- Two fixed transfers join 0 to 1 and 0 to 2. Each of m remaining
transfers goes from 0 to 1 (false) or from 0 to 3 (true). -/
def unitPossible {m : Nat} (endpoints : Fin m → Bool) : Prop :=
  ∃ row : Lanes, Function.Injective row ∧ Adjacent (row 0) (row 1) ∧
    Adjacent (row 0) (row 2) ∧
    ∀ i, Adjacent (row 0) (row (if endpoints i then 3 else 1))

theorem unitPossible_iff {m : Nat} (endpoints : Fin m → Bool) :
    unitPossible endpoints ↔ ∀ i, endpoints i = false := by
  constructor
  · rintro ⟨row, inj, p, q, tails⟩ i
    cases h : endpoints i with
    | false => rfl
    | true =>
      have s := tails i
      simp [h] at s
      have ab : row 1 ≠ row 2 := inj.ne (by decide)
      have ac : row 1 ≠ row 3 := inj.ne (by decide)
      have bc : row 2 ≠ row 3 := inj.ne (by decide)
      rcases p with hp | hp <;> rcases q with hq | hq <;> rcases s with hs | hs <;> omega
  · intro all
    let row : Nat ≃ Nat := Equiv.swap 0 1
    refine ⟨row, row.injective, ?_, ?_, ?_⟩
    · unfold Adjacent; decide +kernel
    · unfold Adjacent; decide +kernel
    · intro i
      rw [all i]
      unfold Adjacent; decide +kernel

/-- In a deterministic edge-record query model, even a positive instance with
four nodes and m+2 transfers requires at least m distinct edge inspections.
A sound transcript on the all-duplicate input must distinguish each possible
third neighbor. This lower bound is for certifying unit span attainability. -/
theorem inspectionLowerBound {m : Nat} (seen : List (Fin m))
    (sound : ∀ endpoints : Fin m → Bool, (∀ i ∈ seen, endpoints i = false) →
      unitPossible endpoints) : m ≤ seen.length := by
  have every (i : Fin m) : i ∈ seen := by
    by_contra missed
    let changed := fun j : Fin m => decide (j = i)
    have agrees : ∀ j ∈ seen, changed j = false := by
      intro j known
      have ne : j ≠ i := fun eqn => missed (eqn ▸ known)
      simp [changed, ne]
    have equal := (unitPossible_iff changed).mp (sound changed agrees) i
    simp [changed] at equal
  have all : seen.toFinset = Finset.univ := by ext i; simp [every i]
  have bound := seen.toFinset_card_le
  simpa [all] using bound

/-- If a band is active for the whole transfer, exactly the strictly
intermediate lanes incur a cover. This holds for arbitrary endpoint ranks and
any permitted width, including endpoint contact and either direction. -/
theorem fullBandCover {row : Lanes} (injective : Function.Injective row) {o : ℚ}
    {e : Ribbon} {b : Band} (dur : e.left < e.right) (sh : shape row o e)
    (pb : placedBand row o b) (starts : b.left ≤ e.left) (ends : e.right ≤ b.right) :
    covers e b = true ↔ min (row e.source) (row e.target) < row b.id ∧
      row b.id < max (row e.source) (row e.target) := by
  have atLeft (a z : ℚ) : atX e a z e.left = a := by simp [atX]
  have atRight (a z : ℚ) : atX e a z e.right = z := by
    simp [atX, ne_of_gt (sub_pos.mpr dur)]
  simp only [covers, decide_eq_true_eq, max_eq_left starts, min_eq_left ends, atLeft, atRight]
  obtain ⟨w, nonneg, width, tl, bl, tr, br⟩ := sh
  rw [tl, tr, bl, br, pb.1, pb.2, min_lt_iff, lt_max_iff]
  constructor
  · rintro ⟨hs, ht, _, upper, lower⟩
    have ns := injective.ne hs
    have nt := injective.ne ht
    constructor
    · by_contra! h
      have s : row b.id < row e.source := by omega
      have t : row b.id < row e.target := by omega
      have gs := pitchGap o s
      have gt := pitchGap o t
      rcases upper with h | h <;> linarith
    · by_contra! h
      have s : row e.source < row b.id := by omega
      have t : row e.target < row b.id := by omega
      have gs := pitchGap o s
      have gt := pitchGap o t
      rcases lower with h | h <;> linarith
  · rintro ⟨lo, hi⟩
    have a : (row e.source < row b.id ∧ row b.id < row e.target) ∨
        (row e.target < row b.id ∧ row b.id < row e.source) := by omega
    have ns : e.source ≠ b.id := fun h => by rw [h] at a; rcases a with h | h <;> omega
    have nt : e.target ≠ b.id := fun h => by rw [h] at a; rcases a with h | h <;> omega
    refine ⟨ns,nt,dur,?_⟩
    rcases a with ⟨s,t⟩ | ⟨s,t⟩ <;> have gs := hMono o s <;> have gt := hMono o t
    · exact ⟨Or.inl (by linarith), Or.inr (by linarith)⟩
    · exact ⟨Or.inr (by linarith), Or.inl (by linarith)⟩

private theorem intermediateLanes (a b n : Nat) :
    (List.range n).countP (fun r => decide (a < r ∧ r < b)) = min n b - (a+1) := by
  induction n with
  | zero => simp
  | succ n ih =>
    simp only [List.range_succ, List.countP_append, ih, List.countP_singleton, decide_eq_true_eq]
    split <;> omega

/-- Summing the actual cover predicate over exactly one band per row gives
the number of strictly intermediate rows. Only unrelated bands must contain
the transfer's time window. -/
theorem fullBandCount {row : Lanes} (injective : Function.Injective row) {o : ℚ}
    {e : Ribbon} (dur : e.left < e.right) (sh : shape row o e) (bs : List Band) (n : Nat)
    (bounds : row e.source < n ∧ row e.target < n)
    (lanes : (bs.map (fun b => row b.id)).Perm (List.range n))
    (bands : ∀ b ∈ bs, placedBand row o b)
    (windows : ∀ b ∈ bs, e.source ≠ b.id → e.target ≠ b.id →
      b.left ≤ e.left ∧ e.right ≤ b.right) :
    bs.countP (covers e) = max (row e.source) (row e.target) -
      min (row e.source) (row e.target) - 1 := by
  let a := min (row e.source) (row e.target)
  let z := max (row e.source) (row e.target)
  let between := fun r => decide (a < r ∧ r < z)
  calc
    bs.countP (covers e) = bs.countP (between ∘ fun b => row b.id) := by
      apply List.countP_congr
      intro b hb
      change covers e b = true ↔ decide (min (row e.source) (row e.target) < row b.id ∧
        row b.id < max (row e.source) (row e.target)) = true
      rw [decide_eq_true_eq]
      by_cases eq : e.source = b.id
      · simp [covers, eq]; omega
      by_cases eq' : e.target = b.id
      · simp [covers, eq']; omega
      obtain ⟨l,r⟩ := windows b hb eq eq'
      exact fullBandCover injective dur sh (bands b hb) l r
    _ = (bs.map (fun b => row b.id)).countP between := List.countP_map.symm
    _ = (List.range n).countP between := List.Perm.countP_eq between lanes
    _ = _ := by rw [intermediateLanes]; dsimp [a,z]; omega

/-- Full activity turns the second component of the shared geometric scorer
into an additive lane-distance objective on any finite process graph. -/
theorem fullActivityCovers {row : Lanes} (injective : Function.Injective row) {o : ℚ}
    (es : List Ribbon) (bs : List Band) (n : Nat)
    (lanes : (bs.map (fun b => row b.id)).Perm (List.range n))
    (bands : ∀ b ∈ bs, placedBand row o b)
    (valid : ∀ e ∈ es, e.left < e.right ∧ shape row o e ∧ row e.source < n ∧ row e.target < n)
    (windows : ∀ e ∈ es, ∀ b ∈ bs, e.source ≠ b.id → e.target ≠ b.id →
      b.left ≤ e.left ∧ e.right ≤ b.right) :
    (score es bs).2 = (es.map (fun e => max (row e.source) (row e.target) -
      min (row e.source) (row e.target) - 1)).sum := by
  unfold score
  apply congrArg List.sum
  apply List.map_congr_left
  intro e he
  obtain ⟨dur, sh, bounds⟩ := valid e he
  exact fullBandCount injective dur sh bs n bounds lanes bands (windows e he)

end ProcessPathGeometry
