import Mathlib.Data.List.Dedup
import Mathlib.Data.Finset.Card

/-! Each legal sibling order is a sequence of contiguous subtree blocks.
Only their two exposed group labels affect the cost of attaching another
block. The internal cost includes changes of group and reversed sibling pairs. -/
namespace HierarchyOrder

def changes : List Nat → Nat
  | a :: b :: xs => (if a = b then 0 else 1) + changes (b :: xs)
  | _ => 0

/-- Every distinct leaf group after the first requires at least one change,
including when the solver stops before constructing the complete table. -/
theorem class_floor (xs : List Nat) : xs.toFinset.card ≤ changes xs + 1 := by
  induction xs with
  | nil => simp [changes]
  | cons a rest ih =>
    cases rest with
    | nil => simp [changes]
    | cons b tail =>
      by_cases same : a = b
      · subst a
        simpa [changes, List.toFinset_cons] using ih
      · rw [changes, List.toFinset_cons]
        simp only [same, ↓reduceIte]
        have step := Finset.card_insert_le a (b :: tail).toFinset
        omega

structure Entry where
  first : Nat
  last : Nat
  cost : Nat
  deriving DecidableEq, Repr

def dominates (a b : Entry) : Prop :=
  a.first = b.first ∧ a.last = b.last ∧ a.cost ≤ b.cost

def join (groupPrice siblingPrice : Nat) (a b : Entry) : Entry :=
  ⟨a.first,b.last,a.cost + b.cost + siblingPrice + (if a.last = b.first then 0 else groupPrice)⟩

theorem join_mono {a b c d : Entry} (ha : dominates a b) (hc : dominates c d) (g p : Nat) :
    dominates (join g p a c) (join g p b d) := by
  obtain ⟨af,al,ac⟩ := ha
  obtain ⟨cf,cl,cc⟩ := hc
  simp only [dominates,join,al,cf,af,cl,true_and]
  omega

def prune (xs : List Entry) : List Entry :=
  (xs.filter fun a => !xs.any fun b => b.first == a.first && b.last == a.last && b.cost < a.cost).dedup

private theorem prune_mem {a : Entry} {xs : List Entry} (h : a ∈ prune xs) : a ∈ xs := by
  exact (List.mem_filter.mp (List.mem_dedup.mp h)).1

private theorem prune_covers {xs : List Entry} (a : Entry) (ha : a ∈ xs) :
    ∃ b ∈ prune xs, dominates b a := by
  generalize hn : a.cost = n
  induction n using Nat.strongRecOn generalizing a with
  | ind n ih =>
    by_cases better : ∃ c ∈ xs, c.first = a.first ∧ c.last = a.last ∧ c.cost < a.cost
    · obtain ⟨c,hm,cf,cl,lt⟩ := better
      obtain ⟨d,hd,df,dl,dc⟩ := ih c.cost (hn ▸ lt) c hm rfl
      exact ⟨d,hd,df.trans cf,dl.trans cl,Nat.le_trans dc (Nat.le_of_lt lt)⟩
    · refine ⟨a,?_,rfl,rfl,Nat.le_refl _⟩
      apply List.mem_dedup.mpr
      refine List.mem_filter.mpr ⟨ha,?_⟩
      simpa [List.any_eq_true, and_assoc] using better

/-- 'ordered' joins two blocks with a fixed inversion charge. 'either' takes
the union of allowed alternatives, so finite multiway sibling permutations
can be expressed as a union of ordered concatenations. 'fork' shares each
child when representing a binary node that permits either orientation. -/
inductive Layout where
  | leaf (group : Nat)
  | ordered (fee : Nat) (a b : Layout)
  | either (a b : Layout)
  | fork (a b : Layout)
  deriving Repr

inductive Legal (g k : Nat) : Layout → Entry → Prop where
  | leaf (v) : Legal g k (.leaf v) ⟨v,v,0⟩
  | ordered {a b x y} (p) : Legal g k a x → Legal g k b y → Legal g k (.ordered p a b) (join g p x y)
  | left {a b x} : Legal g k a x → Legal g k (.either a b) x
  | right {a b x} : Legal g k b x → Legal g k (.either a b) x
  | forward {a b x y} : Legal g k a x → Legal g k b y → Legal g k (.fork a b) (join g 0 x y)
  | backward {a b x y} : Legal g k a x → Legal g k b y → Legal g k (.fork a b) (join g k y x)

def pairs (g p : Nat) (a b : List Entry) : List Entry := a.flatMap (fun x => b.map (join g p x))
private theorem pair_mem {z g p a b} : z ∈ pairs g p a b ↔
    ∃ x ∈ a, ∃ y ∈ b, join g p x y = z := by simp [pairs]

def frontier (g k : Nat) : Layout → List Entry
  | .leaf v => [⟨v,v,0⟩]
  | .ordered p a b => prune (pairs g p (frontier g k a) (frontier g k b))
  | .either a b => prune (frontier g k a ++ frontier g k b)
  | .fork a b =>
    let aa := frontier g k a
    let bb := frontier g k b
    prune (pairs g 0 aa bb ++ pairs g k bb aa)

/-- Every retained state is attainable in a legal display. -/
theorem sound (g k : Nat) (t : Layout) {x} (h : x ∈ frontier g k t) : Legal g k t x := by
  induction t generalizing x with
  | leaf v =>
    obtain rfl : x = ⟨v,v,0⟩ := by simpa [frontier] using h
    exact .leaf v
  | ordered p a b ia ib =>
    obtain ⟨v,hv,w,hw,rfl⟩ := pair_mem.mp (prune_mem h)
    exact .ordered p (ia hv) (ib hw)
  | either a b ia ib =>
    rcases List.mem_append.mp (prune_mem h) with l|r
    · exact .left (ia l)
    · exact .right (ib r)
  | fork a b ia ib =>
    rcases List.mem_append.mp (prune_mem h) with l|r
    · obtain ⟨v,hv,w,hw,rfl⟩ := pair_mem.mp l
      exact .forward (ia hv) (ib hw)
    · obtain ⟨v,hv,w,hw,rfl⟩ := pair_mem.mp r
      exact .backward (ia hw) (ib hv)

private theorem trans {a b c} (h : dominates a b) (k : dominates b c) : dominates a c :=
  ⟨h.1.trans k.1,h.2.1.trans k.2.1,Nat.le_trans h.2.2 k.2.2⟩

private theorem keep {xs : List Entry} {a b} (h : a ∈ xs) (d : dominates a b) :
    ∃ y ∈ prune xs, dominates y b := by
  obtain ⟨x,hx,dx⟩ := prune_covers a h
  exact ⟨x,hx,trans dx d⟩

/-- At every subtree and for every realizable pair of boundary groups the
table retains a witness at least as cheap as any legal alternative. -/
theorem complete {g k t x} (h : Legal g k t x) :
    ∃ y ∈ frontier g k t, dominates y x := by
  induction h with
  | leaf v => exact ⟨_, by simp [frontier],rfl,rfl,Nat.le_refl _⟩
  | ordered p _ _ ia ib =>
    obtain ⟨a,ha,da⟩ := ia
    obtain ⟨b,hb,db⟩ := ib
    exact keep (pair_mem.mpr ⟨a,ha,b,hb,rfl⟩) (join_mono da db _ _)
  | left _ ih =>
    obtain ⟨a,ha,da⟩ := ih
    exact keep (List.mem_append_left _ ha) da
  | right _ ih =>
    obtain ⟨a,ha,da⟩ := ih
    exact keep (List.mem_append_right _ ha) da
  | forward _ _ ia ib =>
    obtain ⟨a,ha,da⟩ := ia
    obtain ⟨b,hb,db⟩ := ib
    exact keep (List.mem_append_left _ (pair_mem.mpr ⟨a,ha,b,hb,rfl⟩)) (join_mono da db _ _)
  | backward _ _ ia ib =>
    obtain ⟨a,ha,da⟩ := ia
    obtain ⟨b,hb,db⟩ := ib
    exact keep (List.mem_append_right _ (pair_mem.mpr ⟨b,hb,a,ha,rfl⟩)) (join_mono db da _ _)

theorem lower_bound {g k t n} (bound : ∀ x ∈ frontier g k t, n ≤ x.cost) :
    ∀ x, Legal g k t x → n ≤ x.cost := by
  intro x hx
  obtain ⟨y,hy,dy⟩ := complete hx
  exact Nat.le_trans (bound y hy) dy.2.2

end HierarchyOrder
