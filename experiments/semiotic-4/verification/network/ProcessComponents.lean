import ProcessArrangement

/-! Pair objectives without authored displacement separate over independent
components, even though the full problem allows arbitrary interleavings. -/
namespace ProcessComponents
open ProcessArrangement

private theorem idx_filter_le (p : Nat → Bool) (u : Nat) (hu : p u = true)
    (xs : List Nat) : (xs.filter p).idxOf u ≤ xs.idxOf u := by
  induction xs with
  | nil => rfl
  | cons a xs ih =>
    by_cases ha : a = u
    · subst a; simp [hu]
    · cases hp : p a <;> simp [hp, ha] <;> omega

private theorem contract (p : Nat → Bool) (u v : Nat) (hu : p u = true)
    (hv : p v = true) (xs : List Nat) :
    distance ((xs.filter p).idxOf u) ((xs.filter p).idxOf v) ≤
      distance (xs.idxOf u) (xs.idxOf v) := by
  induction xs with
  | nil => rfl
  | cons a xs ih =>
    have lu := idx_filter_le p u hu xs
    have lv := idx_filter_le p v hv xs
    by_cases au : a = u <;> by_cases av : a = v <;> cases hp : p a <;>
      simp_all [distance]

/-- Numeric row differences are invariant under reversing the list convention
used by the subset recurrence. -/
private theorem complementary {a : Nat} {xs : List Nat} (inRows : a ∈ xs) :
    rank a xs + xs.idxOf a + 1 = xs.length := by
  induction xs with
  | nil => simp at inRows
  | cons v xs ih =>
    by_cases h : a = v
    · subst v; simp [rank]
    · have mem := (List.mem_cons.mp inRows).resolve_left h
      have eqn := ih mem
      simp [rank,h,mem,Ne.symm h]; omega

def indexSpan (edges : List Pair) (xs : List Nat) :=
  (edges.map fun e => e.weight * distance (xs.idxOf e.left) (xs.idxOf e.right)).sum

def internal (es : List Pair) (xs : List Nat) := ∀ e ∈ es, e.left ∈ xs ∧ e.right ∈ xs

theorem span_eq_indexSpan (edges : List Pair) (xs : List Nat) (inside : internal edges xs) :
    span edges xs = indexSpan edges xs := by
  unfold span indexSpan
  apply congrArg List.sum
  apply List.map_congr_left
  intro e he
  obtain ⟨l,r⟩ := inside e he
  have a := complementary l
  have b := complementary r
  congr 1
  unfold distance
  omega

theorem compressedSpan (edges : List Pair) (xs : List Nat) (p : Nat → Bool)
    (kept : ∀ e ∈ edges, p e.left = true ∧ p e.right = true) :
    indexSpan edges (xs.filter p) ≤ indexSpan edges xs := by
  induction edges with
  | nil => rfl
  | cons e es ih =>
    obtain ⟨a,b⟩ := kept e List.mem_cons_self
    exact Nat.add_le_add (Nat.mul_le_mul_left _ (contract p _ _ a b xs))
      (ih (fun f h => kept f (List.mem_cons_of_mem _ h)))

private theorem joined (x y : List Nat) (es fs : List Pair)
    (one : internal es x) (two : internal fs y) (separate : ∀ a ∈ y, a ∉ x) :
    indexSpan (es++fs) (x++y) = indexSpan es x + indexSpan fs y := by
  have leftRows : indexSpan es (x++y) = indexSpan es x := by
    apply congrArg List.sum
    apply List.map_congr_left
    intro e he
    obtain ⟨l,r⟩ := one e he
    simp [List.idxOf_append,l,r]
  have rightRows : indexSpan fs (x++y) = indexSpan fs y := by
    apply congrArg List.sum
    apply List.map_congr_left
    intro e he
    obtain ⟨l,r⟩ := two e he
    simp [List.idxOf_append,separate e.left l,separate e.right r,distance]; omega
  simpa [indexSpan] using congrArg₂ Nat.add leftRows rightRows

/-- Joining independently optimal blocks is optimal among all permutations of
their union. Induction on the number of components applies this result to an
arbitrarily large collection. Each pair is internal to one block. -/
theorem componentMinimum (x y : List Nat) (es fs : List Pair) (p : Nat → Bool)
    (px : ∀ a ∈ x, p a = true) (py : ∀ a ∈ y, p a = false)
    (ex : internal es x) (fy : internal fs y)
    (bestX : ∀ z : List Nat, z.Perm x → span es x ≤ span es z)
    (bestY : ∀ z : List Nat, z.Perm y → span fs y ≤ span fs z)
    (z : List Nat) (perm : z.Perm (x++y)) :
    span (es++fs) (x++y) ≤ span (es++fs) z := by
  let q := fun a => !p a
  have xtrue : x.filter p = x := List.filter_eq_self.mpr px
  have yfalse : y.filter p = [] := List.filter_eq_nil_iff.mpr (fun a h => by simp [py a h])
  have xfalse : x.filter q = [] := List.filter_eq_nil_iff.mpr (fun a h => by simp [q,px a h])
  have ytrue : y.filter q = y := List.filter_eq_self.mpr (fun a h => by simp [q,py a h])
  have xp : (z.filter p).Perm x := by simpa [List.filter_append,xtrue,yfalse] using perm.filter p
  have yp : (z.filter q).Perm y := by simpa [List.filter_append,xfalse,ytrue] using perm.filter q
  have mapped {as bs : List Nat} {pairs : List Pair} (hp : as.Perm bs) (h : internal pairs bs) :
      internal pairs as := fun e he => ⟨hp.mem_iff.mpr (h e he).1, hp.mem_iff.mpr (h e he).2⟩
  have both : internal (es++fs) (x++y) := by
    intro e he
    rcases List.mem_append.mp he with h | h
    · exact ⟨List.mem_append_left _ (ex e h).1,List.mem_append_left _ (ex e h).2⟩
    · exact ⟨List.mem_append_right _ (fy e h).1,List.mem_append_right _ (fy e h).2⟩
  have sep (a : Nat) (h : a ∈ y) (bad : a ∈ x) : False := by
    have l := px a bad
    have r := py a h
    simp_all
  rw [span_eq_indexSpan _ _ both,span_eq_indexSpan _ _ (mapped perm both),joined x y es fs ex fy sep]
  have l := bestX _ xp
  have r := bestY _ yp
  rw [span_eq_indexSpan _ _ ex,span_eq_indexSpan _ _ (mapped xp ex)] at l
  rw [span_eq_indexSpan _ _ fy,span_eq_indexSpan _ _ (mapped yp fy)] at r
  have lc := compressedSpan es z p (fun e he => ⟨px _ (ex e he).1,px _ (ex e he).2⟩)
  have rc := compressedSpan fs z q (fun e he => by
    obtain ⟨s,t⟩ := fy e he; simp [q,py _ s,py _ t])
  simpa [indexSpan] using Nat.add_le_add (l.trans lc) (r.trans rc)

end ProcessComponents
