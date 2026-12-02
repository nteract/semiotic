import NetworkOptimality
import ProcessClearance
import Mathlib.Algebra.BigOperators.Group.List.Basic
import Mathlib.Data.Finset.Basic

/-! Fixed-price crossings in layered drawings. The order theorems have no
limit on the number of columns, rows or links. -/
namespace LayeredOptimality

/-- A stack of ports inside separated row bands preserves the vertex order.
Applies independently to both ends of an adjacent-column Sankey link. -/
theorem separated_ports {bottomA topB portA portB : ℚ}
    (a : portA ≤ bottomA) (b : topB ≤ portB) (gap : bottomA < topB) :
    portA < portB := lt_of_le_of_lt a (lt_of_lt_of_le gap b)

/-- Two affine centerlines meeting at the same two columns cross properly
exactly when their endpoint height differences have opposite signs.
Distinct heights at each column exclude shared vertices and tangencies. -/
theorem crossing_iff (a b : ℚ) (ha : a ≠ 0) (hb : b ≠ 0) :
    ((a < 0 ∧ 0 < b) ∨ (b < 0 ∧ 0 < a)) ↔
    ∃ t : ℚ, 0 < t ∧ t < 1 ∧ (1-t)*a+t*b = 0 := by
  constructor
  · intro signs
    rcases signs with ⟨u,v⟩ | ⟨v,u⟩
    · exact ProcessClearance.sign_change_meets a b u v
    · obtain ⟨s,l,r,e⟩ := ProcessClearance.sign_change_meets b a v u
      exact ⟨1-s,by linarith,by linarith,by linarith [show (1-(1-s))*a+(1-s)*b=(1-s)*b+s*a by ring]⟩
  · rintro ⟨t,l,r,eq⟩
    have h : 0 < 1-t := by linarith
    rcases lt_or_gt_of_ne ha with neg | pos <;> rcases lt_or_gt_of_ne hb with neg' | pos'
    · linarith [mul_neg_of_pos_of_neg h neg,mul_neg_of_pos_of_neg l neg']
    · exact Or.inl ⟨neg,pos'⟩
    · exact Or.inr ⟨neg',pos⟩
    · linarith [mul_pos h pos,mul_pos l pos']

/-- The price of ordering every pair in the list from first to last. -/
def orderPrice (p : Nat → Nat → Nat) : List Nat → Nat
  | [] => 0
  | v::vs => (vs.map (p v)).sum + orderPrice p vs

def floorPair (p : Nat → Nat → Nat) (u v : Nat) := min (p u v) (p v u)

theorem pairFloor (p : Nat → Nat → Nat) (vs : List Nat) :
    orderPrice (floorPair p) vs ≤ orderPrice p vs := by
  induction vs with
  | nil => simp [orderPrice]
  | cons v vs ih =>
    simp only [orderPrice]
    apply Nat.add_le_add _ ih
    clear ih
    induction vs with
    | nil => simp
    | cons x xs h =>
      simp only [List.map_cons,List.sum_cons]
      exact Nat.add_le_add (Nat.min_le_left _ _) h

private theorem floor_perm (p : Nat → Nat → Nat) {vs ws : List Nat} (h : vs.Perm ws) :
    orderPrice (floorPair p) vs = orderPrice (floorPair p) ws := by
  induction h with
  | nil => rfl
  | cons v perm ih =>
    simp only [orderPrice,ih]
    rw [(perm.map _).sum_eq]
  | swap a b xs =>
    simp only [orderPrice,List.map_cons,List.sum_cons,floorPair]
    rw [Nat.min_comm (p b a)]
    omega
  | trans _ _ i j => exact i.trans j

theorem pair_minimum (p : Nat → Nat → Nat) (vs : List Nat)
    (tight : orderPrice p vs = orderPrice (floorPair p) vs) :
    ∀ ws, ws.Perm vs → orderPrice p vs ≤ orderPrice p ws := by
  intro ws perm
  rw [tight,← floor_perm p perm]
  exact pairFloor p ws

/-- Discarding comparisons that run between two conflict components can only
lower a nonnegative pair cost. -/
theorem partition_lower (p : Nat → Nat → Nat) (side : Nat → Bool) (xs : List Nat) :
    orderPrice p (xs.filter side) + orderPrice p (xs.filter (fun v => !side v)) ≤ orderPrice p xs := by
  have filtered (f : Nat → Nat) (b : Nat → Bool) (vs : List Nat) :
      ((vs.filter b).map f).sum ≤ (vs.map f).sum := by
    induction vs with
    | nil => simp
    | cons x rest ih => cases h : b x <;> simp [h] <;> omega
  induction xs with
  | nil => simp [orderPrice]
  | cons x xs ih =>
    cases h : side x
    · have bound := filtered (p x) (fun v => !side v) xs
      simp only [List.filter_cons, h, Bool.not_false, Bool.false_eq_true, ↓reduceIte,
                 orderPrice] at *
      omega
    · have bound := filtered (p x) side xs
      simp only [List.filter_cons, h, Bool.not_true, Bool.false_eq_true, ↓reduceIte,
                 orderPrice] at *
      omega

private theorem zero_append (p : Nat → Nat → Nat) (xs ys : List Nat)
    (zero : ∀ x ∈ xs, ∀ y ∈ ys, p x y = 0) :
    orderPrice p (xs ++ ys) = orderPrice p xs + orderPrice p ys := by
  induction xs with
  | nil => simp [orderPrice]
  | cons x xs ih =>
    have zs : (ys.map (p x)).sum = 0 := by
      have all := zero x (by simp)
      clear * - all
      induction ys with
      | nil => simp
      | cons y ys ih =>
        simp only [List.map_cons,List.sum_cons]
        rw [all y (by simp),ih (fun z hz => all z (by simp [hz]))]
    have tail := ih (fun a ha => zero a (by simp [ha]))
    simp [orderPrice,List.map_append,List.sum_append,tail,zs,Nat.add_assoc]

/-- Subtract the cheaper orientation of each unordered pair. Across strongly
connected components in topological order, all remaining forward charges
are zero. Independent minima therefore compose. The assumptions describe
one cut between consecutive components and can be applied repeatedly. -/
theorem compose_minima (p : Nat → Nat → Nat) (side : Nat → Bool) (a b other : List Nat)
    (forward : ∀ u ∈ a, ∀ v ∈ b, p u v = 0)
    (left : orderPrice p a ≤ orderPrice p (other.filter side))
    (right : orderPrice p b ≤ orderPrice p (other.filter (fun v => !side v))) :
    orderPrice p (a ++ b) ≤ orderPrice p other := by
  rw [zero_append p a b forward]
  exact (Nat.add_le_add left right).trans (partition_lower p side other)
/-- A tight Bellman potential on subsets certifies the minimum linear ordering
of asymmetric pair prices. Adding a first vertex charges only its outgoing
prices to the vertices after it. -/
theorem subset_lower (p : Nat → Nat → Nat) (bound : Finset Nat → Nat)
    (zero : bound ∅ = 0)
    (step : ∀ v (vs : List Nat), v ∉ vs → vs.Nodup →
      bound (insert v vs.toFinset) ≤ (vs.map (p v)).sum + bound vs.toFinset)
    (xs : List Nat) (legal : xs.Nodup) : bound xs.toFinset ≤ orderPrice p xs := by
  induction xs with
  | nil => simp [orderPrice,zero]
  | cons v vs ih =>
    obtain ⟨fresh,unique⟩ := List.nodup_cons.mp legal
    simpa only [List.toFinset_cons,orderPrice] using
      (step v vs fresh unique).trans (Nat.add_le_add_left (ih unique) _)

theorem append_charge (p : Nat → Nat → Nat) (vs : List Nat) (v : Nat) :
    orderPrice p (vs ++ [v]) = orderPrice p vs + (vs.map (fun u => p u v)).sum := by
  induction vs with
  | nil => simp [orderPrice]
  | cons x xs ih => simp [orderPrice,List.map_append,List.sum_append,ih]; omega

/-- This is the directly implemented final-vertex recurrence. A tight witness
and a feasible subset potential establish optimality on every permutation. -/
theorem last_vertex_minimum (p : Nat → Nat → Nat) (bound : Finset Nat → Nat)
    (zero : bound ∅ = 0)
    (step : ∀ v (vs : List Nat), v ∉ vs → vs.Nodup →
      bound (insert v vs.toFinset) ≤ (vs.map (fun u => p u v)).sum + bound vs.toFinset)
    (winner : List Nat) (hn : winner.Nodup) (tight : orderPrice p winner = bound winner.toFinset) :
    ∀ other, other.Perm winner → orderPrice p winner ≤ orderPrice p other := by
  have lower (xs : List Nat) (h : xs.Nodup) : bound xs.toFinset ≤ orderPrice p xs := by
    induction xs using List.reverseRecOn with
    | nil => simp [zero,orderPrice]
    | append_singleton xs v ih =>
      have unique : xs.Nodup := h.sublist (List.prefix_append xs [v]).sublist
      have distinct : ∀ a ∈ xs, ¬a = v := by simpa [List.nodup_append,unique] using h
      have fresh : v ∉ xs := fun hv => distinct v hv rfl
      have same : (xs ++ [v]).toFinset = insert v xs.toFinset := by ext a; simp [or_comm]
      rw [same]
      rw [append_charge]
      simpa [Nat.add_comm] using (step v xs fresh unique).trans
        (Nat.add_le_add_left (ih unique) (xs.map (fun u => p u v)).sum)
  intro other perm
  have same : winner.toFinset = other.toFinset := by
    ext v
    simpa only [List.mem_toFinset] using (perm.mem_iff (a := v)).symm
  rw [tight,same]
  exact lower other (perm.nodup_iff.mpr hn)
/-- A stage DP needs the last column order only. Feasible stages may each
offer any finite set of orders, including a singleton for a pinned column. -/
def chainCost (transition : Nat → Nat → Nat → Nat) (i prev : Nat) : List Nat → Nat
  | [] => 0
  | v::vs => transition i prev v + chainCost transition (i+1) v vs

def stageLegal (allowed : Nat → Nat → Prop) (i : Nat) : List Nat → Prop
  | [] => True
  | v::vs => allowed i v ∧ stageLegal allowed (i+1) vs

theorem chain_lower (cost : Nat → Nat → Nat → Nat) (bound : Nat → Nat → Nat)
    (allowed : Nat → Nat → Prop)
    (step : ∀ i prev v, allowed i v → bound i prev ≤ cost i prev v + bound (i+1) v)
    (i prev : Nat) (states : List Nat)
    (legal : stageLegal allowed i states)
    (terminal : ∀ q, bound (i+states.length) q = 0) :
    bound i prev ≤ chainCost cost i prev states := by
  induction states generalizing i prev with
  | nil => simpa [chainCost] using (terminal prev).le
  | cons v vs ih =>
    have next := step i prev v legal.1
    apply next.trans
    apply Nat.add_le_add_left
    apply ih _ _ legal.2
    intro q
    simpa [Nat.add_assoc,Nat.add_comm,Nat.add_left_comm] using terminal q

open NetworkOptimality

def scoring (g : Graph) (layout : Layout) (cross heavy keep : Nat) : Nat × Nat × Nat × Nat :=
  let row := rank g layout
  let count := sumPairs (dagCrossing g row) g.edges
  let flow := sumPairs (fun e f => dagCrossing g row e f * min e.value f.value) g.edges
  let flips := (layout.map (sumPairs (fun a b => if b < a then 1 else 0))).sum
  (count,flow,flips,cross*count+heavy*flow+keep*flips)

def options (base : Layout) (fixed : List Bool) : List (List (List Nat)) :=
  base.zipWith (fun col pin => if pin then [col] else col.permutations') fixed

/-- Pinned columns retain their authored sequence. Every other column can
take any permutation of its own vertices. -/
def legal : Layout → List Bool → Layout → Prop
  | [], [], [] => True
  | a :: as, pin :: pins, b :: bs =>
      (if pin then b = a else b.Perm a) ∧ legal as pins bs
  | _, _, _ => False

def legalB : Layout → List Bool → Layout → Bool
  | [], [], [] => true
  | a :: as, pin :: pins, b :: bs =>
    (if pin then decide (b = a) else decide (b.Perm a)) && legalB as pins bs
  | _, _, _ => false

theorem legalB_iff (base fixed candidate) :
    legalB base fixed candidate = true ↔ legal base fixed candidate := by
  induction base generalizing fixed candidate with
  | nil => cases fixed <;> cases candidate <;> simp [legal,legalB]
  | cons a as ih =>
    cases fixed with
    | nil => cases candidate <;> simp [legal,legalB]
    | cons pin pins => cases candidate with
      | nil => simp [legal,legalB]
      | cons b bs => cases pin <;> simp [legal,legalB,ih]

def layouts : List (List (List Nat)) → List Layout
  | [] => [[]]
  | opts :: rest => opts.flatMap fun o => (layouts rest).map (o :: ·)

def admits : List (List (List Nat)) → Layout → Prop
  | [], [] => True
  | opts :: rest, o :: os => o ∈ opts ∧ admits rest os
  | _, _ => False

theorem mem_layouts (choices : List (List (List Nat))) (order : Layout) :
    order ∈ layouts choices ↔ admits choices order := by
  induction choices generalizing order with
  | nil => cases order <;> simp [layouts,admits]
  | cons opts rest ih =>
    cases order with
    | nil => simp [layouts,admits]
    | cons v vs => simp [layouts,admits,ih]

theorem admit_legal {base : Layout} {flags : List Bool} {o : Layout} (h : legal base flags o) :
    admits (options base flags) o := by
  induction base generalizing flags o with
  | nil => cases flags <;> cases o <;> simp_all [legal,admits,options]
  | cons a as ih =>
    cases flags with
    | nil => cases o <;> simp_all [legal]
    | cons pin pins => cases o with
      | nil => simp_all [legal]
      | cons b bs =>
        obtain ⟨head,tail⟩ := h
        have rest := ih tail
        cases pin <;> simp_all [options,admits,List.mem_permutations']

theorem layout_interval (g : Graph) (choices : List (List (List Nat))) (x h k lo : Nat)
    (checked : (layouts choices).all (fun o => decide (lo ≤ (scoring g o x h k).2.2.2)) = true) :
    ∀ o, admits choices o → lo ≤ (scoring g o x h k).2.2.2 := by
  intro o legal
  exact of_decide_eq_true (List.all_eq_true.mp checked o ((mem_layouts _ _).mpr legal))

/-- In a proper strip the exact general segment predicate reduces to checking
the order of its two source heights and of its two target heights. -/
def reversedHeights (a b c d : Nat) : Bool := (a < b && d < c) || (b < a && c < d)

theorem adjacent_crossing (g : Graph) (row : Nat → Nat) (e f : Edge) (i : Nat)
    (a : layer g e.source = i) (b : layer g e.target = i+1)
    (c : layer g f.source = i) (d : layer g f.target = i+1) :
    dagCrossing g row e f =
      (if reversedHeights (row e.source) (row f.source) (row e.target) (row f.target) then 1 else 0) := by
  simp [dagCrossing,heightNumerator,reversedHeights,a,b,c,d]

theorem separate_strips (g : Graph) (row : Nat → Nat) (e f : Edge) (i j : Nat)
    (a : layer g e.source = i) (b : layer g e.target = i+1)
    (c : layer g f.source = j) (d : layer g f.target = j+1) (ordered : i < j) :
    dagCrossing g row e f = 0 := by
  have disjoint : ¬j<i+1 := by omega
  simp [dagCrossing,a,b,c,d,max_eq_right ordered.le,min_eq_left (Nat.add_le_add_right ordered.le 1),disjoint]

deriving instance DecidableEq for NetworkOptimality.Edge

abbrev Table := List (List (List Nat × Nat))

def suffixBound (t : Table) (i : Nat) (prev : List Nat) : Nat :=
  (List.lookup prev (t[i]?.getD [])).getD 0

/-- The incoming edges of a proper column all come from its predecessor. -/
def incoming (g : Graph) : List (List Edge) :=
  (List.range (blocks g).length).map fun i => g.edges.filter fun e => layer g e.target == i

def stripFee (edges : List (List Edge)) (cross heavy keep i : Nat) (prev curr : List Nat) :=
  let coupled := sumPairs (fun e f =>
    if reversedHeights (prev.idxOf e.source) (prev.idxOf f.source)
        (curr.idxOf e.target) (curr.idxOf f.target)
    then cross + heavy * min e.value f.value else 0) (edges[i]?.getD [])
  coupled + keep * sumPairs (fun a b => if b < a then 1 else 0) curr

abbrev Fee := Nat → List Nat → List Nat → Nat

def columnCost (fee : Fee) (i : Nat) (prev : List Nat) : Layout → Nat
  | [] => 0
  | x::xs => fee i prev x + columnCost fee (i+1) x xs

def columnChecks (t : Table) (fee : Fee) (i : Nat) (before : Layout) :
    List Layout → Bool
  | [] => before.all (fun prev => suffixBound t i prev == 0)
  | current :: rest =>
    before.all (fun prev => current.all fun x =>
      decide (suffixBound t i prev ≤ fee i prev x + suffixBound t (i+1) x)) &&
    columnChecks t fee (i+1) current rest

/-- Each checked local transition contributes a lower bound for every
continuation. A graph with many narrow layers needs only a sum of neighboring
state-count products to certify its optimum. -/
theorem column_certificate {t : Table} {fee : Fee} {i : Nat} {prev : List Nat}
    {before : Layout} {choices : List Layout} {order : Layout}
    (ok : columnChecks t fee i before choices = true)
    (start : prev ∈ before) (valid : admits choices order) :
    suffixBound t i prev ≤ columnCost fee i prev order := by
  induction choices generalizing i prev before order with
  | nil =>
    cases order with
    | nil =>
      have h := List.all_eq_true.mp ok prev start
      simpa [columnCost] using (beq_iff_eq.mp h).le
    | cons x xs => contradiction
  | cons current rest ih =>
    cases order with
    | nil => contradiction
    | cons x xs =>
      simp only [columnChecks,Bool.and_eq_true] at ok
      obtain ⟨next,remain⟩ := ok
      obtain ⟨head,tail⟩ := valid
      have bound := of_decide_eq_true (List.all_eq_true.mp (List.all_eq_true.mp next prev start) x head)
      exact bound.trans (Nat.add_le_add_left (ih remain head tail) _)
end LayeredOptimality
