import LineJournal

open Aeneas Aeneas.Std Result
open line_journal.journal_core

namespace StreamJournal

/-- Observations and standard container operations at the Rust collection boundary.
The extracted code decides which originals to record and which edits to replay. -/
structure Storage (K V S J I : Type) [DecidableEq K] where
  live : S → K → Option V
  saved : J → K → Option (Option V)
  put : S → K → Option V → S
  save : J → K → Option V → J
  remaining : I → List (K × Option V)
  tail : I → I
  clone : core.clone.Clone V
  table : Table S K V
  originals : Originals J K V
  entries : Entries I K V
  clone_eq : ∀ v, clone.clone v = ok v
  replace_eq : ∀ s k v, table.replace_cell s k v = ok (live s k, put s k v)
  read_put : ∀ s k v q, live (put s k v) q = if q = k then v else live s q
  contains_eq : ∀ j k, originals.contains_cell j k = ok (saved j k).isSome
  save_eq : ∀ j k v, originals.save_cell j k v = ok (save j k v)
  read_save : ∀ j k v q, saved (save j k v) q = if q = k then some v else saved j q
  next_eq : ∀ i, entries.next_entry i = ok ((remaining i).head?, tail i)
  remaining_tail : ∀ i, remaining (tail i) = (remaining i).tail

variable {K V S J I : Type} [DecidableEq K] (m : Storage K V S J I)

/-- Once saved, an original value survives all later replacements at the same key. -/
def remember (s : S) (j : J) (k : K) : J :=
  if (m.saved j k).isSome then j else m.save j k (m.live s k)

theorem write_exact (s : S) (j : J) (k : K) (v : Option V) :
    write m.clone m.table m.originals s j k v =
      ok (m.live s k, m.put s k v, remember m s j k) := by
  cases hs : m.saved j k <;> cases hv : m.live s k <;>
    simp [write, remember, m.replace_eq, m.contains_eq, m.save_eq, m.clone_eq, hs, hv]

/-- At each key either the log contains its original contents, or the live table
still has its original contents. A first write also records original absence. -/
def Consistent (initial : S) (s : S) (j : J) : Prop :=
  ∀ q, ((m.saved j q).getD (m.live s q)) = m.live initial q

theorem write_consistent (initial s : S) (j : J) (k : K) (v : Option V)
    (h : Consistent m initial s j) :
    Consistent m initial (m.put s k v) (remember m s j k) := by
  intro q
  have before := h q
  by_cases hk : q = k
  · subst q
    cases hs : m.saved j k <;> simpa [remember, hs, m.read_save, m.read_put] using before
  · cases hs : m.saved j k <;> simpa [remember, hs, m.read_save, m.read_put, hk] using before

def applyEdit (p : S × J) (edit : K × Option V) : S × J :=
  (m.put p.1 edit.1 edit.2, remember m p.1 p.2 edit.1)

def writes : List (K × Option V) → S → J → Result (S × J)
  | [], s, j => ok (s, j)
  | (k, v) :: rest, s, j => do
    let (_, s', j') ← write m.clone m.table m.originals s j k v
    writes rest s' j'

theorem writes_exact (edits : List (K × Option V)) (s : S) (j : J) :
    writes m edits s j = ok (edits.foldl (applyEdit m) (s,j)) := by
  induction edits generalizing s j with
  | nil => rfl
  | cons x xs ih =>
    obtain ⟨k, v⟩ := x
    simp [writes, write_exact, List.foldl, applyEdit, ih]

theorem history_consistent (edits : List (K × Option V)) (initial s : S) (j : J)
    (h : Consistent m initial s j) :
    let final := edits.foldl (applyEdit m) (s,j)
    Consistent m initial final.1 final.2 := by
  induction edits generalizing s j with
  | nil => exact h
  | cons x xs ih => exact ih _ _ (write_consistent m initial s j x.1 x.2 h)

/-- The set of stored originals is exactly the set of touched keys, even if a
batch edits the same window thousands of times. -/
theorem saved_keys (edits : List (K × Option V)) (s : S) (j : J) (q : K) :
    (m.saved (edits.foldl (applyEdit m) (s,j)).2 q).isSome = true ↔
      (m.saved j q).isSome = true ∨ q ∈ edits.map Prod.fst := by
  induction edits generalizing s j with
  | nil => simp
  | cons x xs ih =>
    rw [List.foldl_cons]
    change (m.saved (List.foldl _ (m.put s x.1 x.2, remember m s j x.1) xs).2 q).isSome = true ↔ _
    rw [ih]
    by_cases hq : q = x.1
    · subst q
      cases hx : m.saved j x.1 <;> simp [remember, hx, m.read_save]
    · cases hx : m.saved j x.1 <;> simp [remember, hx, m.read_save, hq]

def restoreEdit (s : S) (e : K × Option V) : S := m.put s e.1 e.2

/-- The actual Rust loop terminates and replays exactly the finite iterator.
The container may enumerate its keys in any order. -/
theorem restore_exact (s : S) (i : I) :
    restore m.table m.entries s i = ok ((m.remaining i).foldl (restoreEdit m) s) := by
  unfold restore restore_loop
  generalize hl : m.remaining i = list
  induction list generalizing s i with
  | nil =>
    rw [loop.eq_def]
    simp [restore_loop.body, m.next_eq, hl]
  | cons entry rest ih =>
    obtain ⟨k,v⟩ := entry
    have step : restore_loop.body m.table m.entries i s =
        ok (.cont (m.tail i, m.put s k v)) := by
      simp [restore_loop.body, m.next_eq, m.replace_eq, hl]
    rw [loop.eq_def]
    simp only [step, bind_ok, List.foldl_cons, restoreEdit]
    exact ih (m.put s k v) (m.tail i) (by rw [m.remaining_tail, hl]; rfl)

/-- Replaying original entries changes precisely their keys. -/
private theorem replay (initial s : S) (es : List (K × Option V))
    (originals : ∀ k v, (k,v) ∈ es → v = m.live initial k)
    (untouched : ∀ k, k ∉ es.map Prod.fst → m.live s k = m.live initial k) :
    ∀ q, m.live (es.foldl (restoreEdit m) s) q = m.live initial q := by
  induction es generalizing s with
  | nil => exact fun q => untouched q (by simp)
  | cons e es ih =>
    obtain ⟨k,v⟩ := e
    refine ih _ (fun q w h => originals q w (List.mem_cons_of_mem _ h)) ?_
    intro q h
    simp only [restoreEdit, m.read_put]
    split
    next eq => subst q; exact originals k v (by simp)
    next ne => exact untouched q (by simp [ne, h])

/-- An arbitrary sequence of actual writes followed by actual rollback restores
every lookup. The iterator assumption is the standard map-into-iterator law. -/
theorem rollback_history (initial : S) (empty : J) (edits : List (K × Option V))
    (i : I) (noEntries : ∀ q, m.saved empty q = none)
    (enumerates : ∀ k v, (k,v) ∈ m.remaining i ↔
      m.saved (edits.foldl (applyEdit m) (initial,empty)).2 k = some v) :
    ∃ restored, (do
        let (live, _) ← writes m edits initial empty
        restore m.table m.entries live i) = ok restored ∧
      ∀ q, m.live restored q = m.live initial q := by
  let p := edits.foldl (applyEdit m) (initial,empty)
  have invariant : Consistent m initial p.1 p.2 :=
    history_consistent m edits initial initial empty (by intro q; simp [noEntries])
  refine ⟨(m.remaining i).foldl (restoreEdit m) p.1, ?_, ?_⟩
  · rw [writes_exact]
    change (do let (live, _) ← ok p; restore m.table m.entries live i) = _
    obtain ⟨live,saved⟩ := p
    simp [restore_exact]
  · apply replay
    · intro k v mem
      have old := invariant k
      have h : m.saved p.2 k = some v := (enumerates k v).mp mem
      simpa [h] using old
    · intro k absent
      have old := invariant k
      cases h : m.saved p.2 k with
      | none => simpa [h] using old
      | some v =>
        have present := (enumerates k v).mpr h
        exact False.elim (absent (List.mem_map.mpr ⟨(k,v), present, rfl⟩))

/-- The entire scalar record is copied once and restored bit-for-bit, independent
of any intervening watermark, sequence, or aggregate-frontier edits. -/
theorem scalar_roundtrip {A : Type} (copy : core.marker.Copy A) (initial changed : A) :
    (do let saved ← checkpoint copy initial; rewind changed saved) = ok initial := by
  simp [checkpoint, rewind]

/-- A concrete model of the container laws works for every key and value type. -/
def lookupStorage (K V : Type) [DecidableEq K] :
    Storage K V (K → Option V) (K → Option (Option V)) (List (K × Option V)) where
  live := id
  saved := id
  put := fun s k v q => if q = k then v else s q
  save := fun j k v q => if q = k then some v else j q
  remaining := id
  tail := List.tail
  clone := { clone := ok }
  table := { replace_cell := fun s k v => ok (s k, fun q => if q = k then v else s q) }
  originals := { contains_cell := fun j k => ok (j k).isSome,
                 save_cell := fun j k v => ok (fun q => if q = k then some v else j q) }
  entries := { next_entry := fun xs => ok (xs.head?, xs.tail) }
  clone_eq := by intros; rfl
  replace_eq := by intros; rfl
  read_put := by intros; rfl
  contains_eq := by intros; rfl
  save_eq := by intros; rfl
  read_save := by intros; rfl
  next_eq := by intros; rfl
  remaining_tail := by intros; rfl

/-- On ordinary lookup maps the extracted code returns the exact initial map for
every initial state and edit history, with a finite iterator visiting each touched key once. -/
theorem lookup_roundtrip (initial : K → Option V) (edits : List (K × Option V)) :
    let model := lookupStorage K V
    let entries := (edits.map Prod.fst).eraseDups.map (fun k => (k, initial k))
    (do let (live, _) ← writes model edits initial (fun _ => none)
        restore model.table model.entries live entries) = ok initial := by
  let model := lookupStorage K V
  let empty : K → Option (Option V) := fun _ => none
  let p := edits.foldl (applyEdit model) (initial, empty)
  have consistent : Consistent model initial p.1 p.2 :=
    history_consistent model edits initial initial empty (by intro q; rfl)
  have has (k : K) : (p.2 k).isSome = true ↔ k ∈ edits.map Prod.fst := by
    simpa [p, empty, model, lookupStorage] using saved_keys model edits initial empty k
  obtain ⟨restored, run, same⟩ := rollback_history model initial empty edits
    ((edits.map Prod.fst).eraseDups.map (fun k => (k, initial k))) (fun _ => rfl) (by
      intro k v
      change (k,v) ∈ (edits.map Prod.fst).eraseDups.map _ ↔ p.2 k = some v
      constructor
      · intro mem
        obtain ⟨q, member, eq⟩ := List.mem_map.mp mem
        cases eq
        have present := (has k).mpr (List.mem_eraseDups.mp member)
        have original := consistent k
        change (p.2 k).getD (p.1 k) = initial k at original
        cases hold : p.2 k with
        | none => simp [hold] at present
        | some x => simpa [hold] using original
      · intro hold
        have member := (has k).mp (by simp [hold])
        have original := consistent k
        change (p.2 k).getD (p.1 k) = initial k at original
        have val : v = initial k := by simpa [hold] using original
        exact List.mem_map.mpr ⟨k, List.mem_eraseDups.mpr member, by simp [val]⟩)
  have eq : restored = initial := funext same
  simpa [eq, model, empty] using run

end StreamJournal
