import Std.Tactic

/-! A fixed-capacity chart keeps the newest source rows. A transported delta
removes a prefix and appends rows or projected values explicitly. The model
allows empty and oversized batches and arbitrary finite histories. -/
namespace RollingWindow

def window (cap : Nat) (xs : List α) : List α := xs.drop (xs.length - cap)

/-- Old source rows to evict and offered rows skipped before the new suffix. -/
def evict (cap old offered : Nat) : Nat := min old (old + offered - cap)
def incoming (cap : Nat) (xs : List α) : List α := window cap xs

def applyPatch (old : List α) (removed : Nat) (added : List α) :=
  old.drop removed ++ added

theorem drop_min_length (xs : List α) (n : Nat) :
    xs.drop (min xs.length n) = xs.drop n := by
  by_cases h : xs.length ≤ n
  · simp [Nat.min_eq_left h, List.drop_eq_nil_of_le h]
  · simp [Nat.min_eq_right (by omega : n ≤ xs.length)]

theorem patch_exact (cap : Nat) (old xs : List α) :
    applyPatch old (evict cap old.length xs.length) (incoming cap xs) =
    window cap (old ++ xs) := by
  simp only [applyPatch, evict, incoming, window, drop_min_length, List.length_append,
    List.drop_append]
  congr 2
  omega

theorem retained_length (cap : Nat) (xs : List α) :
    (incoming cap xs).length = min cap xs.length := by
  simp [incoming, window]
  omega

/-- Old history can be discarded permanently at each update. -/
theorem window_append (cap : Nat) (history batch : List α) :
    window cap (window cap history ++ batch) = window cap (history ++ batch) := by
  simp only [window, List.drop_append, List.length_drop, List.length_append, List.drop_drop]
  congr 2 <;> omega

/-- A single static dataset and a sequence of successful pushes agree on
every source row, in order, even when earlier batches individually overflow. -/
theorem all_histories (cap : Nat) (history : List α) (batches : List (List α)) :
    batches.foldl (fun retained batch => window cap (retained ++ batch)) (window cap history) =
      window cap (history ++ batches.flatten) := by
  induction batches generalizing history with
  | nil => simp
  | cons first rest ih =>
    simp only [List.foldl_cons, List.flatten_cons]
    rw [window_append, ih, List.append_assoc]

/-- When only some rows produce marks, the number of old *marks* to drop
is the number of drawable rows in the evicted prefix. -/
theorem drop_project (f : α → Option β) (xs : List α) (n : Nat) :
    (xs.filterMap f).drop (((xs.take n).filterMap f).length) = (xs.drop n).filterMap f := by
  have split : xs.filterMap f = (xs.take n).filterMap f ++ (xs.drop n).filterMap f := by
    rw [← List.filterMap_append, List.take_append_drop]
  rw [split, List.drop_append_length]

theorem projection_patch (f : α → Option β) (cap : Nat) (old xs : List α) :
    let n := evict cap old.length xs.length
    applyPatch (old.filterMap f) (((old.take n).filterMap f).length)
      ((incoming cap xs).filterMap f) = (window cap (old ++ xs)).filterMap f := by
  dsimp only
  rw [← patch_exact]
  simp [applyPatch, drop_project]

private theorem project_congr (xs : List α) (p q : α → Option β)
    (h : ∀ x ∈ xs, p x = q x) : xs.filterMap p = xs.filterMap q := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    have head := h x (by simp)
    have tail := ih (fun r hr => h r (by simp [hr]))
    simp only [List.filterMap_cons, head, tail]

/-- A changed scale may still reuse old marks if each survivor's projection
agrees. Holding the plot and domains fixed supplies this premise for scatter. -/
theorem survivor_projection (before after : α → Option β) (cap : Nat) (old xs : List α)
    (stable : ∀ r ∈ old.drop (evict cap old.length xs.length), before r = after r) :
    let n := evict cap old.length xs.length
    applyPatch (old.filterMap before) (((old.take n).filterMap before).length)
      ((incoming cap xs).filterMap after) = (window cap (old ++ xs)).filterMap after := by
  dsimp only
  rw [← patch_exact]
  simp only [applyPatch, drop_project, List.filterMap_append]
  congr 1
  exact project_congr _ _ _ stable

/-- A new domain changes the projection function. Re-evaluate only surviving
source rows in the new coordinate system and append the projected incoming
suffix. This also handles zero-width domains, omissions and empty windows. -/
theorem reproject_survivors (project : α → Option β) (cap : Nat) (old xs : List α) :
    (old.drop (evict cap old.length xs.length)).filterMap project ++
      (incoming cap xs).filterMap project = (window cap (old ++ xs)).filterMap project := by
  rw [← patch_exact]
  simp [applyPatch]

/-- Any prefix-drop plus literal-suffix encoding must transmit every new row
identity. The result counts records, independent of their serialization. -/
theorem literal_lower_bound (fresh : α → Bool) (old survivors added literals : List α) (n : Nat)
    (oldIds : ∀ x ∈ old, ¬fresh x) (offeredIds : ∀ x ∈ added, fresh x)
    (decodes : survivors ++ added = applyPatch old n literals) :
    added.length ≤ literals.length := by
  have none : (old.drop n).filter fresh = [] :=
    List.filter_eq_nil_iff.mpr (fun x h => oldIds x (List.mem_of_mem_drop h))
  have all := List.filter_eq_self.mpr offeredIds
  have filtered := congrArg (List.filter fresh) decodes
  simp only [applyPatch, List.filter_append, none, List.nil_append, all] at filtered
  have lengths := congrArg List.length filtered
  simp only [List.length_append] at lengths
  have bound := List.length_filter_le fresh literals
  omega

/-- Given fresh incoming identities, the implementation's suffix reaches the
lower bound among all compatible prefix-drop/literal-append messages. -/
theorem optimal_payload (cap : Nat) (old xs : List α) (fresh : α → Bool)
    (oldIds : ∀ x ∈ old, ¬fresh x) (offeredIds : ∀ x ∈ xs, fresh x)
    (removed : Nat) (literals : List α)
    (decodes : applyPatch old removed literals = window cap (old ++ xs)) :
    (incoming cap xs).length = min cap xs.length ∧ min cap xs.length ≤ literals.length := by
  refine ⟨retained_length cap xs, ?_⟩
  rw [← retained_length cap xs]
  apply literal_lower_bound fresh old (old.drop (evict cap old.length xs.length))
    (incoming cap xs) literals removed oldIds
  · exact fun x h => offeredIds x (List.mem_of_mem_drop h)
  · exact (patch_exact cap old xs).trans decodes.symm


/-- Coalescing adjacent pushes preserves the final table. It can save records
when rapid writes would immediately evict intermediate arrivals. -/
theorem coalesce_cost (cap a b : Nat) : min cap (a+b) ≤ min cap a + min cap b := by omega

/-- Incremental multiset counts for any predicate, in particular a drawable
row at a specified x or y value. Repeated equal extrema stay present until
the final copy is evicted. -/
theorem occurrence_update (cap : Nat) (old xs : List α) (p : α → Bool) :
    (window cap (old ++ xs)).countP p =
      old.countP p - ((old.take (evict cap old.length xs.length)).countP p) +
        (incoming cap xs).countP p := by
  let k := evict cap old.length xs.length
  have split : (old.take k).countP p + (old.drop k).countP p = old.countP p := by
    rw [← List.countP_append, List.take_append_drop]
  change (window cap (old ++ xs)).countP p =
    old.countP p - (old.take k).countP p + (incoming cap xs).countP p
  rw [← patch_exact, applyPatch, List.countP_append]
  change (old.drop k).countP p + _ = _
  omega

/-- The support obtained from positive multiset counts has exactly the same
members as a scan over the bounded rows. Any extremum on this support can
therefore be computed from the first or last occupied key. -/
theorem occupied_iff (cap : Nat) (old xs : List α) (p : α → Bool) :
    0 < old.countP p - ((old.take (evict cap old.length xs.length)).countP p) +
       (incoming cap xs).countP p ↔ ∃ x ∈ window cap (old ++ xs), p x := by
  rw [← occurrence_update, List.countP_pos_iff]

end RollingWindow
