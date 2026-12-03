import Std

namespace AnnotationPlacement

structure Rect where
  x : Int
  y : Int
  width : Nat
  height : Nat
  deriving Repr, DecidableEq

def area (r : Rect) := r.width * r.height

def span (a b c d : Int) : Nat := (min b d - max a c).toNat

def overlap (a b : Rect) : Nat :=
  span a.x (a.x + a.width) b.x (b.x + b.width) *
  span a.y (a.y + a.height) b.y (b.y + b.height)

def interiorIntersects (a b : Rect) : Prop :=
  max a.x b.x < min (a.x + a.width) (b.x + b.width) ∧
  max a.y b.y < min (a.y + a.height) (b.y + b.height)

def contains (outer inner : Rect) : Prop :=
  outer.x ≤ inner.x ∧ inner.x + inner.width ≤ outer.x + outer.width ∧
  outer.y ≤ inner.y ∧ inner.y + inner.height ≤ outer.y + outer.height

private theorem span_pos (a b c d : Int) : 0 < span a b c d ↔ max a c < min b d := by
  unfold span
  omega

theorem overlap_positive (a b : Rect) : 0 < overlap a b ↔ interiorIntersects a b := by
  unfold overlap interiorIntersects
  rw [← span_pos, ← span_pos]
  exact ⟨fun h => ⟨Nat.pos_of_mul_pos_right h, Nat.pos_of_mul_pos_left h⟩,
    fun ⟨h,k⟩ => Nat.mul_pos h k⟩

theorem outside_subtree (q outer inner : Rect) (enclosed : contains outer inner)
    (disjoint : overlap q outer = 0) : overlap q inner = 0 := by
  apply Nat.eq_zero_of_not_pos
  intro hit
  have hi := (overlap_positive q inner).1 hit
  have no : ¬ interiorIntersects q outer := by
    intro h
    have := (overlap_positive q outer).2 h
    omega
  simp only [contains] at enclosed
  simp only [interiorIntersects] at hi no
  omega

theorem full_overlap_contains (q outer : Rect)
    (positive : 0 < area outer) (full : overlap q outer = area outer) : contains q outer := by
  let sx := span q.x (q.x + q.width) outer.x (outer.x + outer.width)
  let sy := span q.y (q.y + q.height) outer.y (outer.y + outer.height)
  have hx : sx ≤ outer.width := by unfold sx span; omega
  have hy : sy ≤ outer.height := by unfold sy span; omega
  have product : sx * sy = outer.width * outer.height := full
  have w := Nat.pos_of_mul_pos_right positive
  have h := Nat.pos_of_mul_pos_left positive
  have equalWidth : sx = outer.width := by
    apply Nat.le_antisymm hx
    apply Nat.le_of_not_gt
    intro lt
    have less := Nat.mul_lt_mul_of_lt_of_le lt hy h
    omega
  have equalHeight : sy = outer.height := by
    apply Nat.le_antisymm hy
    apply Nat.le_of_not_gt
    intro lt
    have less := Nat.mul_lt_mul_of_pos_left lt w
    rw [equalWidth] at product
    omega
  unfold sx span at equalWidth
  unfold sy span at equalHeight
  unfold contains
  change 0 < outer.width at w
  change 0 < outer.height at h
  omega

theorem inside_subtree (q outer inner : Rect)
    (cover : contains q outer) (enclosed : contains outer inner) : overlap q inner = area inner := by
  rcases cover with ⟨hx,hx',hy,hy'⟩
  rcases enclosed with ⟨ix,ix',iy,iy'⟩
  unfold overlap span area
  rw [Int.min_eq_right (by omega), Int.max_eq_right (by omega),
    Int.min_eq_right (by omega), Int.max_eq_right (by omega)]
  congr 1 <;> omega

def covered (q : Rect) (rs : List Rect) := (rs.map (overlap q)).sum

theorem clear_iff (q : Rect) (rs : List Rect) :
    covered q rs = 0 ↔ ∀ r ∈ rs, ¬ interiorIntersects q r := by
  induction rs with
  | nil => simp [covered]
  | cons r tail ih =>
    change overlap q r + covered q tail = 0 ↔ _
    simp only [Nat.add_eq_zero_iff, ih, List.mem_cons, forall_eq_or_imp]
    have h := overlap_positive q r
    constructor
    · rintro ⟨zero, tailClear⟩
      exact ⟨fun hit => (by omega : ¬ 0 < overlap q r) (h.2 hit), tailClear⟩
    · rintro ⟨no, tailClear⟩
      exact ⟨Nat.eq_zero_of_not_pos (fun pos => no (h.1 pos)), tailClear⟩

inductive Slot | ne | nw | se | sw | east | west | north | south
  deriving Repr, DecidableEq

def Slot.rank : Slot → Nat
  | .ne => 0 | .nw => 1 | .se => 2 | .sw => 3
  | .east => 4 | .west => 5 | .north => 6 | .south => 7

def preference (preferred : Option Slot) (s : Slot) : Nat :=
  match preferred with
  | none => s.rank
  | some first => if s = first then 0 else if s.rank < first.rank then s.rank + 1 else s.rank

structure Label where
  x : Int
  y : Int
  width : Nat
  height : Nat
  previous : Option Slot
  preferred : Option Slot
  allowedDataOverlap : Nat
  deriving Repr, DecidableEq

def candidate (a : Label) (gap : Nat) (s : Slot) : Rect :=
  let x := a.x
  let y := a.y
  let w : Int := a.width
  let h : Int := a.height
  let g : Int := gap
  let (l,t) := match s with
    | .ne => (x+g,y-g-h)
    | .nw => (x-g-w,y-g-h)
    | .se => (x+g,y+g)
    | .sw => (x-g-w,y+g)
    | .east => (x+g,y-(a.height/2 : Nat))
    | .west => (x-g-w,y-(a.height/2 : Nat))
    | .north => (x-(a.width/2 : Nat),y-g-h)
    | .south => (x-(a.width/2 : Nat),y+g)
  ⟨l,t,a.width,a.height⟩

structure Cost where
  outside : Nat
  labels : Nat
  data : Nat
  moved : Nat
  rank : Nat
  deriving Repr, DecidableEq

def Cost.key (c : Cost) := [c.outside, c.labels, c.data, c.moved, c.rank]

def Cost.geometry (c : Cost) := [c.outside, c.labels, c.data]

def Cost.earlier (c : Cost) := [c.outside, c.labels]

structure Scene where
  bounds : Rect
  marks : List Rect
  gap : Nat

def rawData (sc : Scene) (a : Label) (s : Slot) : Nat :=
  covered (candidate a sc.gap s) sc.marks

def cost (sc : Scene) (placed : List Rect) (a : Label) (s : Slot) : Cost :=
  let r := candidate a sc.gap s
  ⟨area r - overlap r sc.bounds, covered r placed, rawData sc a s - a.allowedDataOverlap,
    if a.previous.isSome && a.previous != some s then 1 else 0, preference a.preferred s⟩

def cheaper (k : Slot → List Nat) (a b : Slot) : Slot := if k a ≤ k b then a else b

private theorem cheaper_bounds (k : Slot → List Nat) (a b : Slot) :
    k (cheaper k a b) ≤ k a ∧ k (cheaper k a b) ≤ k b := by
  unfold cheaper
  split
  · exact ⟨List.le_refl _, by assumption⟩
  · next no => exact ⟨(List.le_total _ _).resolve_left no, List.le_refl _⟩

theorem scan_minimum (k : Slot → List Nat) (rest : List Slot) (start : Slot) :
    ∀ s ∈ start :: rest, k (rest.foldl (cheaper k) start) ≤ k s := by
  induction rest generalizing start with
  | nil => simp
  | cons x xs ih =>
    intro s mem
    have h := ih (cheaper k start x)
    have best := h _ List.mem_cons_self
    have bounds := cheaper_bounds k start x
    rcases List.mem_cons.mp mem with rfl | tail
    · exact List.le_trans best bounds.1
    rcases List.mem_cons.mp tail with rfl | tail
    · exact List.le_trans best bounds.2
    · exact h _ (List.mem_cons_of_mem _ tail)

def choose (k : Slot → List Nat) : Slot :=
  [.nw,.se,.sw,.east,.west,.north,.south].foldl (cheaper k) .ne

theorem minimum (k : Slot → List Nat) (s : Slot) : k (choose k) ≤ k s := by
  apply scan_minimum
  cases s <;> simp

def winner (sc : Scene) (placed : List Rect) (a : Label) :=
  choose (fun s => (cost sc placed a s).key)

theorem winner_minimizes (sc : Scene) (placed : List Rect) (a : Label) (s : Slot) :
    (cost sc placed a (winner sc placed a)).key ≤ (cost sc placed a s).key := minimum (fun i => (cost sc placed a i).key) s

private theorem zero_geometry (a b : Cost) (best : a.key ≤ b.key)
    (clear : b.outside = 0 ∧ b.labels = 0 ∧ b.data = 0) :
    a.outside = 0 ∧ a.labels = 0 ∧ a.data = 0 := by
  simp only [Cost.key, List.cons_le_cons_iff] at best
  omega

/-- A fully visible option clearing protected labels and meeting the data allowance forces zero excess. -/
theorem clear_alternative (sc : Scene) (placed : List Rect) (a : Label) (s : Slot)
    (h : (cost sc placed a s).outside = 0 ∧ (cost sc placed a s).labels = 0 ∧ (cost sc placed a s).data = 0) :
    (cost sc placed a (winner sc placed a)).outside = 0 ∧
    (cost sc placed a (winner sc placed a)).labels = 0 ∧
    (cost sc placed a (winner sc placed a)).data = 0 :=
  zero_geometry _ _ (winner_minimizes sc placed a s) h

theorem move_when_occluded (sc : Scene) (placed : List Rect) (a : Label) (old alternative : Slot)
    (oldHit : 0 < (cost sc placed a old).data)
    (clear : (cost sc placed a alternative).outside = 0 ∧
      (cost sc placed a alternative).labels = 0 ∧ (cost sc placed a alternative).data = 0) :
    winner sc placed a ≠ old := by
  intro same
  have h := (clear_alternative sc placed a alternative clear).2.2
  rw [same] at h
  omega

/-- The previous slot wins every tie on the three geometric terms, even if another side was preferred. -/
theorem stay_when_tied (sc : Scene) (placed : List Rect) (a : Label) (old : Slot)
    (prev : a.previous = some old)
    (bestGeometry : ∀ s, (cost sc placed a old).geometry ≤ (cost sc placed a s).geometry) :
    winner sc placed a = old := by
  let chosen := winner sc placed a
  change chosen = old
  by_cases ne : chosen = old
  · exact ne
  exfalso
  have oldMove : (cost sc placed a old).moved = 0 := by simp [cost, prev]
  have newMove : (cost sc placed a chosen).moved = 1 := by
    have different : old ≠ chosen := Ne.symm ne
    simp [cost, prev, different]
  have hk : (cost sc placed a chosen).key ≤ (cost sc placed a old).key := winner_minimizes sc placed a old
  have hg := bestGeometry chosen
  simp only [Cost.key, Cost.geometry, List.cons_le_cons_iff] at hk hg
  omega

theorem zero_incumbent (sc : Scene) (placed : List Rect) (a : Label) (old : Slot)
    (prev : a.previous = some old)
    (clear : (cost sc placed a old).outside = 0 ∧ (cost sc placed a old).labels = 0 ∧
      (cost sc placed a old).data = 0) : winner sc placed a = old := by
  apply stay_when_tied sc placed a old prev
  intro s
  simp only [Cost.geometry, List.cons_le_cons_iff]
  rcases clear with ⟨zeroX, zeroL, zeroD⟩
  simp [zeroX, zeroL, zeroD]
  omega

theorem data_within_iff (sc : Scene) (placed : List Rect) (a : Label) (s : Slot) :
    (cost sc placed a s).data = 0 ↔ rawData sc a s ≤ a.allowedDataOverlap := by
  change rawData sc a s - a.allowedDataOverlap = 0 ↔ _
  omega

/-- The penalty is exactly the smallest amount one must add to the allowance to cover the raw area. -/
theorem data_excess_least (sc : Scene) (placed : List Rect) (a : Label) (s : Slot) (extra : Nat) :
    (cost sc placed a s).data ≤ extra ↔ rawData sc a s ≤ a.allowedDataOverlap + extra := by
  change rawData sc a s - a.allowedDataOverlap ≤ _ ↔ _
  omega

theorem zero_allowance_exact (sc : Scene) (placed : List Rect) (a : Label) (s : Slot)
    (strict : a.allowedDataOverlap = 0) : (cost sc placed a s).data = rawData sc a s := by
  simp [cost, strict]

theorem stay_within_allowance (sc : Scene) (placed : List Rect) (a : Label) (old : Slot)
    (previous : a.previous = some old)
    (earlierBest : ∀ s, (cost sc placed a old).earlier ≤ (cost sc placed a s).earlier)
    (within : rawData sc a old ≤ a.allowedDataOverlap) : winner sc placed a = old := by
  apply stay_when_tied sc placed a old previous
  intro s
  have front := earlierBest s
  have zero := (data_within_iff sc placed a old).2 within
  simp only [Cost.geometry, Cost.earlier, List.cons_le_cons_iff] at front ⊢
  simp [zero]
  omega

theorem protected_overlap_precedes_data (sc : Scene) (placed : List Rect) (a : Label) (old alt : Slot)
    (fit : (cost sc placed a alt).outside ≤ (cost sc placed a old).outside)
    (less : covered (candidate a sc.gap alt) placed < covered (candidate a sc.gap old) placed) :
    winner sc placed a ≠ old := by
  intro same
  have best := winner_minimizes sc placed a alt
  rw [same] at best
  change (cost sc placed a alt).labels < (cost sc placed a old).labels at less
  simp only [Cost.key, List.cons_le_cons_iff] at best
  omega

theorem move_above_allowance (sc : Scene) (placed : List Rect) (a : Label) (old alt : Slot)
    (hit : a.allowedDataOverlap < rawData sc a old) (within : rawData sc a alt ≤ a.allowedDataOverlap)
    (earlierNoWorse : (cost sc placed a alt).earlier ≤ (cost sc placed a old).earlier) :
    winner sc placed a ≠ old := by
  intro same
  have best := winner_minimizes sc placed a alt
  rw [same] at best
  have positive : (cost sc placed a old).data ≠ 0 :=
    fun hz => (Nat.not_le_of_gt hit) ((data_within_iff ..).1 hz)
  have zero := (data_within_iff sc placed a alt).2 within
  simp only [Cost.key, Cost.earlier, List.cons_le_cons_iff] at best earlierNoWorse
  omega

private theorem slot_zero (s : Slot) (hz : s.rank = 0) : s = .ne := by
  cases s <;> simp_all [Slot.rank]

private theorem top_preference (p : Option Slot) (s : Slot) (hz : preference p s = 0) :
    s = p.getD .ne := by
  cases p with
  | none => exact slot_zero s hz
  | some first =>
    simp only [preference] at hz
    by_cases same : s = first
    · exact same
    · simp only [same, ite_false] at hz
      by_cases before : s.rank < first.rank
      · simp [before] at hz
      · simp [before] at hz
        exact (slot_zero s hz).trans (slot_zero first (by omega)).symm

theorem zero_first (sc : Scene) (placed : List Rect) (a : Label) (first : Slot)
    (fresh : a.previous = none) (rankZero : preference a.preferred first = 0)
    (clear : (cost sc placed a first).outside = 0 ∧ (cost sc placed a first).labels = 0 ∧
      (cost sc placed a first).data = 0) : winner sc placed a = first := by
  let chosen := winner sc placed a
  have hk : (cost sc placed a chosen).key ≤ (cost sc placed a first).key :=
    winner_minimizes sc placed a first
  have firstRank : (cost sc placed a first).rank = 0 := rankZero
  have firstMove : (cost sc placed a first).moved = 0 := by simp [cost, fresh]
  simp only [Cost.key, List.cons_le_cons_iff] at hk
  have winRank : (cost sc placed a chosen).rank = 0 := by omega
  change preference a.preferred chosen = 0 at winRank
  change chosen = first
  exact (top_preference a.preferred chosen winRank).trans (top_preference a.preferred first rankZero).symm

structure Witness where
  slot : Slot
  rect : Rect
  score : Cost
  dataOverlap : Nat
  deriving DecidableEq, Repr

def witness (sc : Scene) (placed : List Rect) (a : Label) (s : Slot) : Witness :=
  ⟨s, candidate a sc.gap s, cost sc placed a s, rawData sc a s⟩

def replay (sc : Scene) (placed : List Rect) : List Label → List Witness
  | [] => []
  | a :: rest =>
    let w := witness sc placed a (winner sc placed a)
    w :: replay sc (w.rect :: placed) rest

def locallyOptimal (sc : Scene) (placed : List Rect) : List Label → List Witness → Prop
  | [], [] => True
  | a :: rest, w :: ws =>
      w = witness sc placed a w.slot ∧
      (∀ s, w.score.key ≤ (cost sc placed a s).key) ∧
      locallyOptimal sc (w.rect :: placed) rest ws
  | _, _ => False

theorem replay_locally_optimal (sc : Scene) (placed : List Rect) (labels : List Label) :
    locallyOptimal sc placed labels (replay sc placed labels) := by
  induction labels generalizing placed with
  | nil => trivial
  | cons a rest ih => exact ⟨rfl, winner_minimizes sc placed a, ih _⟩

private theorem rank_injective (s t : Slot) (same : s.rank = t.rank) : s = t := by
  cases s <;> cases t <;> simp_all [Slot.rank]

private theorem preference_injective (p : Option Slot) (s t : Slot)
    (same : preference p s = preference p t) : s = t := by
  cases p with
  | none => exact rank_injective s t same
  | some f =>
    by_cases sf : s = f
    · subst s
      have hz : preference (some f) t = 0 := same.symm.trans (by simp [preference])
      exact (top_preference _ t hz).symm
    by_cases tf : t = f
    · subst t
      exact top_preference _ s (same.trans (by simp [preference]))
    have ns : s.rank ≠ f.rank := fun h => sf (rank_injective _ _ h)
    have nt : t.rank ≠ f.rank := fun h => tf (rank_injective _ _ h)
    simp only [preference, sf, tf, ite_false] at same
    apply rank_injective
    split at same <;> split at same <;> omega

def given (sc : Scene) (placed : List Rect) : List Label → List Slot → List (List Nat)
  | a :: rest, s :: ss =>
    (cost sc placed a s).key :: given sc (candidate a sc.gap s :: placed) rest ss
  | _, _ => []

/-- In a strict priority order the first differing label decides the comparison.
    This order includes its slot rank before considering any lower-priority label. -/
theorem priority_sequence_optimal (sc : Scene) (placed : List Rect) (labels : List Label)
    (slots : List Slot) (lengths : slots.length = labels.length) :
    (replay sc placed labels).map (fun w => w.score.key) ≤ given sc placed labels slots := by
  induction labels generalizing placed slots with
  | nil => cases slots <;> simp_all [replay, given]
  | cons a rest ih =>
    cases slots with
    | nil => simp at lengths
    | cons s ss =>
      let best := winner sc placed a
      change (cost sc placed a best).key :: _ ≤ (cost sc placed a s).key :: _
      apply List.cons_le_cons_iff.mpr
      by_cases same : best = s
      · right
        refine ⟨by rw [same], ?_⟩
        change (replay sc (candidate a sc.gap best :: placed) rest).map _ ≤ given sc (candidate a sc.gap s :: placed) rest ss
        rw [same]
        exact ih _ _ (by simpa using lengths)
      · left
        apply Std.lt_of_le_of_ne (winner_minimizes sc placed a s)
        intro equal
        have ranks : preference a.preferred best = preference a.preferred s := by
          change (cost sc placed a best).rank = (cost sc placed a s).rank
          simp only [Cost.key, List.cons.injEq, and_true] at equal
          exact equal.2.2.2.2
        exact same (preference_injective _ _ _ ranks)

end AnnotationPlacement
