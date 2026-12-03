import Mathlib.Tactic.Linarith

/-! Minimum total horizontal parent–child travel with prescribed leaf coordinates.
A branch can occupy any position in the ordered coordinate domain. Siblings
have disjoint or touching minimizer intervals in their reading order. -/
namespace BranchPlacement

variable {α : Type} [CommRing α] [LinearOrder α] [IsStrictOrderedRing α]

structure Band (α : Type) [LE α] where
  lo : α
  hi : α
  ordered : lo ≤ hi

def travel (x y : α) := if x ≤ y then y-x else x-y

def gap (i : Band α) (x : α) :=
  if x ≤ i.lo then i.lo-x else if i.hi ≤ x then x-i.hi else 0

def project (i : Band α) (x : α) := max i.lo (min x i.hi)

def Inside (i : Band α) (x : α) := i.lo ≤ x ∧ x ≤ i.hi

private theorem gap_inside {i : Band α} {x : α} (h : Inside i x) : gap i x = 0 := by
  obtain ⟨l,r⟩ := h
  unfold gap
  split_ifs <;> linarith

omit [CommRing α] [IsStrictOrderedRing α] in
private theorem project_inside (i : Band α) (x : α) : Inside i (project i x) :=
  ⟨le_max_left .., max_le i.ordered (min_le_right ..)⟩

private theorem project_gap (i : Band α) (x : α) : travel x (project i x) = gap i x := by
  by_cases lo : x ≤ i.lo
  · have hx := lo.trans i.ordered
    simp [project, min_eq_left hx, travel, gap, lo]
  · by_cases hi : i.hi ≤ x
    · simp [project, max_eq_right i.ordered, gap, lo, hi, travel]
      intro h
      linarith
    · have l := le_of_not_ge lo
      have r := le_of_not_ge hi
      simp [project, min_eq_left r, max_eq_right l, travel, gap, lo, hi]

private theorem gap_lipschitz (i : Band α) (x y : α) :
    gap i x ≤ travel x y + gap i y := by
  have h := i.ordered
  unfold travel gap
  split_ifs <;> linarith

/-- Adding one interval on each outer side creates a fixed minimum charge.
Every position between those exterior intervals attains the charge. -/
private theorem exterior_floor (l r : Band α) (x : α) :
    r.lo-l.hi ≤ gap l x + gap r x := by
  have hl := l.ordered
  have hr := r.ordered
  unfold gap
  split_ifs <;> linarith

private theorem exterior_tight (l r : Band α) {x : α}
    (h₁ : l.hi ≤ x) (h₂ : x ≤ r.lo) : gap l x + gap r x = r.lo-l.hi := by
  have hl := l.ordered
  have hr := r.ordered
  unfold gap
  split_ifs <;> linarith

private theorem central_pair (l r : Band α) (h : l.hi ≤ r.lo) (x : α) :
    r.lo-l.hi + gap ⟨l.hi,r.lo,h⟩ x ≤ gap l x + gap r x := by
  have hl := l.ordered
  have hr := r.ordered
  unfold gap
  dsimp
  split_ifs <;> linarith

/-- 'sum' places sibling costs at the same parent's coordinate. 'joint'
introduces a freely positioned branch with an edge to its external parent. -/
inductive Shape (α : Type) where
  | pin (atX : α)
  | sum (left right : Shape α)
  | joint (children : Shape α)

/-- Every possible internal coordinate is a legal choice for a joint. -/
inductive Drawing : Shape α → α → α → Prop where
  | pin (p x : α) : Drawing (.pin p) x (travel x p)
  | sum {a b x c d} : Drawing a x c → Drawing b x d → Drawing (.sum a b) x (c+d)
  | joint {a p x c} : Drawing a x c → Drawing (.joint a) p (travel p x+c)

/-- The complete lower envelope seen through a single parent edge. -/
structure Message (s : Shape α) (i : Band α) (c : α) : Prop where
  lower : ∀ x v, Drawing s x v → c + gap i x ≤ v
  reaches : ∀ x, Drawing s x (c + gap i x)

/-- The best free-root value, attained throughout its median interval. -/
structure Profile (s : Shape α) (i : Band α) (c : α) : Prop where
  lower : ∀ x v, Drawing s x v → c + gap i x ≤ v
  reaches : ∀ x, Inside i x → Drawing s x c

theorem leaf (p : α) : Message (.pin p) ⟨p,p,le_rfl⟩ 0 := by
  have eq (x : α) : 0 + gap ⟨p,p,le_rfl⟩ x = travel x p := by
    unfold gap travel
    dsimp
    split_ifs <;> linarith
  constructor
  · intro x v drawing
    cases drawing
    exact le_of_eq (eq x)
  · intro x
    rw [eq]
    exact .pin p x

theorem single {s : Shape α} {i c} (m : Message s i c) : Profile s i c := by
  refine ⟨m.lower, ?_⟩
  intro x hx
  simpa [gap_inside hx] using m.reaches x

/-- An even set of ordered children starts with the gap between the two
middle intervals. An odd set starts with the middle child via 'single'. -/
theorem middle {a b : Shape α} {l r : Band α} {c d : α}
    (lm : Message a l c) (rm : Message b r d) (h : l.hi ≤ r.lo) :
    Profile (.sum a b) ⟨l.hi,r.lo,h⟩ (c+d+(r.lo-l.hi)) := by
  constructor
  · intro x v drawing
    cases drawing with
    | sum left right =>
      have u := lm.lower _ _ left
      have v := rm.lower _ _ right
      have w := central_pair l r h x
      linarith
  · intro x hx
    have w := exterior_tight l r hx.1 hx.2
    have layout := Drawing.sum (lm.reaches x) (rm.reaches x)
    convert layout using 1
    linarith

theorem flank {a b s : Shape α} {l i r : Band α} {c d e : α}
    (lm : Message a l c) (inside : Profile s i d) (rm : Message b r e)
    (left : l.hi ≤ i.lo) (right : i.hi ≤ r.lo) :
    Profile (.sum a (.sum s b)) i (c+d+e+(r.lo-l.hi)) := by
  constructor
  · intro x v drawing
    cases drawing with
    | sum ld rest =>
      cases rest with
      | sum inner rd =>
        have u := lm.lower _ _ ld
        have v := inside.lower _ _ inner
        have w := rm.lower _ _ rd
        have z := exterior_floor l r x
        linarith
  · intro x hx
    have z := exterior_tight l r (left.trans hx.1) (hx.2.trans right)
    have layout := Drawing.sum (lm.reaches x) (Drawing.sum (inside.reaches x hx) (rm.reaches x))
    convert layout using 1
    linarith

/-- Bottom-up composition is exact for every possible parent coordinate.
Projecting that parent onto the median interval constructs one optimum. -/
theorem lift {s : Shape α} {i c} (m : Profile s i c) : Message (.joint s) i c := by
  constructor
  · intro p v drawing
    cases drawing with
    | @joint _ _ x v h =>
      have lower := m.lower _ _ h
      have lip := gap_lipschitz i p x
      linarith
  · intro p
    have chosen := Drawing.joint (p := p) (m.reaches _ (project_inside i p))
    rw [project_gap] at chosen
    simpa [add_comm] using chosen

/-- A returned drawing at the attained value is globally optimal over all
internal coordinates. This includes arbitrary real competitors when α = ℝ. -/
theorem global_minimum {s : Shape α} {i c} (m : Profile s i c) :
    (∃ x, Drawing s x c) ∧ ∀ x v, Drawing s x v → c ≤ v := by
  refine ⟨⟨i.lo,m.reaches _ ⟨le_rfl,i.ordered⟩⟩, ?_⟩
  intro x v d
  have h := m.lower _ _ d
  have z : 0 ≤ gap i x := by unfold gap; split_ifs <;> linarith
  linarith

private theorem travel_comm (p x : α) : travel x p = travel p x := by
  unfold travel
  split_ifs <;> linarith

/-- Adding the fixed parent as another pinned neighbor recovers every tie
in the augmented median interval. This justifies choosing the closest old
midpoint anywhere in that interval while preserving the subtree optimum. -/
theorem parent_ties {s : Shape α} {i j : Band α} {c d p : α}
    (free : Profile s i c) (augmented : Profile (.sum (.pin p) s) j d) :
    d = c + gap i p ∧ ∀ x, Inside j x → ∃ v, Drawing s x v ∧ travel p x + v = d := by
  have openJoint (x w : α) (layout : Drawing (.sum (.pin p) s) x w) :
      ∃ v, Drawing s x v ∧ travel p x + v = w := by
    cases layout with
    | sum fixed rest =>
      cases fixed
      exact ⟨_, rest, by rw [travel_comm]⟩
  have all := global_minimum augmented
  obtain ⟨x,hd⟩ := all.1
  obtain ⟨v,hv,he⟩ := openJoint _ _ hd
  have first := (lift free).lower p _ (Drawing.joint hv)
  rw [he] at first
  have concrete := Drawing.sum (Drawing.pin p (project i p)) (free.reaches _ (project_inside i p))
  have second := all.2 _ _ concrete
  rw [travel_comm, project_gap, add_comm] at second
  exact ⟨le_antisymm second first, fun x hx => openJoint _ _ (augmented.reaches x hx)⟩

end BranchPlacement
