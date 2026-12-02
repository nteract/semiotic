import Mathlib.Algebra.Order.Field.Rat
import Mathlib.Tactic.Linarith

/-! Exact shelf packing with a preserved leaf sequence, integer width,
constant clearance, and a minimal integer diameter for every area weight. -/
namespace OrderedShelves

structure Problem where
  diameters : List Nat
  width : Nat
  gap : Nat

def segment (p : Problem) (i k : Nat) := (p.diameters.drop i).take k

def used (p : Problem) (i k : Nat) := (segment p i k).sum + (k-1)*p.gap

def fee (p : Problem) (i k : Nat) :=
  ((segment p i k).max?).getD 0 + if i = 0 then 0 else p.gap

def fits (p : Problem) (i k : Nat) := 0 < k ∧ i+k ≤ p.diameters.length ∧ used p i k ≤ p.width

def permitted (p : Problem) (i : Nat) : List Nat → Prop
  | [] => i = p.diameters.length
  | k::ks => fits p i k ∧ permitted p (i+k) ks

def checkBreaks (p : Problem) (i : Nat) : List Nat → Bool
  | [] => i == p.diameters.length
  | k::ks => decide (0 < k ∧ i+k ≤ p.diameters.length ∧ used p i k ≤ p.width) && checkBreaks p (i+k) ks

theorem breaks_iff (p : Problem) (i : Nat) (ks : List Nat) :
    checkBreaks p i ks = true ↔ permitted p i ks := by
  induction ks generalizing i with
  | nil => simp [checkBreaks,permitted]
  | cons k ks ih => simp [checkBreaks,permitted,fits,ih]

def height (p : Problem) (i : Nat) : List Nat → Nat
  | [] => 0
  | k::ks => fee p i k + height p (i+k) ks

/-- Lower bounds for all suffixes are a dual certificate. Every possible
first shelf leads to another suffix, so these inequalities bound all 2^(n-1)
possible sets of breaks at once. -/
theorem suffix_lower (p : Problem) (v : Nat → Nat) (zero : v p.diameters.length = 0)
    (step : ∀ i k, fits p i k → v i ≤ fee p i k + v (i+k))
    (i : Nat) (ks : List Nat) (legal : permitted p i ks) :
    v i ≤ height p i ks := by
  induction ks generalizing i with
  | nil => change i = _ at legal; simp [height,legal,zero]
  | cons k ks ih =>
    exact (step i k legal.1).trans (Nat.add_le_add_left (ih (i+k) legal.2) _)

def atSuffix (table : List Nat) (i : Nat) := (table[i]?).getD 0

def checkTable (p : Problem) (table : List Nat) : Bool :=
  table.length == p.diameters.length+1 && atSuffix table p.diameters.length == 0 &&
    (List.range p.diameters.length).all fun i => (List.range (p.diameters.length - i)).all fun j =>
      decide (used p i (j+1) > p.width ∨ atSuffix table i ≤ fee p i (j+1) + atSuffix table (i+(j+1)))

theorem table_lower (p : Problem) (table : List Nat) (ok : checkTable p table = true)
    (ks : List Nat) (legal : permitted p 0 ks) : atSuffix table 0 ≤ height p 0 ks := by
  simp only [checkTable,Bool.and_eq_true,beq_iff_eq] at ok
  apply suffix_lower p (atSuffix table) ok.1.2 _ 0 ks legal
  intro i k fit
  obtain ⟨hk,hw,allow⟩ := fit
  cases k with
  | zero => omega
  | succ j =>
    have bound := List.all_eq_true.mp (List.all_eq_true.mp ok.2 i (List.mem_range.mpr (by omega))) j
      (List.mem_range.mpr (by omega))
    exact (of_decide_eq_true bound).resolve_left (by omega)

/-- Equal-sized leaves fit at most capacity on each shelf. Filling that many
successively meets the lower bound on the row count, hence also total height. -/
theorem equal_row_count (ks : List Nat) (capacity : Nat) (positive : 0 < capacity)
    (cap : ∀ k ∈ ks, k ≤ capacity) :
    (ks.sum+capacity-1)/capacity ≤ ks.length := by
  have seats : ks.sum ≤ ks.length*capacity := by
    induction ks with
    | nil => simp
    | cons k ks ih =>
      have head := cap k (by simp)
      have tail := ih (fun a ha => cap a (by simp [ha]))
      simp [Nat.add_mul];omega
  have strict : (ks.sum+capacity-1)/capacity < ks.length+1 := by
    apply (Nat.div_lt_iff_lt_mul positive).2
    simp [Nat.add_mul]
    omega
  omega

theorem maximum_per_shelf (k d gap width : Nat) (positive : 0 < d)
    (nonempty : 0 < k) (fitsRow : k*d+(k-1)*gap ≤ width) :
    k ≤ (width+gap)/(d+gap) := by
  apply (Nat.le_div_iff_mul_le (by omega)).2
  obtain ⟨j,rfl⟩ := Nat.exists_eq_succ_of_ne_zero (by omega : k ≠ 0)
  simp [Nat.mul_add,Nat.add_mul] at *
  omega

/-- Certify that the reported envelope is the least integer large enough
for the diameter. This remains exact for nonsquare leaf values. -/
def envelope (value diameter : Nat) : Bool :=
  decide (0 < diameter ∧ 4*value ≤ diameter*diameter ∧ (diameter-1)*(diameter-1) < 4*value)

theorem envelope_least (value d other : Nat) (ok : envelope value d = true)
    (fitsOther : 4*value ≤ other*other) : d ≤ other := by
  obtain ⟨_,_,minimal⟩ := of_decide_eq_true ok
  by_contra h
  have le : other ≤ d-1 := by omega
  have square := Nat.mul_le_mul le le
  omega

theorem disk_inside {α : Type*} [Field α] [LinearOrder α] [IsStrictOrderedRing α]
    (radius diameter value : α) (_positive : 0 ≤ radius) (nonnegative : 0 ≤ diameter)
    (area : radius*radius = value) (fitsSquare : 4*value ≤ diameter*diameter) :
    2*radius ≤ diameter := by
  by_contra! bad
  have hp : 0 < (2*radius-diameter)*(2*radius+diameter) :=
    mul_pos (by linarith) (by linarith)
  nlinarith

theorem disk_gap {α : Type*} [Field α] [LinearOrder α] [IsStrictOrderedRing α]
    (x y a b gap left right : α) (l : x+a ≤ left)
    (space : left+gap ≤ right) (r : right ≤ y-b) : a+b+gap ≤ y-x := by linarith

end OrderedShelves
