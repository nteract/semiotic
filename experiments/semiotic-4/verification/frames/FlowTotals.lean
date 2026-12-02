import Std

/-! A flow records a nonnegative integer amount once at its source and once at
its destination. Edge identity, order, and rendered route do not enter the sum. -/
namespace FrameFlow

structure Edge (Id : Type) where
  source : Id
  target : Id
  amount : Nat

variable {Id : Type} [DecidableEq Id]

def atNode (node endpoint : Id) (amount : Nat) : Nat :=
  if node = endpoint then amount else 0

def totalAt (endpoint : Edge Id → Id) (node : Id) : List (Edge Id) → Nat
  | [] => 0
  | e :: edges => atNode node (endpoint e) e.amount + totalAt endpoint node edges

def whole (edges : List (Edge Id)) : Nat := (edges.map Edge.amount).sum

theorem totalAt_append (endpoint : Edge Id → Id) (node : Id) (a b : List (Edge Id)) :
    totalAt endpoint node (a ++ b) = totalAt endpoint node a + totalAt endpoint node b := by
  induction a with
  | nil => simp [totalAt]
  | cons e es ih => simp [totalAt, ih, Nat.add_assoc]

theorem totalAt_le_whole (endpoint : Edge Id → Id) (node : Id) (edges : List (Edge Id)) :
    totalAt endpoint node edges ≤ whole edges := by
  induction edges with
  | nil => exact Nat.le_refl 0
  | cons e es ih =>
    have bounded : atNode node (endpoint e) e.amount ≤ e.amount := by
      unfold atNode
      split <;> omega
    exact Nat.add_le_add bounded ih

omit [DecidableEq Id] in
theorem whole_bounded (limit : Nat) (edges : List (Edge Id))
    (bounded : ∀ e ∈ edges, e.amount ≤ limit) : whole edges ≤ edges.length * limit := by
  induction edges with
  | nil => simp [whole]
  | cons e es ih =>
    have head := bounded e (by simp)
    have tail := ih (fun e' h => bounded e' (List.mem_cons_of_mem e h))
    change e.amount + whole es ≤ (es.length + 1) * limit
    rw [Nat.add_mul, Nat.one_mul]
    omega

/-- The current request cap and even the full u32 amount range leave enough
room in a u64 counter. The bound also applies to every processed prefix. -/
theorem fits_u64 (endpoint : Edge Id → Id) (node : Id) (edges : List (Edge Id))
    (count : edges.length ≤ 256) (amounts : ∀ e ∈ edges, e.amount ≤ 4294967295) :
    totalAt endpoint node edges < 2 ^ 64 := by
  have h := Nat.le_trans (totalAt_le_whole endpoint node edges) (whole_bounded _ edges amounts)
  exact Nat.lt_of_le_of_lt (Nat.le_trans h (Nat.mul_le_mul_right 4294967295 count)) (by decide)

structure Ledger (Id : Type) where
  incoming : Id → Nat
  outgoing : Id → Nat

def emptyLedger : Ledger Id := ⟨fun _ => 0, fun _ => 0⟩

/-- Update one destination in the incoming ledger and one source in the outgoing
ledger. Keeping these ledgers distinct lets a loop credit both at the same ID. -/
def record (ledger : Ledger Id) (e : Edge Id) : Ledger Id :=
  ⟨fun node => ledger.incoming node + atNode node e.target e.amount,
   fun node => ledger.outgoing node + atNode node e.source e.amount⟩

/-- A single traversal produces the independently recomputed per-node totals,
including when the traversal starts from a previously accumulated ledger. -/
theorem fold_correct (node : Id) (edges : List (Edge Id)) (start : Ledger Id) :
    (edges.foldl record start).incoming node = start.incoming node + totalAt Edge.target node edges ∧
    (edges.foldl record start).outgoing node = start.outgoing node + totalAt Edge.source node edges := by
  induction edges generalizing start with
  | nil => simp [totalAt]
  | cons e es ih =>
    simpa [record, totalAt, Nat.add_assoc] using ih (record start e)

/-- Project the ledger in a supplied roster's order for the native scene replay. -/
def nodeTotals (nodes : List Id) (edges : List (Edge Id)) : List (Nat × Nat) :=
  let ledger := edges.foldl record emptyLedger
  nodes.map fun n => (ledger.incoming n, ledger.outgoing n)

/-- Both totals for any node can be updated independently from an appended batch. -/
theorem incoming_outgoing_append (node : Id) (a b : List (Edge Id)) :
    totalAt Edge.target node (a ++ b) = totalAt Edge.target node a + totalAt Edge.target node b ∧
    totalAt Edge.source node (a ++ b) = totalAt Edge.source node a + totalAt Edge.source node b :=
  ⟨totalAt_append .., totalAt_append ..⟩

omit [DecidableEq Id] in
private theorem sum_add (nodes : List Id) (f g : Id → Nat) :
    (nodes.map fun n => f n + g n).sum = (nodes.map f).sum + (nodes.map g).sum := by
  induction nodes with
  | nil => rfl
  | cons n ns ih => simp only [List.map_cons, List.sum_cons, ih]; omega

private theorem absent (nodes : List Id) (endpoint : Id) (amount : Nat) (no : endpoint ∉ nodes) :
    (nodes.map fun n => atNode n endpoint amount).sum = 0 := by
  induction nodes with
  | nil => rfl
  | cons n ns ih =>
    have ne : n ≠ endpoint := by rintro rfl; exact no (by simp)
    have hn : endpoint ∉ ns := fun h => no (List.mem_cons_of_mem n h)
    simp only [List.map_cons, List.sum_cons, ih hn, Nat.add_zero]
    simp [atNode, ne]

/-- One transfer contributes its amount exactly once across a roster of unique nodes. -/
private theorem single_endpoint (nodes : List Id) (endpoint : Id) (amount : Nat)
    (unique : nodes.Nodup) (present : endpoint ∈ nodes) :
    (nodes.map fun n => atNode n endpoint amount).sum = amount := by
  induction nodes with
  | nil => simp at present
  | cons n ns ih =>
    obtain ⟨fresh, unique'⟩ := List.nodup_cons.mp unique
    rcases List.mem_cons.mp present with h | h
    · subst n
      simp only [List.map_cons, List.sum_cons, absent ns endpoint amount fresh, Nat.add_zero]
      simp [atNode]
    · have ne : n ≠ endpoint := by rintro rfl; exact fresh h
      simp only [List.map_cons, List.sum_cons, ih unique' h]
      simp [atNode, ne]

theorem endpoints_sum (endpoint : Edge Id → Id) (nodes : List Id) (edges : List (Edge Id))
    (unique : nodes.Nodup) (present : ∀ e ∈ edges, endpoint e ∈ nodes) :
    (nodes.map fun n => totalAt endpoint n edges).sum = whole edges := by
  induction edges with
  | nil =>
    simp only [totalAt, whole, List.map_nil, List.sum_nil]
    induction nodes with
    | nil => rfl
    | cons n ns ih => simpa using ih (List.nodup_cons.mp unique).2 (fun _ h => by cases h)
  | cons e es ih =>
    simp only [totalAt, whole, List.map_cons, List.sum_cons, sum_add]
    rw [single_endpoint nodes (endpoint e) e.amount unique (present e (by simp))]
    have tail := ih (fun e' mem => present e' (List.mem_cons_of_mem e mem))
    exact congrArg (e.amount + ·) tail

/-- The sum of incoming amounts over all nodes equals the sum of outgoing
amounts, and both equal the total edge weight. Individual nodes may be unbalanced.
Self-loops, parallel and returning edges are included by the same assumptions. -/
theorem graph_balance (nodes : List Id) (edges : List (Edge Id)) (unique : nodes.Nodup)
    (ends : ∀ e ∈ edges, e.source ∈ nodes ∧ e.target ∈ nodes) :
    (nodes.map fun n => totalAt Edge.target n edges).sum = whole edges ∧
    (nodes.map fun n => totalAt Edge.source n edges).sum = whole edges :=
  ⟨endpoints_sum _ _ _ unique (fun e h => (ends e h).2),
   endpoints_sum _ _ _ unique (fun e h => (ends e h).1)⟩

end FrameFlow
