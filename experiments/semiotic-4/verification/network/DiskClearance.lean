import Mathlib.Algebra.Order.Field.Rat
import Mathlib.Tactic.Linarith

/-! Geometry is expressed in integer millipixels. The continuous variable is
the squared isotropic scale of centers and viewBox. Painted disk radii stay fixed. -/
namespace DiskClearance

structure Disk where
  x : Nat
  y : Nat
  radius : Nat
  deriving DecidableEq

structure Limit where
  need : Nat
  haveSpace : Nat
  deriving DecidableEq

def delta (a b : Nat) := (a-b)+(b-a)
def pairLimit (pad : Nat) (a b : Disk) : Limit :=
  ⟨(a.radius+b.radius+pad)^2, (delta a.x b.x)^2+(delta a.y b.y)^2⟩
def pairs (pad : Nat) : List Disk → List Limit
  | [] => []
  | a::ds => ds.map (pairLimit pad a) ++ pairs pad ds

def limits (width height pad : Nat) (ds : List Disk) : List Limit :=
  ⟨1,1⟩ :: (ds.map (fun d => ⟨(d.radius+pad)^2,(min (min d.x (width-d.x)) (min d.y (height-d.y)))^2⟩)) ++ pairs pad ds

def feasible {K : Type*} [Field K] [LinearOrder K] (cs : List Limit) (t : K) : Prop :=
  ∀ c ∈ cs, 0 < c.haveSpace ∧ (c.need : K)/c.haveSpace ≤ t
def atScale (num den : Nat) (cs : List Limit) : Bool :=
  cs.all fun c => decide (0 < c.haveSpace ∧ c.need*den ≤ num*c.haveSpace)
def lower (num den : Nat) (cs : List Limit) : Bool :=
  cs.any fun c => decide ((c.haveSpace=0) ∨ (0 < c.haveSpace ∧ num*c.haveSpace ≤ c.need*den))

/-- The strongest requirement has a physical witness (two disks, the nearest
boundary, or the original scale). Cross multiplication makes the replay exact
for every linearly ordered field, including rational and real squared scales. -/
theorem attained {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]
    (num den : Nat) (hd : 0 < den) (cs : List Limit) (fit : atScale num den cs = true) :
    feasible cs ((num:K)/den) := by
  intro c hc
  obtain ⟨positive,ineq⟩ := of_decide_eq_true (List.all_eq_true.mp fit c hc)
  refine ⟨positive, (div_le_div_iff₀ (by exact_mod_cast positive) (by exact_mod_cast hd)).mpr ?_⟩
  exact_mod_cast ineq

theorem minimal {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]
    (num den : Nat) (hd : 0 < den) (cs : List Limit) (bound : lower num den cs = true)
    (t : K) (fit : feasible cs t) : (num:K)/den ≤ t := by
  obtain ⟨c,hc,h⟩ := List.any_eq_true.mp bound
  obtain ⟨positive,req⟩ := fit c hc
  rcases of_decide_eq_true h with zero | ⟨_,ineq⟩
  · omega
  · apply le_trans _ req
    apply (div_le_div_iff₀ (by exact_mod_cast hd) (by exact_mod_cast positive)).mpr
    exact_mod_cast ineq

theorem minimumTicks (num den ticks : Nat) (valid : 0 < ticks)
    (fit : num*1000000 ≤ ticks^2*den)
    (previous : (ticks-1)^2*den < num*1000000) :
    num*1000000 ≤ ticks^2*den ∧ ∀ k, num*1000000 ≤ k^2*den → ticks ≤ k := by
  refine ⟨fit,?_⟩
  intro k enough
  by_contra! small
  have le : k ≤ ticks-1 := by omega
  have smaller := Nat.mul_le_mul_right den (Nat.pow_le_pow_left le 2)
  omega

theorem impossible {K : Type*} [Field K] [LinearOrder K]
    (cs : List Limit) (bad : cs.any (fun c => decide (c.haveSpace=0)) = true) :
    ∀ t : K, ¬feasible cs t := by
  obtain ⟨c,hc,h⟩ := List.any_eq_true.mp bad
  intro t fit
  have a:= (fit c hc).1
  have b := of_decide_eq_true h
  omega

/-- An x or y separation exceeding a known squared distance safely prunes a
pair from an equal-radius closest-pair sweep. -/
theorem sweepPrune (x y best : Nat) (skip : best < x^2 ∨ best < y^2) : best < x^2+y^2 := by omega

/-- With a common painted radius the numerator is fixed. Every positive
squared separation at least as large as the closest pair's demands at most
the expansion already required by that closest pair. -/
theorem closestPairDominates {K : Type*} [Field K] [LinearOrder K] [IsStrictOrderedRing K]
    (need closest distance : Nat) (positive : 0 < closest) (nearest : closest ≤ distance) :
    (need : K) / distance ≤ (need : K) / closest := by
  have posDistance := lt_of_lt_of_le positive nearest
  apply (div_le_div_iff₀ (by exact_mod_cast posDistance) (by exact_mod_cast positive)).mpr
  exact_mod_cast Nat.mul_le_mul_left need nearest

end DiskClearance
