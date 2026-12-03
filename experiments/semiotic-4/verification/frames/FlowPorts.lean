import Std

/-! A straight transfer occupies a positive-width port on each of two ordered
columns. Distinct nodes occupy disjoint bands. The criterion for a proper
crossing of two such centerlines is proved in LayeredOptimality.crossing_iff. -/
namespace FlowPorts

structure Edge where
  source : Nat
  target : Nat
  serial : Nat
  deriving DecidableEq, Repr

def before (a b c x y z : Nat) : Bool :=
  decide (a < x ∨ (a = x ∧ (b < y ∨ (b = y ∧ c < z))))

def inverted (leftBefore leftAfter rightBefore rightAfter : Bool) : Nat :=
  if (leftBefore && rightAfter) || (leftAfter && rightBefore) then 1 else 0

def forced (a b : Edge) : Nat :=
  if (a.source < b.source ∧ b.target < a.target) ∨
     (b.source < a.source ∧ a.target < b.target) then 1 else 0

def sortedPrice (a b : Edge) : Nat :=
  let left (u v : Edge) := before u.source u.target u.serial v.source v.target v.serial
  let right (u v : Edge) := before u.target u.source u.serial v.target v.source v.serial
  inverted (left a b) (left b a) (right a b) (right b a)

theorem sorted_attains (a b : Edge) : sortedPrice a b = forced a b := by
  simp only [sortedPrice, inverted, before, forced, Bool.or_eq_true, Bool.and_eq_true,
    decide_eq_true_eq]
  split <;> split <;> omega

def priceAt (l r : Edge → Nat) (a b : Edge) : Nat :=
  inverted (decide (l a < l b)) (decide (l b < l a))
           (decide (r a < r b)) (decide (r b < r a))

/-- Any placement that respects node bands must pay for every reversal of
two distinct node ranks. Slots within a node can be chosen freely. -/
theorem pair_floor (l r : Edge → Nat) (a b : Edge)
    (l₁ : a.source < b.source → l a < l b) (l₂ : b.source < a.source → l b < l a)
    (r₁ : a.target < b.target → r a < r b) (r₂ : b.target < a.target → r b < r a) :
    forced a b ≤ priceAt l r a b := by
  simp only [priceAt, inverted, forced, Bool.or_eq_true, Bool.and_eq_true, decide_eq_true_eq]
  split <;> split <;> omega

def score (p : Edge → Edge → Nat) : List Edge → Nat
  | [] => 0
  | e :: es => (es.map (p e)).sum + score p es

private theorem sum_le {p q : Edge → Nat} (es : List Edge)
    (h : ∀ e ∈ es, p e ≤ q e) : (es.map p).sum ≤ (es.map q).sum := by
  induction es with
  | nil => simp
  | cons a rest ih =>
    exact Nat.add_le_add (h a (by simp)) (ih (fun e he => h e (List.mem_cons_of_mem _ he)))

/-- For every finite strip, sorting ports minimizes its total crossing count
over every alternative ordering that keeps each node's band in place. -/
theorem optimal (es : List Edge) (l r : Edge → Nat)
    (hl : ∀ a ∈ es, ∀ b ∈ es, a.source < b.source → l a < l b)
    (hr : ∀ a ∈ es, ∀ b ∈ es, a.target < b.target → r a < r b) :
    score sortedPrice es ≤ score (priceAt l r) es := by
  induction es with
  | nil => simp [score]
  | cons a rest ih =>
    apply Nat.add_le_add
    · apply sum_le
      intro b hb
      rw [sorted_attains]
      have ha : a ∈ a :: rest := by simp
      have hb' : b ∈ a :: rest := List.mem_cons_of_mem _ hb
      exact pair_floor l r a b (hl a ha b hb') (hl b hb' a ha) (hr a ha b hb') (hr b hb' a ha)
    · exact ih (fun u hu v hv => hl u (List.mem_cons_of_mem _ hu) v (List.mem_cons_of_mem _ hv))
               (fun u hu v hv => hr u (List.mem_cons_of_mem _ hu) v (List.mem_cons_of_mem _ hv))

/-- A single ordering attains the floor in every common column span at once.
A competitor may choose independent endpoint ranks in every span. For all-forward
adjacent stages, distinct strips have disjoint interiors (LayeredOptimality.separate_strips). -/
theorem strips_optimal {Span : Type} (spans : List Span) (edges : Span → List Edge)
    (l r : Span → Edge → Nat)
    (hl : ∀ s ∈ spans, ∀ a ∈ edges s, ∀ b ∈ edges s, a.source < b.source → l s a < l s b)
    (hr : ∀ s ∈ spans, ∀ a ∈ edges s, ∀ b ∈ edges s, a.target < b.target → r s a < r s b) :
    (spans.map (fun s => score sortedPrice (edges s))).sum ≤
      (spans.map (fun s => score (priceAt (l s) (r s)) (edges s))).sum := by
  induction spans with
  | nil => simp
  | cons s rest ih =>
    have first : s ∈ s :: rest := by simp
    exact Nat.add_le_add (optimal _ _ _ (hl s first) (hr s first))
      (ih (fun t ht => hl t (List.mem_cons_of_mem _ ht)) (fun t ht => hr t (List.mem_cons_of_mem _ ht)))

end FlowPorts
