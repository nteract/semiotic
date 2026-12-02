import Std.Tactic
import Init.Data.List.Sublist
import Init.Data.Rat.Lemmas

/-! A label occupies one supplied interval in a single row. Geometry and the
gap use the same fixed units. Either interval may be on the left. -/
namespace AxisLabels

structure Label where
  id : Nat
  lo : Int
  hi : Int
  weight : Nat
  required : Bool
  deriving DecidableEq, Repr

def separated (gap : Nat) (a b : Label) : Bool :=
  decide (a.hi + (gap : Int) ≤ b.lo ∨ b.hi + (gap : Int) ≤ a.lo)

/-- Every subset is represented once in the ordering of the candidate list.
The geometric predicate itself is symmetric, including for touching intervals. -/
def Clear (gap : Nat) (labels : List Label) : Prop :=
  labels.Pairwise (fun a b => separated gap a b = true)

instance (gap : Nat) (labels : List Label) : Decidable (Clear gap labels) :=
  inferInstanceAs (Decidable (List.Pairwise _ _))

def weight (labels : List Label) : Nat := (labels.map Label.weight).sum

def pins (labels : List Label) : Nat := (labels.filter Label.required).length

/-- Encoding a count after a weight gives lexicographic comparisons when the
radix exceeds the number of candidates. All feasible subsets of a plan have
the same pin count. This lets the mandatory-label bonus cancel exactly. -/
def gain (radix bonus : Nat) (a : Label) :=
  (if a.required then bonus else 0) + a.weight * radix + 1

def reward (radix bonus : Nat) (labels : List Label) :=
  (labels.map (gain radix bonus)).sum

theorem reward_eq (radix bonus : Nat) (labels : List Label) :
    reward radix bonus labels =
      pins labels * bonus + weight labels * radix + labels.length := by
  induction labels with
  | nil => simp [reward,pins,weight]
  | cons a rest ih =>
    cases h : a.required <;> simp [reward,pins,weight,gain,h,Nat.add_mul] at * <;> omega

structure Row where
  label : Label
  cut : Nat
  bound : Nat
  deriving DecidableEq, Repr

def bound (rows : List Row) : Nat := (rows.head?.map Row.bound).getD 0

def candidates (rows : List Row) : List Label := rows.map Row.label

/-- A take/skip upper-bound certificate. Every discarded candidate in the take
branch must actually conflict with the chosen interval. No condition is
imposed on the ordering, binary search or arithmetic used to produce it. -/
def checkTable (gap radix bonus : Nat) : List Row → Bool
  | [] => true
  | r :: rs =>
    (rs.take r.cut).all (fun x => !separated gap r.label x.label) &&
    decide (bound rs ≤ r.bound ∧ gain radix bonus r.label + bound (rs.drop r.cut) ≤ r.bound) &&
    checkTable gap radix bonus rs

theorem checked_drop (gap radix bonus k : Nat) (rs : List Row)
    (h : checkTable gap radix bonus rs = true) :
    checkTable gap radix bonus (rs.drop k) = true := by
  induction k generalizing rs with
  | zero => simpa using h
  | succ k ih =>
    cases rs with
    | nil => rfl
    | cons r rs =>
      simp only [checkTable,Bool.and_eq_true] at h
      exact ih rs h.2

/-- All collision-free subsets are bounded by the first table entry, for any
number of labels. Skipping the first candidate spends no reward. Taking it
eliminates the conflicting prefix and spends its gain. -/
theorem table_upper (gap radix bonus : Nat) (rs : List Row)
    (ok : checkTable gap radix bonus rs = true)
    (other : List Label) (sub : other.Sublist (candidates rs)) (clear : Clear gap other) :
    reward radix bonus other ≤ bound rs := by
  match rs with
  | [] =>
    have : other = [] := List.eq_nil_of_sublist_nil sub
    simp [this,reward,bound]
  | r :: rs =>
    simp only [checkTable,Bool.and_eq_true] at ok
    have upper := of_decide_eq_true ok.1.2
    change other.Sublist (r.label :: candidates rs) at sub
    change reward radix bonus other ≤ r.bound
    cases sub with
    | cons _ skip =>
      exact Nat.le_trans (table_upper gap radix bonus rs ok.2 _ skip clear) upper.1
    | cons_cons _ keep =>
      rename_i tail
      obtain ⟨compatible,tailClear⟩ := List.pairwise_cons.mp clear
      have inTail : tail.Sublist (candidates (rs.drop r.cut)) := by
        have noPrefix : ∀ a ∈ tail, a ∉ (rs.take r.cut).map Row.label := by
          intro a ha used
          obtain ⟨row,mem,rfl⟩ := List.mem_map.mp used
          have conflict := List.all_eq_true.mp ok.1.1 row mem
          simp [compatible _ ha] at conflict
        apply List.Sublist.of_sublist_append_right noPrefix
        simpa [candidates, ← List.map_append] using keep
      have smaller := table_upper gap radix bonus (rs.drop r.cut)
        (checked_drop _ _ _ _ _ ok.2) tail inTail tailClear
      change gain radix bonus r.label + reward radix bonus tail ≤ r.bound
      exact Nat.le_trans (Nat.add_le_add_left smaller _) upper.2
termination_by rs.length
decreasing_by all_goals simp_wf <;> omega

/-- With common pin counts, the numeric score comparison orders weight first
and count second. Penalties are then compared as signed weights. -/
theorem lex_of_encoded (radix : Nat) (scoreA scoreB : Int) (a b : Nat)
    (hb : b < radix)
    (h : scoreA*(radix : Int)+(a : Int) ≤ scoreB*(radix : Int)+(b : Int)) :
    scoreA < scoreB ∨ scoreA = scoreB ∧ a ≤ b := by
  by_cases lt : scoreA < scoreB
  · exact Or.inl lt
  · have le : scoreB ≤ scoreA := by omega
    by_cases eq : scoreA = scoreB
    · exact Or.inr ⟨eq, by subst scoreB; omega⟩
    · have step : scoreB+1 ≤ scoreA := by omega
      have p := Int.mul_le_mul_of_nonneg_right step (Int.natCast_nonneg radix)
      rw [Int.add_mul,Int.one_mul] at p
      omega


structure Plan where
  index : Nat
  penalty : Nat
  input : List Label
  rows : List Row

def selected (p : Plan) (keep : Nat → Bool) := p.input.filter (fun a => keep a.id)

def admissible (gap : Nat) (p : Plan) (keep : Nat → Bool) :=
  Clear gap (selected p keep) ∧ ((p.input.filter Label.required).all (fun a => keep a.id)) = true

instance (gap : Nat) (p : Plan) (keep : Nat → Bool) : Decidable (admissible gap p keep) :=
  inferInstanceAs (Decidable (_ ∧ _))

theorem all_pins_selected (xs : List Label) (keep : Nat → Bool)
    (h : (xs.filter Label.required).all (fun a => keep a.id) = true) :
    (xs.filter (fun a => keep a.id)).filter Label.required = xs.filter Label.required := by
  induction xs with
  | nil => rfl
  | cons a xs ih =>
    cases hr : a.required <;> cases hk : keep a.id <;>
      simp_all

/-- Any admissible mask must retain a collision-free set of mandatory labels. -/
theorem pins_must_fit (gap : Nat) (p : Plan) (keep : Nat → Bool)
    (legal : admissible gap p keep) : Clear gap (p.input.filter Label.required) := by
  rw [← all_pins_selected p.input keep legal.2]
  exact List.Pairwise.filter _ legal.1

def score (p : Plan) (keep : Nat → Bool) : Int :=
  (weight (selected p keep) : Int) - (p.penalty : Int)

def encoded (radix : Nat) (s : Int) (count : Nat) := s*(radix : Int)+(count : Int)

def ceiling (radix bonus : Nat) (p : Plan) : Int :=
  (bound p.rows : Int) - ((pins p.input * bonus : Nat) : Int) - (p.penalty : Int)*(radix : Int)

/-- Binding the intervals in the certificate to a permutation of the original
input lets authors request ticks in any order, including reversed axes. -/
theorem plan_upper (gap radix bonus : Nat) (p : Plan) (keep : Nat → Bool)
    (permutation : p.input.Perm (candidates p.rows))
    (table : checkTable gap radix bonus p.rows = true) (legal : admissible gap p keep) :
    encoded radix (score p keep) (selected p keep).length ≤ ceiling radix bonus p := by
  let f := fun a : Label => keep a.id
  have perm := permutation.filter f
  have symm : ∀ {x y}, separated gap x y = true → separated gap y x = true := by
    intro x y h
    simp [separated, or_comm] at h ⊢
    exact h
  have reordered := perm.pairwise_iff (R := fun x y => separated gap x y = true) (fun h => symm h)
  have ok := table_upper gap radix bonus p.rows table _ List.filter_sublist
    (reordered.mp legal.1)
  have eq : reward radix bonus (selected p keep) =
      reward radix bonus ((candidates p.rows).filter f) := (perm.map _).sum_nat
  rw [← eq, reward_eq] at ok
  have samePins : pins (selected p keep) = pins p.input :=
    congrArg List.length (all_pins_selected _ keep legal.2)
  rw [samePins] at ok
  have nonneg := Int.ofNat_le.mpr ok
  simp only [Int.natCast_add,Int.natCast_mul] at nonneg
  unfold encoded score ceiling
  rw [Int.sub_mul]
  omega

def checkPlan (gap radix bonus winnerId : Nat) (value : Int) (p : Plan) : Bool :=
  !decide (Clear gap (p.input.filter Label.required)) ||
    (decide (p.input.Perm (candidates p.rows)) &&
     checkTable gap radix bonus p.rows &&
     decide (ceiling radix bonus p ≤ value ∧ (ceiling radix bonus p = value → winnerId ≤ p.index)))

/-- Among all admissible plans and all tick-selection masks the certified
winner maximizes net weight, then coverage, then minimizes the plan index. -/
theorem global_best (gap radix bonus id count : Nat) (net : Int)
    (ps : List Plan) (radixOK : count < radix)
    (ok : ps.all (checkPlan gap radix bonus id (encoded radix net count)) = true)
    (p : Plan) (member : p ∈ ps) (keep : Nat → Bool) (legal : admissible gap p keep) :
    score p keep < net ∨ score p keep = net ∧
      ((selected p keep).length < count ∨ ((selected p keep).length = count ∧ id ≤ p.index)) := by
  have checked := List.all_eq_true.mp ok p member
  simp [checkPlan,pins_must_fit gap p keep legal] at checked
  obtain ⟨⟨perm,tab⟩,ceilLe,earliest⟩ := checked
  have bound := plan_upper gap radix bonus p keep perm tab legal
  have total := Int.le_trans bound ceilLe
  rcases lex_of_encoded radix (score p keep) net _ count radixOK total with lt | ⟨eq,le⟩
  · exact Or.inl lt
  · refine Or.inr ⟨eq, ?_⟩
    by_cases lengths : (selected p keep).length = count
    · refine Or.inr ⟨lengths, earliest.resolve_left ?_⟩
      rw [eq,lengths] at bound
      omega
    · exact Or.inl (by omega)


/-- The reverse direction of the recurrence supplies an attainable witness.
The suffix retained for the take branch must all fit with this label. -/
def checkExact (gap radix bonus : Nat) : List Row → Bool
  | [] => true
  | r :: rs =>
    (rs.drop r.cut).all (fun x => separated gap r.label x.label) &&
    decide (r.bound = max (bound rs) (gain radix bonus r.label + bound (rs.drop r.cut))) &&
    checkExact gap radix bonus rs

theorem exact_drop (gap radix bonus k : Nat) (rs : List Row)
    (h : checkExact gap radix bonus rs = true) :
    checkExact gap radix bonus (rs.drop k) = true := by
  induction k generalizing rs with
  | zero => simpa using h
  | succ k ih =>
    cases rs with
    | nil => rfl
    | cons r rs =>
      simp only [checkExact,Bool.and_eq_true] at h
      exact ih rs h.2

def recover (radix bonus : Nat) (rows : List Row) : List Label :=
  match rows with
  | [] => []
  | r :: rs =>
    if bound rs < gain radix bonus r.label + bound (rs.drop r.cut) then
      r.label :: recover radix bonus (rs.drop r.cut)
    else recover radix bonus rs
termination_by rows.length
decreasing_by all_goals simp_wf <;> omega

theorem recover_attains (gap radix bonus : Nat) (rows : List Row)
    (h : checkExact gap radix bonus rows = true) :
    (recover radix bonus rows).Sublist (candidates rows) ∧
    Clear gap (recover radix bonus rows) ∧
    reward radix bonus (recover radix bonus rows) = bound rows := by
  match rows with
  | [] => simp [recover,candidates,Clear,reward,bound]
  | r :: rs =>
    simp only [checkExact,Bool.and_eq_true] at h
    have eq := of_decide_eq_true h.1.2
    rw [recover]
    change List.Sublist _ (r.label :: candidates rs) ∧ _ ∧ _ = r.bound
    split
    next better =>
      obtain ⟨sub,clear,tight⟩ := recover_attains gap radix bonus (rs.drop r.cut)
        (exact_drop _ _ _ _ _ h.2)
      have inside : (candidates (rs.drop r.cut)).Sublist (candidates rs) :=
        (List.drop_sublist _ _).map _
      refine ⟨(sub.trans inside).cons_cons _,List.pairwise_cons.mpr ⟨?_,clear⟩,?_⟩
      · intro a ha
        obtain ⟨row,mem,rfl⟩ := List.mem_map.mp (sub.subset ha)
        exact List.all_eq_true.mp h.1.1 row mem
      · change gain radix bonus r.label + reward radix bonus _ = r.bound
        rw [tight,eq,Nat.max_eq_right (by omega)]
    next skip =>
      obtain ⟨sub,clear,tight⟩ := recover_attains gap radix bonus rs h.2
      exact ⟨sub.cons _,clear, by rw [tight,eq,Nat.max_eq_left (by omega)]⟩
termination_by rows.length
decreasing_by all_goals simp_wf <;> omega

/-- Sorting by finish then start makes the compatible predecessors one prefix.
Ties include zero-width labels and a zero gap. These are the two arithmetic
facts used by the implementation's binary predecessor search. -/
theorem predecessor_iff (gap : Nat) (a b : Label)
    (widthA : a.lo ≤ a.hi)
    (order : a.hi < b.hi ∨ a.hi = b.hi ∧ a.lo ≤ b.lo) :
    separated gap a b = true ↔ a.hi + (gap : Int) ≤ b.lo := by
  simp only [separated,decide_eq_true_eq]
  omega

theorem predecessor_monotone (gap : Nat) (a b c : Label) (order : a.hi ≤ b.hi)
    (fits : b.hi + (gap : Int) ≤ c.lo) : a.hi + (gap : Int) ≤ c.lo := by omega

/-- Conservative rounding preserves clearance of the original projections.
All coordinates and gaps here are expressed in the same units. The caller
must obtain containing envelopes from its font and transform measurements. -/
theorem envelope_clearance (aRight bLeft hi lo space reserved : Rat)
    (right : aRight ≤ hi) (left : lo ≤ bLeft) (requested : space ≤ reserved)
    (envelopes : hi + reserved ≤ lo) : aRight + space ≤ bLeft :=
  Rat.le_trans (Rat.add_le_add_right.mpr right)
    (Rat.le_trans (Rat.add_le_add_left.mpr requested) (Rat.le_trans envelopes left))

/-- Taking every candidate attains the largest possible weight and count
when all labels already fit. This is the chronological/reversed fast path. -/
theorem all_visible_bound (xs : List Label) (keep : Nat → Bool) :
    weight (xs.filter (fun a => keep a.id)) ≤ weight xs ∧
    (xs.filter (fun a => keep a.id)).length ≤ xs.length := by
  refine ⟨?_, List.Sublist.length_le List.filter_sublist⟩
  induction xs with
  | nil => simp [weight]
  | cons a xs ih =>
    cases h : keep a.id <;> simp [h,weight] at * <;> omega

def inSequence (gap : Nat) : List Label → Bool
  | a :: b :: rest => decide (a.hi + (gap : Int) ≤ b.lo) && inSequence gap (b :: rest)
  | _ => true

theorem fits_from_adjacent (gap : Nat) (xs : List Label)
    (widths : ∀ x ∈ xs, x.lo ≤ x.hi) (ok : inSequence gap xs = true) : Clear gap xs := by
  match xs with
  | [] => simp [Clear]
  | [a] => simp [Clear]
  | a :: b :: rest =>
    simp only [inSequence,Bool.and_eq_true,decide_eq_true_eq] at ok
    have tails := fits_from_adjacent gap (b :: rest) (fun x hx => widths x (List.mem_cons_of_mem _ hx)) ok.2
    have first : ∀ x ∈ b :: rest, a.hi + (gap : Int) ≤ x.lo := by
      intro x member
      have monotone (z : Label) (zs : List Label) (h : inSequence gap (z :: zs) = true)
          (well : ∀ t ∈ z :: zs, t.lo ≤ t.hi) (mem : x ∈ z :: zs) : z.lo ≤ x.lo := by
        induction zs generalizing z with
        | nil =>
          have eq : x = z := by simpa using mem
          rw [eq]; omega
        | cons u us ih =>
          simp only [inSequence,Bool.and_eq_true,decide_eq_true_eq] at h
          rcases List.mem_cons.mp mem with eq | inside
          · subst x; omega
          · have := ih u h.2 (fun t ht => well t (List.mem_cons_of_mem _ ht)) inside
            have := well z (by simp)
            omega
      have := monotone b rest ok.2 (fun t ht => widths t (List.mem_cons_of_mem _ ht)) member
      omega
    exact List.pairwise_cons.mpr ⟨fun x hx => by simpa [separated] using (Or.inl (first x hx) :
      a.hi + (gap : Int) ≤ x.lo ∨ x.hi + (gap : Int) ≤ a.lo), tails⟩
termination_by xs.length


/-- Descending finish, then descending start. Original IDs can break ties. -/
def finishOrder (a b : Label) := a.hi < b.hi ∨ a.hi = b.hi ∧ a.lo ≤ b.lo

def sortedLabels (xs : List Label) := xs.Pairwise (fun a b => finishOrder b a)

def cutAt (gap : Nat) (a : Label) : List Label → Nat
  | [] => 0
  | b :: bs => if b.hi + (gap : Int) ≤ a.lo then 0 else 1 + cutAt gap a bs

theorem cut_partitions (gap : Nat) (a : Label) (xs : List Label)
    (widths : ∀ x ∈ xs, x.lo ≤ x.hi) (sorted : sortedLabels (a :: xs)) :
    (xs.take (cutAt gap a xs)).all (fun x => !separated gap a x) = true ∧
    (xs.drop (cutAt gap a xs)).all (separated gap a) = true := by
  induction xs with
  | nil => simp
  | cons b bs ih =>
    obtain ⟨afterA,orderTail⟩ := List.pairwise_cons.mp sorted
    obtain ⟨afterB,orderBs⟩ := List.pairwise_cons.mp orderTail
    have before := predecessor_iff gap b a (widths b (by simp)) (afterA b (by simp))
    have symmetric : ∀ x, separated gap a x = separated gap x a := by
      intro x; simp [separated,or_comm]
    by_cases fits : b.hi + (gap : Int) ≤ a.lo
    · simp only [cutAt,ite_eq_left fits,List.take_zero,List.all_nil,List.drop_zero,true_and]
      apply List.all_eq_true.mpr
      intro x mem
      rw [symmetric x]
      apply (predecessor_iff gap x a (widths x mem) (afterA x mem)).mpr
      rcases List.mem_cons.mp mem with eq | tail
      · simpa [eq] using fits
      · have smaller := afterB x tail
        unfold finishOrder at smaller
        omega
    · have later : sortedLabels (a :: bs) := List.pairwise_cons.mpr
        ⟨fun x mem => afterA x (List.mem_cons_of_mem _ mem), orderBs⟩
      obtain ⟨no,yes⟩ := ih (fun x mem => widths x (List.mem_cons_of_mem _ mem)) later
      have blocked : separated gap a b = false := by
        rw [symmetric b]
        cases h : separated gap b a with
        | false => rfl
        | true => exact (fits (before.mp h)).elim
      simp [cutAt,fits,Nat.add_comm 1,blocked,no,yes]

def construct (gap radix bonus : Nat) : List Label → List Row
  | [] => []
  | a :: xs =>
    let rs := construct gap radix bonus xs
    let k := cutAt gap a xs
    ⟨a, k, max (bound rs) (gain radix bonus a + bound (rs.drop k))⟩ :: rs

theorem preserves_candidates (gap radix bonus : Nat) (xs : List Label) :
    candidates (construct gap radix bonus xs) = xs := by
  induction xs with
  | nil => rfl
  | cons a xs ih => simp [construct,candidates] at *; exact ih

/-- A valid and attainable scheduling table exists for every finite
well-formed input in finish order, including signed coordinates, zero-width
intervals and equal finishes. -/
theorem constructs_bounds (gap radix bonus : Nat) (xs : List Label)
    (widths : ∀ x ∈ xs, x.lo ≤ x.hi) (sorted : sortedLabels xs) :
    checkTable gap radix bonus (construct gap radix bonus xs) = true ∧
    checkExact gap radix bonus (construct gap radix bonus xs) = true := by
  induction xs with
  | nil => exact ⟨rfl,rfl⟩
  | cons a xs ih =>
    have w := fun x (m : x ∈ xs) => widths x (List.mem_cons_of_mem _ m)
    obtain ⟨upper,tight⟩ := ih w (List.pairwise_cons.mp sorted).2
    obtain ⟨left,right⟩ := cut_partitions gap a xs w sorted
    let rs := construct gap radix bonus xs
    have input : rs.map Row.label = xs := preserves_candidates _ _ _ xs
    have no : (rs.take (cutAt gap a xs)).all (fun x => !separated gap a x.label) = true := by
      apply List.all_eq_true.mpr
      intro r mem
      apply List.all_eq_true.mp left r.label
      have mapped : r.label ∈ (rs.take (cutAt gap a xs)).map Row.label := List.mem_map.mpr ⟨r,mem,rfl⟩
      simpa only [List.map_take,input] using mapped
    have yes : (rs.drop (cutAt gap a xs)).all (fun x => separated gap a x.label) = true := by
      apply List.all_eq_true.mpr
      intro r mem
      apply List.all_eq_true.mp right r.label
      have mapped : r.label ∈ (rs.drop (cutAt gap a xs)).map Row.label := List.mem_map.mpr ⟨r,mem,rfl⟩
      simpa only [List.map_drop,input] using mapped
    simp only [construct,checkTable,checkExact,Bool.and_eq_true,decide_eq_true_eq]
    exact ⟨⟨⟨no,Nat.le_max_left ..,Nat.le_max_right ..⟩,upper⟩,⟨⟨yes,True.intro⟩,tight⟩⟩

theorem optimal_for_sorted (gap radix bonus : Nat) (xs other : List Label)
    (widths : ∀ x ∈ xs, x.lo ≤ x.hi) (sorted : sortedLabels xs)
    (legal : other.Sublist xs) (clear : Clear gap other) :
    let witness := recover radix bonus (construct gap radix bonus xs)
    witness.Sublist xs ∧ Clear gap witness ∧ reward radix bonus other ≤ reward radix bonus witness := by
  obtain ⟨upper,tight⟩ := constructs_bounds gap radix bonus xs widths sorted
  obtain ⟨sub,attained,eq⟩ := recover_attains _ _ _ _ tight
  have input := preserves_candidates gap radix bonus xs
  rw [input] at sub
  rw [← input] at legal
  exact ⟨sub,attained, eq ▸ table_upper _ _ _ _ upper _ legal clear⟩

/-- A larger mandatory-label count dominates every possible weight and count
when the common bonus exceeds those secondary gains. In the bridge, bonus is
(one plus the largest total plan weight) times the radix. -/
theorem pin_priority (pinA pinB weightA weightB countA countB radix bonus : Nat)
    (more : pinA < pinB) (room : weightA*radix + countA < bonus) :
    pinA*bonus + weightA*radix + countA < pinB*bonus + weightB*radix + countB := by
  have step := Nat.mul_le_mul_right bonus (show pinA+1 ≤ pinB by omega)
  rw [Nat.add_mul,Nat.one_mul] at step
  omega

end AxisLabels
