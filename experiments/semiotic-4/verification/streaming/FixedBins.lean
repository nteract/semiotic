import RollingWindow

namespace RollingWindow.FixedBins

def count [DecidableEq κ] (bin : α → Option κ) (rows : List α) (key : κ) : Nat :=
  rows.countP (fun r => decide (bin r = some key))

/-- The prior table supplies the total, so only the two changing pieces are scanned. -/
def update [DecidableEq κ] (bin : α → Option κ) (cap : Nat)
    (rows batch : List α) (old : κ → Nat) (key : κ) : Nat :=
  old key - count bin (rows.take (evict cap rows.length batch.length)) key +
    count bin (incoming cap batch) key

theorem counts_exact [DecidableEq κ] (bin : α → Option κ) (cap : Nat) (rows batch : List α)
    (old : κ → Nat) (correct : old = count bin rows) :
    update bin cap rows batch old = count bin (window cap (rows ++ batch)) := by
  subst old
  funext key
  exact (occurrence_update cap rows batch _).symm

def advance [DecidableEq κ] (bin : α → Option κ) (cap : Nat)
    (state : List α × (κ → Nat)) (batch : List α) : List α × (κ → Nat) :=
  (window cap (state.1 ++ batch), update bin cap state.1 batch state.2)

theorem all_bin_histories [DecidableEq κ] (bin : α → Option κ) (cap : Nat)
    (history : List α) (batches : List (List α)) :
    (batches.foldl (advance bin cap) (window cap history, count bin (window cap history))).2 =
      count bin (window cap (history ++ batches.flatten)) := by
  induction batches generalizing history with
  | nil => simp
  | cons first rest ih =>
    simp only [List.foldl_cons, List.flatten_cons, advance]
    rw [counts_exact bin cap _ _ _ rfl, window_append, ih, List.append_assoc]

/-- Sparse count packets carry final values for explicitly named cells. -/
def readCell (old : Nat → Nat) (packet : List (Nat × Nat)) (key : Nat) :=
  (packet.lookup key).getD (old key)

theorem absent_unchanged (old : Nat → Nat) (packet : List (Nat × Nat)) (key : Nat)
    (absent : key ∉ packet.map Prod.fst) : readCell old packet key = old key := by
  have missing : packet.lookup key = none := List.lookup_eq_none_iff.mpr (by
    intro pair h
    apply bne_iff_ne.mpr
    intro eq
    exact absent (eq ▸ List.mem_map_of_mem h))
  simp [readCell, missing]

/-- Every decoder that only assigns explicitly sent cells must name all changed keys.
Even if its packet repeats keys, it cannot use fewer assignments. -/
theorem minimum_changes (old next : Nat → Nat) (changed : List Nat)
    (distinctKeys : changed.Nodup) (differs : ∀ k ∈ changed, old k ≠ next k)
    (altern : List (Nat × Nat)) (correct : ∀ k ∈ changed, readCell old altern k = next k) :
    changed.length ≤ altern.length := by
  have subset : changed ⊆ altern.map Prod.fst := by
    intro k hk
    apply Classical.byContradiction
    intro h
    exact differs k hk ((absent_unchanged old altern k h).symm.trans (correct k hk))
  simpa using distinctKeys.length_le_of_subset subset

/-- Scanning the changed keys once attains the lower bound for every finite grid,
including an unchanged grid after evictions and insertions cancel out. -/
def changedKeys (n : Nat) (old next : Nat → Nat) :=
  (List.range n).filter (fun k => decide (old k ≠ next k))

def sparsePacket (n : Nat) (old next : Nat → Nat) :=
  (changedKeys n old next).map (fun k => (k, next k))

private theorem lookup_values (f : Nat → Nat) (keys : List Nat) (k : Nat) (inside : k ∈ keys) :
    (keys.map (fun j => (j, f j))).lookup k = some (f k) := by
  induction keys with
  | nil => simp at inside
  | cons i rest ih =>
    by_cases equal : k = i
    · subst i
      simp
    · have restMem := (List.mem_cons.mp inside).resolve_left equal
      simp [List.lookup_cons, beq_eq_false_iff_ne.mpr equal, ih restMem]

theorem sparse_exact (n : Nat) (old next : Nat → Nat) (k : Nat) (valid : k < n) :
    readCell old (sparsePacket n old next) k = next k := by
  by_cases same : old k = next k
  · have absent : k ∉ (sparsePacket n old next).map Prod.fst := by
      simp [sparsePacket, List.map_map, Function.comp_def, changedKeys, same]
    exact (absent_unchanged _ _ _ absent).trans same
  · have inside : k ∈ changedKeys n old next := List.mem_filter.mpr
        ⟨List.mem_range.mpr valid, decide_eq_true same⟩
    simp [readCell, sparsePacket, lookup_values next _ _ inside]

theorem optimal_sparse (n : Nat) (old next : Nat → Nat)
    (altern : List (Nat × Nat)) (correct : ∀ k < n, readCell old altern k = next k) :
    (sparsePacket n old next).length ≤ altern.length := by
  simp only [sparsePacket, List.length_map]
  apply minimum_changes old next _ (List.nodup_range.filter _)
  · intro k hk
    exact of_decide_eq_true (List.mem_filter.mp hk).2
  · intro k hk
    exact correct k (List.mem_range.mp (List.mem_filter.mp hk).1)

structure Axis where
  start : Rat
  width : Rat
  bins : Nat

abbrev Sample := Option Rat × Option Rat

/-- Independent bin specification. Search half-open intervals from the left. -/
def axisBin (a : Axis) (clampHigh : Bool) (x : Rat) : Option Nat :=
  if x < a.start then none
  else if clampHigh && x ≥ a.start + a.bins*a.width then some (a.bins-1)
  else (List.range a.bins).find? (fun i => x < a.start + (i+1)*a.width)

def histogram (x : Axis) (sample : Sample) : Option Nat :=
  sample.1.bind (axisBin x false)

def heatmap (x y : Axis) (sample : Sample) : Option Nat := do
  let col ← sample.1.bind (axisBin x true)
  let row ← sample.2.bind (axisBin y true)
  return row*x.bins + col

end RollingWindow.FixedBins
