import Std

/-! Discrete PhysicsFrame model. All geometric and kinematic calculations use exact integers. -/
namespace PhysicsFrame

structure Point where
  x : Int
  y : Int
  deriving DecidableEq, Repr

abbrev Layout := List Point

/-- An assignment has one permitted position for each body, in input order. -/
def Feasible : List (List Point) → Layout → Prop
  | [], [] => True
  | opts :: rest, p :: ps => p ∈ opts ∧ Feasible rest ps
  | _, _ => False

def feasibleB : List (List Point) → Layout → Bool
  | [], [] => true
  | opts :: rest, p :: ps => opts.contains p && feasibleB rest ps
  | _, _ => false

theorem feasibleB_iff (choices : List (List Point)) (ps : Layout) :
    feasibleB choices ps = true ↔ Feasible choices ps := by
  induction choices generalizing ps with
  | nil => cases ps <;> simp [feasibleB, Feasible]
  | cons opts rest ih => cases ps <;> simp [feasibleB, Feasible, ih]

/-- Independent Cartesian product. Completeness does not depend on Rust's search strategy. -/
def placements : List (List Point) → List Layout
  | [] => [[]]
  | opts :: rest => opts.flatMap fun p => (placements rest).map (p :: ·)

theorem mem_placements_iff (choices : List (List Point)) (ps : Layout) :
    ps ∈ placements choices ↔ Feasible choices ps := by
  induction choices generalizing ps with
  | nil => cases ps <;> simp [placements, Feasible]
  | cons opts rest ih => cases ps <;> simp [placements, Feasible, List.mem_flatMap, ih]

def clamp (low high x : Int) : Int := max low (min high x)

theorem clamp_bounded {low high : Int} (h : low ≤ high) (x : Int) :
    low ≤ clamp low high x ∧ clamp low high x ≤ high := by
  unfold clamp
  omega


structure Phase where
  x : Int
  y : Int
  vx : Int
  vy : Int
  deriving DecidableEq, Repr

def Phase.center (s : Phase) : Point := ⟨s.x, s.y⟩
def Phase.velocity (s : Phase) : Point := ⟨s.vx, s.vy⟩

structure Region where
  left : Int
  top : Int
  right : Int
  bottom : Int

structure Body where
  radius : Int
  region : Region
  initial : Phase
  fixed : Bool
  target : Point
  alternatives : List Point

inductive Priority where | separation | fidelity deriving DecidableEq
inductive Contacts where | observe | exchange deriving DecidableEq

def Enclosed (b : Body) (p : Point) : Prop :=
  b.region.left + b.radius ≤ p.x ∧ p.x ≤ b.region.right - b.radius ∧
  b.region.top + b.radius ≤ p.y ∧ p.y ≤ b.region.bottom - b.radius

instance (b : Body) (p : Point) : Decidable (Enclosed b p) := by unfold Enclosed; infer_instance

def projectAxis (lo hi position velocity acceleration : Int) : Int × Int :=
  let v := velocity + acceleration
  let trial := position + v
  (clamp lo hi trial, if (trial ≤ lo ∧ v < 0) ∨ (hi ≤ trial ∧ 0 < v) then 0 else v)

def project (g : Point) (b : Body) (s : Phase) : Phase :=
  if b.fixed then ⟨s.x, s.y, 0, 0⟩ else
    let x := projectAxis (b.region.left + b.radius) (b.region.right - b.radius) s.x s.vx g.x
    let y := projectAxis (b.region.top + b.radius) (b.region.bottom - b.radius) s.y s.vy g.y
    ⟨x.1, y.1, x.2, y.2⟩

theorem project_enclosed (g : Point) (b : Body) (s : Phase) (h : Enclosed b s.center) :
    Enclosed b (project g b s).center := by
  unfold Enclosed Phase.center at *
  simp only [project]
  split
  · exact h
  · exact ⟨(clamp_bounded (Int.le_trans h.1 h.2.1) _).1,
      (clamp_bounded (Int.le_trans h.1 h.2.1) _).2,
      (clamp_bounded (Int.le_trans h.2.2.1 h.2.2.2) _).1,
      (clamp_bounded (Int.le_trans h.2.2.1 h.2.2.2) _).2⟩

def squaredDistance (p q : Point) : Int :=
  (p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y)

def squaredSpeed (v : Point) : Int := v.x * v.x + v.y * v.y

/-- Reflect a mobile axis against a fixed disk, or exchange equal-mass mobile components. -/
def axisImpulse (fixedA fixedB : Bool) (a b : Int) : Int × Int :=
  if fixedA then (a, if fixedB then b else -b)
  else if fixedB then (-a, b) else (b, a)

theorem impulse_energy (fixedA fixedB : Bool) (a b : Int) :
    let out := axisImpulse fixedA fixedB a b
    out.1 * out.1 + out.2 * out.2 = a * a + b * b := by
  cases fixedA <;> cases fixedB <;> simp [axisImpulse, Int.neg_mul, Int.mul_neg, Int.add_comm]

def collide (a b : Body) (pa pb va vb : Point) : Point × Point := Id.run do
  let r := a.radius + b.radius
  if squaredDistance pa pb > r*r then return (va,vb)
  let dx := pb.x - pa.x
  let dy := pb.y - pa.y
  if dx.natAbs ≥ dy.natAbs then
    let sign : Int := if dx < 0 then -1 else 1
    if sign * (va.x - vb.x) ≤ 0 then return (va,vb)
    let out := axisImpulse a.fixed b.fixed va.x vb.x
    return (⟨out.1,va.y⟩, ⟨out.2,vb.y⟩)
  else
    let sign : Int := if dy < 0 then -1 else 1
    if sign * (va.y - vb.y) ≤ 0 then return (va,vb)
    let out := axisImpulse a.fixed b.fixed va.y vb.y
    return (⟨va.x,out.1⟩, ⟨vb.x,out.2⟩)

theorem contact_pair_energy (a b : Body) (pa pb va vb : Point) :
    let out := collide a b pa pb va vb
    squaredSpeed out.1 + squaredSpeed out.2 = squaredSpeed va + squaredSpeed vb := by
  have hx := impulse_energy a.fixed b.fixed va.x vb.x
  have hy := impulse_energy a.fixed b.fixed va.y vb.y
  simp only [collide, Id.run, pure, squaredSpeed]
  repeat' split
  all_goals first | rfl | (dsimp only at *; omega)

def updatePair (bodies : List Body) (projected : List Phase) (i j : Nat)
    (velocities : List Point) : List Point := Id.run do
  let some a := bodies[i]? | return velocities
  let some b := bodies[j]? | return velocities
  let some pa := projected[i]? | return velocities
  let some pb := projected[j]? | return velocities
  let some va := velocities[i]? | return velocities
  let some vb := velocities[j]? | return velocities
  let out := collide a b pa.center pb.center va vb
  return (velocities.set i out.1).set j out.2

def exchange (bodies : List Body) (projected : List Phase) : List Point :=
  (List.range bodies.length).foldl (fun vs i =>
    (List.range (bodies.length - (i+1))).foldl (fun w k => updatePair bodies projected i (i+1+k) w)
      vs) (projected.map Phase.velocity)

def withVelocities : List Phase → List Point → List Phase
  | s :: ss, v :: vs => {s with vx := v.x, vy := v.y} :: withVelocities ss vs
  | ss, _ => ss

def advance (g : Point) (mode : Contacts) (bs : List Body) (ss : List Phase) : List Phase :=
  let projected := List.zipWith (project g) bs ss
  match mode with
    | .observe => projected
    | .exchange => withVelocities projected (exchange bs projected)

def Fits : List Body → List Phase → Prop
  | [], [] => True
  | b :: bs, s :: ss => Enclosed b s.center ∧ Fits bs ss
  | _, _ => False

def fitsB : List Body → List Phase → Bool
  | [], [] => true
  | b :: bs, s :: ss => decide (Enclosed b s.center) && fitsB bs ss
  | _, _ => false

theorem fitsB_iff (bs : List Body) (ss : List Phase) : fitsB bs ss = true ↔ Fits bs ss := by
  induction bs generalizing ss with
  | nil => cases ss <;> simp [Fits, fitsB]
  | cons b bs ih => cases ss <;> simp [Fits, fitsB, ih]

theorem fits_arity {bs : List Body} {ss : List Phase} (h : Fits bs ss) : ss.length = bs.length := by
  induction bs generalizing ss with
  | nil => cases ss <;> simp_all [Fits]
  | cons b bs ih => cases ss <;> simp_all [Fits]

theorem projected_fits (g : Point) {bs : List Body} {ss : List Phase} (h : Fits bs ss) :
    Fits bs (List.zipWith (project g) bs ss) := by
  induction bs generalizing ss with
  | nil => cases ss <;> simp_all [Fits]
  | cons b bs ih =>
    cases ss with
    | nil => simp [Fits] at h
    | cons s ss => exact ⟨project_enclosed _ _ _ h.1, ih h.2⟩

theorem withVelocities_fits {bs : List Body} {ss : List Phase} (h : Fits bs ss) (vs : List Point) :
    Fits bs (withVelocities ss vs) := by
  induction bs generalizing ss vs with
  | nil => cases ss <;> simp_all [Fits, withVelocities]
  | cons b bs ih =>
    cases ss with
    | nil => simp [Fits] at h
    | cons s ss =>
      cases vs with
      | nil => exact h
      | cons v vs => exact ⟨h.1, ih h.2 vs⟩

theorem advance_fits (g : Point) (mode : Contacts) {bs : List Body} {ss : List Phase} (h : Fits bs ss) :
    Fits bs (advance g mode bs ss) := by
  cases mode with
  | observe => exact projected_fits g h
  | exchange => exact withVelocities_fits (projected_fits g h) _

def simulate (g : Point) (mode : Contacts) (bs : List Body) : Nat → List Phase → List (List Phase)
  | 0, ss => [ss]
  | n+1, ss => ss :: simulate g mode bs n (advance g mode bs ss)

theorem trace_length (g : Point) (mode : Contacts) (bs : List Body) (n : Nat) (ss : List Phase) :
    (simulate g mode bs n ss).length = n+1 := by
  induction n generalizing ss <;> simp_all [simulate]

/-- Every body in every tick remains enclosed in its own region, and the input arity is preserved. -/
theorem trace_safety (g : Point) (mode : Contacts) (bs : List Body) (ticks : Nat) (ss : List Phase)
    (h : Fits bs ss) {frame : List Phase} (atTick : frame ∈ simulate g mode bs ticks ss) :
    Fits bs frame ∧ frame.length = bs.length := by
  suffices ok : Fits bs frame from ⟨ok, fits_arity ok⟩
  induction ticks generalizing ss with
  | zero => simp [simulate] at atTick; exact atTick ▸ h
  | succ n ih =>
    rcases List.mem_cons.mp atTick with eq | mem
    · exact eq ▸ h
    · exact ih _ (advance_fits _ _ h) mem


structure Score where
  overlaps : Nat
  penetration : Nat
  displacement : Nat
  deriving DecidableEq, Repr

def initial (bs : List Body) : List Phase := bs.map Body.initial

def terminal (trace : List (List Phase)) : Layout := (trace.getLast?.getD []).map Phase.center

/-- The last simulated center is always an option, including for fixed bodies. -/
def choices (bs : List Body) (last : Layout) : List (List Point) :=
  List.zipWith (fun b p => (p :: b.alternatives).eraseDups) bs last

def pairDeficit (a b : Body × Point) : Nat :=
  let r := a.1.radius + b.1.radius
  Int.toNat (r*r - squaredDistance a.2 b.2)

/-- A positive deficit is exactly strict disk overlap. Tangency incurs zero penalty. -/
theorem positive_deficit_iff (a b : Body × Point) :
    0 < pairDeficit a b ↔ squaredDistance a.2 b.2 <
      (a.1.radius + b.1.radius) * (a.1.radius + b.1.radius) := by
  simp only [pairDeficit, Int.lt_toNat, Int.natCast_zero]
  omega

def pairDeficits : List (Body × Point) → List Nat
  | [] => []
  | a :: rest => rest.map (pairDeficit a) ++ pairDeficits rest

def score (bs : List Body) (layout : Layout) : Score :=
  let items := bs.zip layout
  let deficits := pairDeficits items
  ⟨(deficits.filter (0 < ·)).length, deficits.sum,
   (items.map fun (b,p) => (squaredDistance p b.target).toNat).sum⟩

def primary : Priority → Score → Nat
  | .separation, s => s.overlaps
  | .fidelity, s => s.displacement

def noWorse (p : Priority) (s t : Score) : Bool :=
  let lex (a b c x y z : Nat) :=
    decide (a < x ∨ (a = x ∧ (b < y ∨ (b = y ∧ c ≤ z))))
  match p with
    | .separation => lex s.overlaps s.penetration s.displacement t.overlaps t.penetration t.displacement
    | .fidelity => lex s.displacement s.overlaps s.penetration t.displacement t.overlaps t.penetration

theorem primary_le {p : Priority} {s t : Score} (h : noWorse p s t = true) :
    primary p s ≤ primary p t := by
  cases p <;> simp [noWorse, primary] at * <;> omega

def Verified (bs : List Body) (opts : List (List Point)) (xs : Layout) (reported : Score) : Prop :=
  Feasible opts xs ∧ score bs xs = reported

def checkedScore (bs : List Body) (opts : List (List Point)) (xs : Layout) (reported : Score) : Bool :=
  feasibleB opts xs && decide (score bs xs = reported)

theorem checkedScore_iff (bs : List Body) (opts : List (List Point)) (xs : Layout) (reported : Score) :
    checkedScore bs opts xs reported = true ↔ Verified bs opts xs reported := by
  simp [checkedScore, Verified, feasibleB_iff]

def GlobalOptimum (p : Priority) (bs : List Body) (opts : List (List Point))
    (xs : Layout) (reported : Score) : Prop :=
  Verified bs opts xs reported ∧ ∀ other, Feasible opts other → noWorse p reported (score bs other)

def checkGlobal (p : Priority) (bs : List Body) (opts : List (List Point))
    (xs : Layout) (reported : Score) : Bool :=
  checkedScore bs opts xs reported && (placements opts).all (fun other => noWorse p reported (score bs other))

theorem checkGlobal_sound (p : Priority) (bs : List Body) (opts : List (List Point))
    (xs : Layout) (reported : Score) (h : checkGlobal p bs opts xs reported) :
    GlobalOptimum p bs opts xs reported := by
  simp only [checkGlobal, Bool.and_eq_true, checkedScore_iff, List.all_eq_true] at h
  exact ⟨h.1, fun other legal => h.2 other ((mem_placements_iff _ _).mpr legal)⟩

def changes (a b : Layout) : Nat := ((a.zip b).filter fun (x,y) => x != y).length

def LocalOptimum (p : Priority) (bs : List Body) (opts : List (List Point))
    (authored xs : Layout) (reported : Score) : Prop :=
  Verified bs opts xs reported ∧ changes authored xs ≤ 1 ∧
    ∀ other, Feasible opts other → changes authored other ≤ 1 → noWorse p reported (score bs other)

def checkLocal (p : Priority) (bs : List Body) (opts : List (List Point))
    (authored xs : Layout) (reported : Score) : Bool :=
  checkedScore bs opts xs reported && decide (changes authored xs ≤ 1) &&
    (placements opts).all fun other =>
      if changes authored other ≤ 1 then noWorse p reported (score bs other) else true

theorem checkLocal_sound (p : Priority) (bs : List Body) (opts : List (List Point))
    (authored xs : Layout) (reported : Score) (h : checkLocal p bs opts authored xs reported) :
    LocalOptimum p bs opts authored xs reported := by
  simp only [checkLocal, Bool.and_eq_true, checkedScore_iff, decide_eq_true_eq,
    List.all_eq_true] at h
  refine ⟨h.1.1, h.1.2, ?_⟩
  intro other legal near
  simpa [near] using h.2 other ((mem_placements_iff _ _).mpr legal)


def inBoardB (w h : Int) (b : Body) : Bool :=
  decide (0 ≤ b.region.left ∧ b.region.right ≤ w ∧ 0 ≤ b.region.top ∧ b.region.bottom ≤ h)

def BoardFits (w h : Int) : List Body → Layout → Prop
  | [], [] => True
  | b :: bs, p :: ps => (b.radius ≤ p.x ∧ p.x + b.radius ≤ w ∧
      b.radius ≤ p.y ∧ p.y + b.radius ≤ h) ∧ BoardFits w h bs ps
  | _, _ => False

theorem fits_board {w h : Int} {bs : List Body} {ss : List Phase} (regions : bs.all (inBoardB w h))
    (ok : Fits bs ss) : BoardFits w h bs (ss.map Phase.center) := by
  induction bs generalizing ss with
  | nil => cases ss <;> simp_all [Fits, BoardFits]
  | cons b bs ih =>
    cases ss with
    | nil => simp [Fits] at ok
    | cons s ss =>
      have bounds := ok.1
      simp only [List.all_cons, Bool.and_eq_true] at regions
      have inner := regions.1
      simp only [inBoardB, decide_eq_true_eq] at inner
      unfold Enclosed at bounds
      exact ⟨by omega, ih regions.2 ok.2⟩

def boundedLayout (bs : List Body) (xs : Layout) : Bool :=
  fitsB bs (xs.map fun p => ⟨p.x, p.y, 0, 0⟩)

/-- Count all independent body assignments without materializing the product. -/
def capacity : List (List Point) → Nat
  | [] => 1
  | xs :: rest => xs.length * capacity rest

theorem placements_length (opts : List (List Point)) : (placements opts).length = capacity opts := by
  induction opts with
  | nil => rfl
  | cons xs rest ih =>
    simp only [placements, capacity, List.length_flatMap, List.length_map, ih]
    exact (List.map_const (l := xs) (b := capacity rest)) ▸ List.sum_replicate_nat

def Separated (a b : Body × Point) : Prop :=
  (a.1.radius + b.1.radius) * (a.1.radius + b.1.radius) ≤ squaredDistance a.2 b.2

private theorem noDeficits_iff (items : List (Body × Point)) :
    (∀ d ∈ pairDeficits items, ¬0 < d) ↔ items.Pairwise Separated := by
  induction items with
  | nil => simp [pairDeficits]
  | cons a rest ih =>
    rw [List.pairwise_cons, ← ih]
    constructor
    · intro no
      constructor
      · intro b hb
        have absent := no (pairDeficit a b) (List.mem_append_left _ (List.mem_map.mpr ⟨b, hb, rfl⟩))
        exact Int.le_of_not_gt (fun lt => absent ((positive_deficit_iff _ _).mpr lt))
      · intro d hd
        exact no d (List.mem_append_right _ hd)
    · rintro ⟨front, tail⟩ d hd
      rcases List.mem_append.mp hd with first | rest
      · obtain ⟨b, hb, rfl⟩ := List.mem_map.mp first
        exact fun positive => Int.not_lt_of_ge (front b hb) ((positive_deficit_iff a b).mp positive)
      · exact tail d rest

theorem zero_overlaps_iff (bs : List Body) (layout : Layout) :
    (score bs layout).overlaps = 0 ↔ (bs.zip layout).Pairwise Separated := by
  simpa [score, List.filter_eq_nil_iff] using noDeficits_iff (bs.zip layout)

end PhysicsFrame
