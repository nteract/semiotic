import Mathlib.Algebra.Order.Field.Rat
import Mathlib.Data.List.Permutation

/-! An independent specification of the discrete NetworkFrame ordering objective.
Rows, counts and scores are natural numbers. Segment heights are exact rationals. Fixed time windows and fixed layers are graph inputs. -/
namespace NetworkOptimality

inductive Kind where | process | circular | dag deriving DecidableEq, Repr
inductive Priority where | crossings | groups | clearance deriving DecidableEq, Repr
inductive Side where | top | bottom deriving DecidableEq, Repr

structure Node where
  layer : Nat
  group : Option Nat
  deriving Repr

structure Edge where
  source : Nat
  target : Nat
  value : Nat
  startTime : Int
  endTime : Int
  deriving Repr

structure Graph where
  kind : Kind
  priority : Priority
  side : Side
  nodes : List Node
  edges : List Edge
  deriving Repr

abbrev Layout := List (List Nat)

structure Score where
  crossings : Nat
  grouping : Nat
  obstructions : Nat
  span : Nat
  deriving DecidableEq, Repr, BEq

def layer (g : Graph) (id : Nat) : Nat :=
  if g.kind = .process then 0 else (g.nodes[id]?).map (·.layer) |>.getD 0

/-- Authored order within each fixed layer. Process orders have one global lane block. -/
def blocks (g : Graph) : Layout := Id.run do
  let ids := List.range g.nodes.length
  if g.kind = .process then return [ids]
  let count := g.nodes.foldl (fun n v => max n (v.layer + 1)) 0
  return (List.range count).map fun i => ids.filter (fun id => layer g id == i)

def rank (g : Graph) (layout : Layout) (id : Nat) : Nat :=
  (layout[layer g id]?.getD []).idxOf id

def distance (a b : Nat) : Nat := (a - b) + (b - a)

/-- Each unordered pair contributes once, including when parallel edges have equal data. -/
def sumPairs {α : Type} (term : α → α → Nat) : List α → Nat
  | [] => 0
  | x :: xs => (xs.map (term x)).sum + sumPairs term xs

def forward (g : Graph) (e : Edge) : Bool :=
  g.kind == .process || layer g e.source < layer g e.target

/-- At a column inside its horizontal interval, a forward segment's row height is
    this exact numerator divided by its (strictly positive) horizontal extent. -/
def heightNumerator (row : Nat → Nat) (e : Edge) (start finish column : Nat) : Nat :=
  row e.source * (finish - column) + row e.target * (column - start)

/-- The difference of two linear height functions is linear on their common interval.
    Comparing numerators after cross multiplication detects strict endpoint-order reversal. -/
def dagCrossing (g : Graph) (row : Nat → Nat) (e f : Edge) : Nat := Id.run do
  let a := layer g e.source
  let b := layer g e.target
  let c := layer g f.source
  let d := layer g f.target
  let left := max a c
  let right := min b d
  unless left < right do return 0
  let first (x : Nat) := heightNumerator row e a b x * (d - c)
  let second (x : Nat) := heightNumerator row f c d x * (b - a)
  return if (first left < second left && second right < first right) ||
      (second left < first left && first right < second right) then 1 else 0

def straightHeight (g : Graph) (row : Nat → Nat) (e : Edge) (x : Nat) : ℚ :=
  let a := layer g e.source
  let b := layer g e.target
  (heightNumerator row e a b x : ℚ) / (b - a : Nat)

private theorem compare_height (m n widthM widthN : Nat) (hm : 0 < widthM) (hn : 0 < widthN) :
    m * widthN < n * widthM ↔ (m : ℚ) / widthM < (n : ℚ) / widthN := by
  have pm : (0 : ℚ) < widthM := by exact_mod_cast hm
  have pn : (0 : ℚ) < widthN := by exact_mod_cast hn
  rw [div_lt_div_iff₀ pm pn]
  norm_cast

/-- For any two strictly forward segments, the integer test is equivalent to strict
    reversal of their exact rational heights on a common interval of positive width. -/
theorem dagCrossing_iff (g : Graph) (row : Nat → Nat) (e f : Edge)
    (he : layer g e.source < layer g e.target) (hf : layer g f.source < layer g f.target) :
    dagCrossing g row e f = 1 ↔
      let l := max (layer g e.source) (layer g f.source)
      let r := min (layer g e.target) (layer g f.target)
      let y := straightHeight g row
      l < r ∧ ((y e l < y f l ∧ y f r < y e r) ∨ (y f l < y e l ∧ y e r < y f r)) := by
  have we := Nat.sub_pos_of_lt he
  have wf := Nat.sub_pos_of_lt hf
  by_cases overlap : max (layer g e.source) (layer g f.source) < min (layer g e.target) (layer g f.target)
  · simp [dagCrossing, overlap, straightHeight, compare_height _ _ _ _ we wf, compare_height _ _ _ _ wf we]
    simp only [← not_lt]
    tauto
  · simp [dagCrossing, overlap]

def crossing (g : Graph) (row : Nat → Nat) (e f : Edge) : Nat := Id.run do
  unless forward g e && forward g f do return 0
  if e.source == e.target || f.source == f.target || e.source == f.source ||
      e.target == f.target || e.source == f.target || e.target == f.source then return 0
  if g.kind == .dag then return dagCrossing g row e f
  if g.kind == .process then
    unless max e.startTime f.startTime < min e.endTime f.endTime do return 0
  else
    unless layer g e.source == layer g f.source do return 0
  let s := row e.source
  let t := row e.target
  let s' := row f.source
  let t' := row f.target
  return if (s < s' && t' < t) || (s' < s && t < t') then 1 else 0

def groupPenalty (g : Graph) (row : Nat → Nat) (a b : Nat) : Nat := Id.run do
  let groupA := (g.nodes[a]?).bind (·.group)
  let groupB := (g.nodes[b]?).bind (·.group)
  unless groupA.isSome && groupA == groupB do return 0
  let d := distance (row a) (row b)
  let layers := distance (layer g a) (layer g b)
  return if layers = 0 then d - 1 else if layers = 1 then d else 0

def edgeSpan (g : Graph) (layout : Layout) (row : Nat → Nat) (e : Edge) : Nat :=
  if forward g e then e.value * distance (row e.source) (row e.target)
  else
    let sideDistance (v : Nat) :=
      if g.side = .top then row v else (layout[layer g v]?.getD []).length - 1 - row v
    e.value * (2 + sideDistance e.source + sideDistance e.target)

/-- A node center lies exactly on a segment strictly between its endpoint layers. -/
def nodeObstruction (g : Graph) (row : Nat → Nat) (e : Edge) (node : Nat) : Nat :=
  let x := layer g node
  let a := layer g e.source
  let b := layer g e.target
  if a < x ∧ x < b ∧ heightNumerator row e a b x = row node * (b - a) then 1 else 0

/-- Two line segments coincide on a positive-length interval exactly when their
    linear heights agree at both ends of the interval. Shared endpoints are allowed. -/
def edgeObstruction (g : Graph) (row : Nat → Nat) (e f : Edge) : Nat :=
  let a := layer g e.source
  let b := layer g e.target
  let c := layer g f.source
  let d := layer g f.target
  let left := max a c
  let right := min b d
  let first (x : Nat) := heightNumerator row e a b x * (d - c)
  let second (x : Nat) := heightNumerator row f c d x * (b - a)
  if left < right ∧ first left = second left ∧ first right = second right then 1 else 0

private theorem height_eq_row (m width n : Nat) (hw : 0 < width) :
    m = n * width ↔ (m : ℚ) / width = n := by
  have pw : (width : ℚ) ≠ 0 := by exact_mod_cast hw.ne'
  rw [div_eq_iff pw]
  norm_cast

private theorem heights_equal (m n widthM widthN : Nat) (hm : 0 < widthM) (hn : 0 < widthN) :
    m * widthN = n * widthM ↔ (m : ℚ) / widthM = (n : ℚ) / widthN := by
  have pm : (widthM : ℚ) ≠ 0 := by exact_mod_cast hm.ne'
  have pn : (widthN : ℚ) ≠ 0 := by exact_mod_cast hn.ne'
  rw [div_eq_div_iff pm pn]
  norm_cast

theorem nodeObstruction_iff (g : Graph) (row : Nat → Nat) (e : Edge) (v : Nat)
    (forward : layer g e.source < layer g e.target) :
    nodeObstruction g row e v = 1 ↔
      layer g e.source < layer g v ∧ layer g v < layer g e.target ∧
      straightHeight g row e (layer g v) = row v := by
  simp [nodeObstruction, straightHeight, height_eq_row _ _ _ (Nat.sub_pos_of_lt forward)]

theorem edgeObstruction_iff (g : Graph) (row : Nat → Nat) (e f : Edge)
    (he : layer g e.source < layer g e.target) (hf : layer g f.source < layer g f.target) :
    edgeObstruction g row e f = 1 ↔
      let l := max (layer g e.source) (layer g f.source)
      let r := min (layer g e.target) (layer g f.target)
      let y := straightHeight g row
      l < r ∧ y e l = y f l ∧ y e r = y f r := by
  simp [edgeObstruction, straightHeight, heights_equal _ _ _ _ (Nat.sub_pos_of_lt he) (Nat.sub_pos_of_lt hf), and_assoc]

def obstructions (g : Graph) (row : Nat → Nat) : Nat :=
  if g.kind = .dag then
    let nodes := List.range g.nodes.length
    let throughNodes := g.edges.map fun e => (nodes.map (nodeObstruction g row e)).sum
    throughNodes.sum + sumPairs (edgeObstruction g row) g.edges
  else 0

def score (g : Graph) (layout : Layout) : Score :=
  let row := rank g layout
  ⟨sumPairs (crossing g row) g.edges,
   sumPairs (groupPenalty g row) (List.range g.nodes.length),
   obstructions g row,
   (g.edges.map (edgeSpan g layout row)).sum⟩

def noWorse (priority : Priority) (s t : Score) : Bool :=
  let lex (a b c d w x y z : Nat) :=
    a < w || (a == w && (b < x || (b == x && (c < y || (c == y && d ≤ z)))))
  match priority with
  | .crossings => lex s.crossings s.grouping s.obstructions s.span t.crossings t.grouping t.obstructions t.span
  | .groups => lex s.grouping s.crossings s.obstructions s.span t.grouping t.crossings t.obstructions t.span
  | .clearance => lex s.obstructions s.crossings s.grouping s.span t.obstructions t.crossings t.grouping t.span

/-- Legal orders preserve the vertex multiset of *each* layer. -/
def Feasible : Layout → Layout → Prop
  | [], [] => True
  | a :: as, b :: bs => b.Perm a ∧ Feasible as bs
  | _, _ => False

def feasibleB : Layout → Layout → Bool
  | [], [] => true
  | a :: as, b :: bs => decide (b.Perm a) && feasibleB as bs
  | _, _ => false

theorem feasibleB_spec (base candidate : Layout) :
    feasibleB base candidate = true ↔ Feasible base candidate := by
  induction base generalizing candidate with
  | nil => cases candidate <;> simp [feasibleB, Feasible]
  | cons a as ih => cases candidate <;> simp [feasibleB, Feasible, ih]

def orders : Layout → List Layout
  | [] => [[]]
  | a :: as => a.permutations'.flatMap fun p => (orders as).map (p :: ·)

/-- The independent enumeration covers exactly the semantics of per-layer permutations. -/
theorem mem_orders_iff (base candidate : Layout) :
    candidate ∈ orders base ↔ Feasible base candidate := by
  induction base generalizing candidate with
  | nil => cases candidate <;> simp [orders, Feasible]
  | cons a as ih =>
    cases candidate with
    | nil => simp [orders, Feasible]
    | cons b bs =>
      simp [orders, Feasible, List.mem_permutations', ih]

def verifiedScore (g : Graph) (candidate : Layout) (reported : Score) : Bool :=
  feasibleB (blocks g) candidate && decide (score g candidate = reported)

def checkOptimal (g : Graph) (candidate : Layout) (reported : Score) : Bool :=
  verifiedScore g candidate reported &&
    (orders (blocks g)).all (fun other => noWorse g.priority reported (score g other))

def Optimal (g : Graph) (candidate : Layout) (reported : Score) : Prop :=
  Feasible (blocks g) candidate ∧ score g candidate = reported ∧
    ∀ other, Feasible (blocks g) other →
      noWorse g.priority (score g candidate) (score g other) = true

def primary (priority : Priority) (s : Score) : Nat :=
  match priority with
  | .crossings => s.crossings
  | .groups => s.grouping
  | .clearance => s.obstructions

theorem noWorse_primary_le (p : Priority) (s t : Score) (h : noWorse p s t = true) :
    primary p s ≤ primary p t := by
  cases p <;> simp [noWorse, primary] at * <;> omega

/-- Even when later tie-breakers conflict, the selected first metric attains its global minimum. -/
theorem Optimal.primary_minimum {g : Graph} {candidate : Layout} {reported : Score}
    (h : Optimal g candidate reported) (other : Layout) (legal : Feasible (blocks g) other) :
    primary g.priority reported ≤ primary g.priority (score g other) := by
  rw [← h.2.1]
  exact noWorse_primary_le _ _ _ (h.2.2 other legal)

theorem checkOptimal_sound (g : Graph) (candidate : Layout) (reported : Score)
    (accepted : checkOptimal g candidate reported = true) : Optimal g candidate reported := by
  simp only [checkOptimal, verifiedScore, Bool.and_eq_true, feasibleB_spec, decide_eq_true_eq,
    List.all_eq_true] at accepted
  obtain ⟨⟨feasible, equal⟩, all⟩ := accepted
  refine ⟨feasible, equal, ?_⟩
  intro other legal
  rw [equal]
  exact all other ((mem_orders_iff _ _).mpr legal)

def checkBaseline (g : Graph) (candidate : Layout) (reported : Score) : Bool :=
  verifiedScore g candidate reported && noWorse g.priority reported (score g (blocks g))

def AtLeastAuthored (g : Graph) (candidate : Layout) (reported : Score) : Prop :=
  Feasible (blocks g) candidate ∧ score g candidate = reported ∧
    noWorse g.priority (score g candidate) (score g (blocks g)) = true

theorem checkBaseline_sound (g : Graph) (candidate : Layout) (reported : Score)
    (accepted : checkBaseline g candidate reported = true) : AtLeastAuthored g candidate reported := by
  simp only [checkBaseline, verifiedScore, Bool.and_eq_true, feasibleB_spec, decide_eq_true_eq] at accepted
  obtain ⟨⟨feasible, equal⟩, improves⟩ := accepted
  exact ⟨feasible, equal, equal ▸ improves⟩


/-- Move two consecutive nodes in a block by exchanging their positions. -/
def swapAt : Nat → List Nat → List Nat
  | 0, x :: y :: xs => y :: x :: xs
  | i+1, x :: xs => x :: swapAt i xs
  | _, xs => xs

def swapIn (base : Layout) (column row : Nat) : Layout :=
  base.modify column (swapAt row)

/-- The authored order or any single in-bounds adjacent swap within one fixed layer. -/
def WithinOneSwap (base candidate : Layout) : Prop :=
  candidate = base ∨ ∃ column row, column < base.length ∧
    row < (base[column]?.getD []).length - 1 ∧ candidate = swapIn base column row

def neighbors (base : Layout) : List Layout := base ::
  (List.range base.length).flatMap fun column =>
    (List.range ((base[column]?.getD []).length - 1)).map (swapIn base column)

theorem mem_neighbors_iff (base candidate : Layout) :
    candidate ∈ neighbors base ↔ WithinOneSwap base candidate := by
  simp only [neighbors, WithinOneSwap, List.mem_cons, List.mem_flatMap, List.mem_range, List.mem_map]
  constructor
  · rintro (h | ⟨column, hc, row, hr, equal⟩)
    · exact Or.inl h
    · exact Or.inr ⟨column, row, hc, hr, equal.symm⟩
  · rintro (h | ⟨column, row, hc, hr, equal⟩)
    · exact Or.inl h
    · exact Or.inr ⟨column, hc, row, hr, equal.symm⟩

def checkLocal (g : Graph) (candidate : Layout) (reported : Score) : Bool :=
  let near := neighbors (blocks g)
  verifiedScore g candidate reported && (near.contains candidate) &&
    near.all (fun other => noWorse g.priority reported (score g other))

def LocalOptimal (g : Graph) (candidate : Layout) (reported : Score) : Prop :=
  Feasible (blocks g) candidate ∧ score g candidate = reported ∧
    WithinOneSwap (blocks g) candidate ∧ ∀ other, WithinOneSwap (blocks g) other →
      noWorse g.priority (score g candidate) (score g other) = true

theorem checkLocal_sound (g : Graph) (candidate : Layout) (reported : Score)
    (accepted : checkLocal g candidate reported = true) : LocalOptimal g candidate reported := by
  simp only [checkLocal, verifiedScore, Bool.and_eq_true, feasibleB_spec, decide_eq_true_eq,
    List.contains_iff_mem, mem_neighbors_iff, List.all_eq_true] at accepted
  obtain ⟨⟨⟨feasible, equal⟩, near⟩, all⟩ := accepted
  refine ⟨feasible, equal, near, ?_⟩
  intro other allowed
  rw [equal]
  exact all other allowed

end NetworkOptimality
