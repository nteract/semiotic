import PhysicsFrame

namespace PhysicsFrame

/-- Each chosen center has least squared target error in its body's finite domain. -/
def individuallyNearest : List Body → List (List Point) → Layout → Bool
  | [], [], [] => true
  | b :: bs, opts :: rest, p :: ps =>
    opts.all (fun q => decide ((squaredDistance p b.target).toNat ≤ (squaredDistance q b.target).toNat))
      && individuallyNearest bs rest ps
  | _, _, _ => false

private theorem displacement_cons (b : Body) (bs : List Body) (p : Point) (ps : Layout) :
    (score (b :: bs) (p :: ps)).displacement =
      (squaredDistance p b.target).toNat + (score bs ps).displacement := by
  simp [score, List.zip, List.zipWith]

/-- Summing componentwise lower bounds gives a lower bound over every configuration. -/
theorem nearest_displacement_le (bs : List Body) (opts : List (List Point)) (xs ys : Layout)
    (nearest : individuallyNearest bs opts xs = true) (legal : Feasible opts ys) :
    (score bs xs).displacement ≤ (score bs ys).displacement := by
  induction bs generalizing opts xs ys with
  | nil => simp [score]
  | cons b bs ih =>
    cases opts with
    | nil => simp [individuallyNearest] at nearest
    | cons choices rest =>
      cases xs with
      | nil => simp [individuallyNearest] at nearest
      | cons p ps =>
        cases ys with
        | nil => simp [Feasible] at legal
        | cons q qs =>
          simp only [individuallyNearest, Bool.and_eq_true, List.all_eq_true, decide_eq_true_eq] at nearest
          obtain ⟨mem, feasible⟩ := legal
          rw [displacement_cons, displacement_cons]
          exact Nat.add_le_add (nearest.1 q mem) (ih rest ps qs nearest.2 feasible)

def checkSeparable (bs : List Body) (opts : List (List Point)) (xs : Layout) (reported : Score) : Bool :=
  checkedScore bs opts xs reported && decide (reported.overlaps = 0 ∧ reported.penetration = 0) &&
    individuallyNearest bs opts xs

/-- A feasible position assignment attaining all three metric lower bounds is globally
    optimal for either lexicographic priority, independently of search budget. -/
theorem checkSeparable_sound (bs : List Body) (opts : List (List Point)) (xs : Layout) (reported : Score)
    (accepted : checkSeparable bs opts xs reported = true) (p : Priority) :
    GlobalOptimum p bs opts xs reported := by
  simp only [checkSeparable, Bool.and_eq_true, checkedScore_iff, decide_eq_true_eq] at accepted
  obtain ⟨⟨verified, ho, hp⟩, nearest⟩ := accepted
  refine ⟨verified, ?_⟩
  intro other legal
  have d := nearest_displacement_le bs opts xs other nearest legal
  rw [verified.2] at d
  cases p <;> simp [noWorse, ho, hp] <;> omega

end PhysicsFrame
