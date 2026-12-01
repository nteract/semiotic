import Mathlib.Data.List.Permutation
import Mathlib.Data.List.Sublists
import Mathlib.Data.Nat.Bitwise

/-! A process arrangement puts each entity in one row. Lists in this model
are in reverse display order, so adding the last row is a list constructor.
Natural numbers here have no machine-word or graph-size bound. -/
namespace ProcessArrangement

def distance (i j : Nat) := (i - j) + (j - i)

/-- For an unfinished prefix an unseen endpoint is at its open end. -/
def rank (a : Nat) : List Nat → Nat
  | [] => 0
  | v :: vs => if a = v then vs.length else if a ∈ vs then rank a vs else vs.length + 1

theorem rank_absent (a : Nat) (vs : List Nat) (h : a ∉ vs) : rank a vs = vs.length := by
  cases vs <;> simp_all [rank]

theorem rank_le (a : Nat) (vs : List Nat) : rank a vs ≤ vs.length := by
  induction vs with
  | nil => simp [rank]
  | cons v vs ih =>
    simp only [rank, List.length_cons]
    split_ifs <;> omega

theorem rank_is_display_index (v : Nat) (vs : List Nat) (hn : vs.Nodup) :
    rank v vs = vs.reverse.idxOf v := by
  induction vs with
  | nil => rfl
  | cons x xs ih =>
    obtain ⟨hx, ht⟩ := List.nodup_cons.mp hn
    by_cases e : v = x
    · subst x
      simp [rank, List.idxOf_append, hx]
    · by_cases mem : v ∈ xs
      · simp [rank, e, mem, List.idxOf_append, ih ht]
      · rw [List.idxOf_eq_length (by simp [e, mem])]
        simp [rank, e, mem]

structure Pair where
  left : Nat
  right : Nat
  weight : Nat
  deriving DecidableEq, Repr

def mask : List Nat → Nat
  | [] => 0
  | v :: vs => mask vs ||| 2 ^ v

theorem mem_mask (vs : List Nat) (v : Nat) : (mask vs).testBit v = decide (v ∈ vs) := by
  induction vs with
  | nil => simp [mask]
  | cons x vs ih => simp [mask, Nat.testBit_or, Nat.testBit_two_pow, ih, eq_comm, Bool.or_comm]

def boundary (m : Nat) (e : Pair) : Nat :=
  if m.testBit e.left = m.testBit e.right then 0 else e.weight

def cut (edges : List Pair) (m : Nat) : Nat :=
  (edges.map (boundary m)).sum

def span (edges : List Pair) (vs : List Nat) : Nat :=
  (edges.map (fun e => e.weight * distance (rank e.left vs) (rank e.right vs))).sum

private theorem distance_step (v : Nat) (vs : List Nat) (hv : v ∉ vs) (e : Pair) :
    distance (rank e.left (v :: vs)) (rank e.right (v :: vs)) =
      distance (rank e.left vs) (rank e.right vs) +
      (if (mask (v :: vs)).testBit e.left = (mask (v :: vs)).testBit e.right then 0 else 1) := by
  rw [mem_mask, mem_mask]
  have hl := rank_le e.left vs
  have hr := rank_le e.right vs
  by_cases l : e.left = v <;> by_cases r : e.right = v <;>
    by_cases il : e.left ∈ vs <;> by_cases ir : e.right ∈ vs <;>
    simp_all [rank, distance, rank_absent] <;> omega

theorem span_step (edges : List Pair) (v : Nat) (vs : List Nat) (hv : v ∉ vs) :
    span edges (v :: vs) = span edges vs + cut edges (mask (v :: vs)) := by
  induction edges with
  | nil => simp [span, cut]
  | cons e es ih =>
    simp only [span, cut, List.map_cons, List.sum_cons] at *
    rw [ih, distance_step v vs hv, Nat.mul_add]
    unfold boundary
    split <;> simp_all <;> omega

/-- Each pair pays its weight at each separating row boundary. The placement
charge may depend on the entity and its authored and chosen ranks. -/
def prefixCost (edges : List Pair) (move : Nat → Nat → Nat) : List Nat → Nat
  | [] => 0
  | v :: vs => prefixCost edges move vs + cut edges (mask (v :: vs)) + move vs.length v

def objective (edges : List Pair) (move : Nat → Nat → Nat) (vs : List Nat) : Nat :=
  span edges vs + (vs.map (fun v => move (rank v vs) v)).sum

theorem cut_decomposition (edges : List Pair) (move : Nat → Nat → Nat)
    (vs : List Nat) (h : vs.Nodup) : prefixCost edges move vs = objective edges move vs := by
  induction vs with
  | nil =>
    have empty : span edges [] = 0 := by simp [span, rank, distance]
    simp [objective, prefixCost, empty]
  | cons v vs ih =>
    obtain ⟨hv, hn⟩ := List.nodup_cons.mp h
    have same : vs.map (fun a => move (rank a (v :: vs)) a) =
        vs.map (fun a => move (rank a vs) a) := by
      apply List.map_congr_left
      intro a ha
      have ne : a ≠ v := fun e => hv (e ▸ ha)
      simp [rank, ha, ne]
    have last : rank v (v :: vs) = vs.length := by simp [rank]
    simp only [prefixCost, ih hn, objective, List.map_cons, List.sum_cons, span_step edges v vs hv, same, last]
    omega

def members (n m : Nat) := (List.range n).filter (fun v => m.testBit v)

theorem members_perm (n : Nat) (vs : List Nat) (hn : vs.Nodup) (hb : ∀ v ∈ vs, v < n) :
    (members n (mask vs)).Perm vs := by
  apply List.perm_ext_iff_of_nodup (List.nodup_range.filter _) hn |>.mpr
  intro v
  simp only [List.mem_filter, List.mem_range, mem_mask, decide_eq_true_eq]
  exact ⟨And.right, fun h => ⟨hb v h, h⟩⟩

theorem mask_lt (n : Nat) (vs : List Nat) (hb : ∀ v ∈ vs, v < n) : mask vs < 2^n := by
  by_contra! h
  obtain ⟨i, hi, bit⟩ := Nat.exists_ge_and_testBit_of_ge_two_pow h
  rw [mem_mask, decide_eq_true_eq] at bit
  exact (Nat.not_lt.mpr hi) (hb i bit)

/-- An independently supplied potential need only satisfy one inequality on
each transition. Tightness at the returned order then proves global optimality. -/
def Step (n : Nat) (edges : List Pair) (move : Nat → Nat → Nat) (D : Nat → Nat) (m v : Nat) : Prop :=
  m.testBit v = false → D (m ||| 2^v) ≤ D m + cut edges (m ||| 2^v) + move (members n m).length v

instance (n) (edges) (move) (D) (m v) : Decidable (Step n edges move D m v) :=
  inferInstanceAs (Decidable (_ → _))

theorem bellman_bound (n : Nat) (edges : List Pair) (move : Nat → Nat → Nat) (D : Nat → Nat)
    (zero : D 0 = 0) (steps : ∀ m < 2^n, ∀ v < n, Step n edges move D m v)
    (vs : List Nat) (hn : vs.Nodup) (hb : ∀ v ∈ vs, v < n) :
    D (mask vs) ≤ prefixCost edges move vs := by
  induction vs with
  | nil => simp [mask, prefixCost, zero]
  | cons v vs ih =>
    obtain ⟨hv, ht⟩ := List.nodup_cons.mp hn
    have hb' : ∀ x ∈ vs, x < n := fun x hx => hb x (List.mem_cons_of_mem _ hx)
    have step := steps (mask vs) (mask_lt n vs hb') v (hb v List.mem_cons_self)
      (by simp [mem_mask, hv])
    rw [(members_perm n vs ht hb').length_eq] at step
    exact step.trans (by simpa [mask, prefixCost] using
      Nat.add_le_add_right (Nat.add_le_add_right (ih ht hb') (cut edges (mask (v :: vs)))) (move vs.length v))

theorem mask_perm {xs ys : List Nat} (h : xs.Perm ys) : mask xs = mask ys := by
  apply Nat.eq_of_testBit_eq
  intro i
  simp only [mem_mask, h.mem_iff]

theorem globally_minimal (n : Nat) (edges : List Pair) (move : Nat → Nat → Nat) (D : Nat → Nat)
    (zero : D 0 = 0) (steps : ∀ m < 2^n, ∀ v < n, Step n edges move D m v)
    (winner : List Nat) (bounded : ∀ v ∈ winner, v < n)
    (tight : objective edges move winner = D (mask winner)) :
    ∀ vs : List Nat, vs.Nodup → vs.Perm winner → objective edges move winner ≤ objective edges move vs := by
  intro vs hn hp
  rw [tight, ← mask_perm hp, ← cut_decomposition edges move vs hn]
  exact bellman_bound n edges move D zero steps vs hn (fun v hv => bounded v (hp.mem_iff.mp hv))

/-- Mathematical reference minimum. This definition serves the optimality
proof; the runtime only visits subsets. -/
def minimum (edges : List Pair) (move : Nat → Nat → Nat) (nodes : List Nat) :=
  (prefixCost edges move nodes :: nodes.permutations.map (prefixCost edges move)).min (by simp)

theorem minimum_le (edges : List Pair) (move : Nat → Nat → Nat) {xs nodes : List Nat}
    (hp : xs.Perm nodes) : minimum edges move nodes ≤ prefixCost edges move xs := by
  apply List.min_le_of_mem
  exact List.mem_cons_of_mem _ (List.mem_map_of_mem (List.mem_permutations.mpr hp))

theorem minimum_attained (edges : List Pair) (move : Nat → Nat → Nat) (nodes : List Nat) :
    ∃ xs, xs.Perm nodes ∧ prefixCost edges move xs = minimum edges move nodes := by
  have h := List.min_mem (l := prefixCost edges move nodes :: nodes.permutations.map (prefixCost edges move))
    (by simp)
  change minimum edges move nodes ∈ _ at h
  rcases List.mem_cons.mp h with h | h
  · exact ⟨nodes, List.Perm.refl _, h.symm⟩
  · obtain ⟨xs, hp, eq⟩ := List.mem_map.mp h
    exact ⟨xs, List.mem_permutations.mp hp, eq⟩

/-- Fixing the bottom rows leaves a smaller problem over the remaining
top rows. Every permutation of those top rows makes exactly the same
contribution to the steps that append the fixed suffix. -/
theorem suffix_increment (edges : List Pair) (move : Nat → Nat → Nat)
    (bottom : List Nat) {xs ys : List Nat} (p : xs.Perm ys) :
    prefixCost edges move (bottom ++ xs) + prefixCost edges move ys =
    prefixCost edges move (bottom ++ ys) + prefixCost edges move xs := by
  induction bottom with
  | nil => simp [Nat.add_comm]
  | cons v tail ih =>
    have same := p.append_left tail
    have masks := mask_perm (same.cons v)
    simp only [List.cons_append, prefixCost, masks, same.length_eq]
    omega

theorem exact_suffix_completion (edges : List Pair) (move : Nat → Nat → Nat)
    (bottom remaining : List Nat) :
    ∃ top, top.Perm remaining ∧
      ∀ other, other.Perm remaining →
        prefixCost edges move (bottom ++ top) ≤ prefixCost edges move (bottom ++ other) := by
  obtain ⟨top, hp, cost⟩ := minimum_attained edges move remaining
  refine ⟨top, hp, ?_⟩
  intro other h
  have optimal := minimum_le edges move h
  have diff := suffix_increment edges move bottom (hp.trans h.symm)
  omega

/-- The true minimum over all row orders satisfies precisely the subset
recurrence: every possible last vertex gives an upper bound and one attains it.
There are no graph-shape, weight-magnitude or dimension restrictions. -/
theorem exact_recurrence (edges : List Pair) (move : Nat → Nat → Nat) (nodes : List Nat)
    (hne : nodes ≠ []) :
    (∀ v ∈ nodes, minimum edges move nodes ≤
      minimum edges move (nodes.erase v) + cut edges (mask nodes) + move (nodes.length-1) v) ∧
    (∃ v ∈ nodes, minimum edges move nodes =
      minimum edges move (nodes.erase v) + cut edges (mask nodes) + move (nodes.length-1) v) := by
  have ub (v : Nat) (hv : v ∈ nodes) : minimum edges move nodes ≤
      minimum edges move (nodes.erase v) + cut edges (mask nodes) + move (nodes.length-1) v := by
    obtain ⟨xs, hp, hx⟩ := minimum_attained edges move (nodes.erase v)
    have full := (hp.cons v).trans (List.perm_cons_erase hv).symm
    have b := minimum_le edges move full
    rw [prefixCost, hx, mask_perm full, hp.length_eq, List.length_erase_of_mem hv] at b
    exact b
  refine ⟨ub, ?_⟩
  obtain ⟨ys, hp, hy⟩ := minimum_attained edges move nodes
  cases ys with
  | nil => exact False.elim (hne (by simpa using hp.symm))
  | cons v xs =>
    have hv := hp.mem_iff.mp List.mem_cons_self
    have pre := (hp.trans (List.perm_cons_erase hv)).cons_inv
    have le := minimum_le edges move pre
    have len := pre.length_eq.trans (List.length_erase_of_mem hv)
    rw [prefixCost, mask_perm hp, len] at hy
    exact ⟨v, hv, Nat.le_antisymm (ub v hv) (by omega)⟩

/-- The base case and Bellman recurrence uniquely determine the permutation
minimum. This identifies an implementation of the recurrence without a
hypothesis that the implementation found a winning layout. -/
theorem recurrence_solves (edges : List Pair) (move : Nat → Nat → Nat) (value : List Nat → Nat)
    (init : value [] = 0)
    (upper : ∀ nodes, ∀ v ∈ nodes, value nodes ≤
      value (nodes.erase v) + cut edges (mask nodes) + move (nodes.length-1) v)
    (tight : ∀ nodes, nodes ≠ [] → ∃ v ∈ nodes, value nodes =
      value (nodes.erase v) + cut edges (mask nodes) + move (nodes.length-1) v)
    (nodes : List Nat) : value nodes = minimum edges move nodes := by
  induction k : nodes.length using Nat.strong_induction_on generalizing nodes with
  | ind k ih =>
    by_cases empty : nodes = []
    · subst nodes
      have base := minimum_le edges move (List.Perm.refl ([] : List Nat))
      rw [init]
      exact (Nat.eq_zero_of_le_zero base).symm
    · have recurrence := exact_recurrence edges move nodes empty
      have smaller (v : Nat) (hv : v ∈ nodes) :
          value (nodes.erase v) = minimum edges move (nodes.erase v) := by
        have pos := List.length_pos_of_mem hv
        apply ih (nodes.erase v).length _ (nodes.erase v) rfl
        rw [List.length_erase_of_mem hv]
        omega
      obtain ⟨a, ha, ta⟩ := tight nodes empty
      obtain ⟨b, hb, tb⟩ := recurrence.2
      have ua := recurrence.1 a ha
      have ub := upper nodes b hb
      rw [smaller a ha] at ta
      rw [smaller b hb] at ub
      omega

private theorem sum_extended_lengths (v : Nat) (subsets : List (List Nat)) :
    ((subsets.map (v :: ·)).map List.length).sum =
      (subsets.map List.length).sum + subsets.length := by
  induction subsets with
  | nil => rfl
  | cons head tail ih =>
    simp only [List.map_cons, List.sum_cons, List.length_cons, ih]
    omega

/-- Each subset has one possible final transition per chosen vertex. For a
nodup universe this counts the DP states and transitions exactly. The doubled
form includes the empty universe without truncated subtraction or division. -/
theorem subset_work (nodes : List Nat) : nodes.sublists'.length = 2^nodes.length ∧
    2 * (nodes.sublists'.map List.length).sum = nodes.length * 2^nodes.length := by
  refine ⟨List.length_sublists' _, ?_⟩
  induction nodes with
  | nil => rfl
  | cons v vs ih =>
    simp only [List.sublists'_cons, List.map_append, List.sum_append, sum_extended_lengths,
      List.length_sublists', List.length_cons, Nat.pow_succ, Nat.add_one_mul, ← Nat.mul_assoc]
    omega

/-- A common offset converts pair distance to the number of intervening rows.
A lower bound on any additional visual penalties can be added to the relaxed
optimum. When the returned drawing meets it, early termination is exact. -/
theorem attained_lower_bound (winner other base extra lower offset : Nat)
    (hb : base ≤ other) (he : lower ≤ extra) (tight : winner = (base - offset) + lower) :
    winner ≤ (other - offset) + extra := by
  rw [tight]
  exact Nat.add_le_add (Nat.sub_le_sub_right hb _) he

/-- Small independent chunks keep kernel reduction memory bounded. Coverage
of all masks and the arithmetic of each transition are both proved in Lean. -/
def chunkCheck (n : Nat) (edges : List Pair) (move : Nat → Nat → Nat) (D : Nat → Nat)
    (start count : Nat) : Bool :=
  (List.range count).all fun offset => (List.range n).all fun v =>
    decide (Step n edges move D (start + offset) v)

theorem checked_chunk {n : Nat} {edges : List Pair} {move : Nat → Nat → Nat} {D : Nat → Nat}
    {start count : Nat} (h : chunkCheck n edges move D start count = true)
    {m : Nat} (lo : start ≤ m) (hi : m < start + count) :
    ∀ v < n, Step n edges move D m v := by
  intro v hv
  have atMask := List.all_eq_true.mp h (m - start) (List.mem_range.mpr (by omega))
  have ub := of_decide_eq_true (List.all_eq_true.mp atMask v (List.mem_range.mpr hv))
  simpa only [Nat.add_sub_of_le lo] using ub

private theorem rank_lt_of_mem {v : Nat} {vs : List Nat} (hv : v ∈ vs) :
    rank v vs < vs.length := by
  cases vs with
  | nil => simp at hv
  | cons x xs =>
    have := rank_le v xs
    by_cases e : v = x
    · simp [rank, e]
    · have mem := (List.mem_cons.mp hv).resolve_left e
      simp [rank, e, mem]
      omega

private theorem distinct_ranks {vs : List Nat} (hn : vs.Nodup) {a b : Nat}
    (ha : a ∈ vs) (hb : b ∈ vs) (ne : a ≠ b) : rank a vs ≠ rank b vs := by
  induction vs with
  | nil => simp at ha
  | cons x xs ih =>
    obtain ⟨hx, ht⟩ := List.nodup_cons.mp hn
    rcases List.mem_cons.mp ha with rfl | ha
    · have hb := (List.mem_cons.mp hb).resolve_left (Ne.symm ne)
      have := rank_lt_of_mem hb
      simp [rank, Ne.symm ne, hb]
      omega
    · have na : a ≠ x := fun e => hx (e ▸ ha)
      rcases List.mem_cons.mp hb with rfl | hb
      · have hlt := rank_lt_of_mem (vs := xs) (v := a) (by assumption)
        have hin : a ∈ xs := by assumption
        simpa [rank, na, hin] using Nat.ne_of_lt hlt
      · have nb : b ≠ x := fun e => hx (e ▸ hb)
        simpa [rank, na, nb, ha, hb] using ih ht ha hb

def groupOffset (groups : List Pair) := (groups.map Pair.weight).sum

def groupGaps (groups : List Pair) (vs : List Nat) : Nat :=
  (groups.map (fun e => e.weight * (distance (rank e.left vs) (rank e.right vs) - 1))).sum

def groupEndpoints (groups : List Pair) (vs : List Nat) : Prop :=
  ∀ e ∈ groups, e.left ∈ vs ∧ e.right ∈ vs ∧ e.left ≠ e.right

theorem group_gaps_offset (groups : List Pair) (vs : List Nat) (hn : vs.Nodup)
    (valid : groupEndpoints groups vs) : span groups vs = groupGaps groups vs + groupOffset groups := by
  induction groups with
  | nil => rfl
  | cons e es ih =>
    obtain ⟨hl, hr, ne⟩ := valid e List.mem_cons_self
    have dif := distinct_ranks hn hl hr ne
    have gap : distance (rank e.left vs) (rank e.right vs) =
        (distance (rank e.left vs) (rank e.right vs) - 1) + 1 := by unfold distance; omega
    have mul := congrArg (e.weight * ·) gap
    rw [Nat.mul_add, Nat.mul_one] at mul
    specialize ih (fun x hx => valid x (List.mem_cons_of_mem _ hx))
    simp only [span, groupGaps, groupOffset, List.map_cons, List.sum_cons] at *
    omega

def rawObjective (flows groups : List Pair) (move : Nat → Nat → Nat) (vs : List Nat) :=
  objective flows move vs + groupGaps groups vs

theorem objective_with_offset (flows groups : List Pair) (move : Nat → Nat → Nat)
    (vs : List Nat) (hn : vs.Nodup) (valid : groupEndpoints groups vs) :
    objective (flows ++ groups) move vs = rawObjective flows groups move vs + groupOffset groups := by
  have h := group_gaps_offset groups vs hn valid
  simp only [rawObjective, objective, span, List.map_append, List.sum_append] at *
  omega

/-- The machine-checkable certificate applies directly to the public group gap
metric. Display ranks start at zero and increase from top to bottom. -/
theorem raw_globally_minimal (n : Nat) (flows groups : List Pair) (move : Nat → Nat → Nat) (D : Nat → Nat)
    (winner : List Nat) (legal : winner.Perm (List.range n))
    (groupsOK : groupEndpoints groups winner) (zero : D 0 = 0)
    (steps : ∀ m < 2^n, ∀ v < n, Step n (flows ++ groups) move D m v)
    (tight : objective (flows ++ groups) move winner = D (mask winner)) :
    ∀ vs, vs.Perm (List.range n) → rawObjective flows groups move winner ≤ rawObjective flows groups move vs := by
  intro vs hvs
  have hp := hvs.trans legal.symm
  have hn := legal.nodup_iff.mpr List.nodup_range
  have hn' := hvs.nodup_iff.mpr List.nodup_range
  have h := globally_minimal n (flows ++ groups) move D zero steps winner
    (fun _ hx => List.mem_range.mp (legal.mem_iff.mp hx)) tight vs hn' hp
  have otherOK : groupEndpoints groups vs := fun e he =>
    let ⟨l, r, ne⟩ := groupsOK e he
    ⟨hp.mem_iff.mpr l, hp.mem_iff.mpr r, ne⟩
  rw [objective_with_offset _ _ _ _ hn groupsOK, objective_with_offset _ _ _ _ hn' otherOK] at h
  omega

end ProcessArrangement
