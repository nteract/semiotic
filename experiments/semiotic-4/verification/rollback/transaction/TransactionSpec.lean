import Transaction

open Aeneas.Std Result

namespace transaction

variable {S C M J O D E : Type}
abbrev Engine (S C M J O D E : Type) := ReversiblePush S C M J O D E

/-- Every completed stage, including a partial stage returning an ordinary error,
supplies a journal that can restore the complete retained data state. -/
def Inverse (p : Engine S C M J O D E) : Prop :=
  ∀ s c status journal candidate, p.stage s c = ok ((status, journal), candidate) →
    p.restore candidate journal = ok s

/-- Reference behavior with a logically untouched original state and evidence.
This specifies the same calls to ingestion and rendering without using restore. -/
def snapshotStep (p : Engine S C M J O D E) (s : S) (evidence : D) (c : C) (m : M) :
    Result (core.result.Result O E × S × D) := do
  let ((status, _), candidate) ← p.stage s c
  match status with
  | .Err e => ok (.Err e, s, evidence)
  | .Ok () => do
    let prepared ← p.prepare candidate m
    match prepared with
    | .Err e => ok (.Err e, s, evidence)
    | .Ok (output, next) => ok (.Ok output, candidate, next)

/-- Staging may already have changed rows, the queue, or windows when it reports an error. -/
theorem staging_failure (p : Engine S C M J O D E) (inverse : Inverse p)
    (s : S) (evidence : D) (c : C) (m : M) (j : J) (candidate : S) (e : E)
    (staged : p.stage s c = ok ((.Err e, j), candidate)) :
    transact p s evidence c m = ok (.Err e, s, evidence) := by
  simp [transact, staged, inverse _ _ _ _ _ staged]

/-- A geometry, frame or serializer rejection restores both data and published evidence. -/
theorem prepare_failure (p : Engine S C M J O D E) (inverse : Inverse p)
    (s : S) (evidence : D) (c : C) (m : M) (j : J) (candidate : S) (e : E)
    (staged : p.stage s c = ok ((.Ok (), j), candidate))
    (prepared : p.prepare candidate m = ok (.Err e)) :
    transact p s evidence c m = ok (.Err e, s, evidence) := by
  simp [transact, staged, prepared, inverse _ _ _ _ _ staged]

theorem commit_prepared (p : Engine S C M J O D E) (s : S) (evidence : D)
    (c : C) (m : M) (j : J) (candidate : S) (out : O) (next : D)
    (staged : p.stage s c = ok ((.Ok (), j), candidate))
    (prepared : p.prepare candidate m = ok (.Ok (out, next))) :
    transact p s evidence c m = ok (.Ok out, candidate, next) := by
  simp [transact, staged, prepared]

theorem refines_snapshot (p : Engine S C M J O D E) (inverse : Inverse p)
    (s : S) (d : D) (c : C) (m : M) :
    transact p s d c m = snapshotStep p s d c m := by
  cases h : p.stage s c with
  | ret staged =>
    rcases staged with ⟨⟨status, j⟩, candidate⟩
    cases status with
    | Err e => simp [transact, snapshotStep, h, inverse _ _ _ _ _ h]
    | Ok u =>
      cases u
      cases h' : p.prepare candidate m with
      | ret answer =>
        cases answer with
        | Err e => simp [transact, snapshotStep, h, h', inverse _ _ _ _ _ h]
        | Ok pair => rcases pair with ⟨out, next⟩; simp [transact, snapshotStep, h, h']
      | vis i k =>
        cases i
        simp [transact, snapshotStep, h, h']
        congr 1
        funext x
        exact nomatch x
      | div => simp [transact, snapshotStep, h, h']
  | vis i k =>
    cases i
    simp [transact, snapshotStep, h]
    congr 1
    funext x
    exact nomatch x
  | div => simp [transact, snapshotStep, h]

/-- Record all returned frames/errors and the final retained state and evidence. -/
def run (step : S → D → C → M → Result (core.result.Result O E × S × D)) :
    S → D → List (C × M) → Result (List (core.result.Result O E) × S × D)
  | s, d, [] => ok ([], s, d)
  | s, d, (c, m) :: rest => do
    let (receipt, after, next) ← step s d c m
    let (receipts, final, last) ← run step after next rest
    ok (receipt :: receipts, final, last)

theorem history_refines_snapshots (p : Engine S C M J O D E) (inverse : Inverse p)
    (s : S) (d : D) (commands : List (C × M)) :
    run (transact p) s d commands = run (snapshotStep p) s d commands := by
  have steps : transact p = snapshotStep p := funext fun s => funext fun d =>
    funext fun c => funext fun m => refines_snapshot p inverse s d c m
  rw [steps]

theorem retry_transparent (p : Engine S C M J O D E) (inverse : Inverse p)
    (s after : S) (d next : D) (c : C) (m : M) (e : E)
    (failed : transact p s d c m = ok (.Err e, after, next)) (future : List (C × M)) :
    after = s ∧ next = d ∧ run (transact p) after next future = run (transact p) s d future := by
  rw [refines_snapshot p inverse] at failed
  cases hs : p.stage s c with
  | ret staged =>
    rcases staged with ⟨⟨status, j⟩, candidate⟩
    cases status with
    | Err err => simp [snapshotStep, hs] at failed; obtain ⟨_, rfl, rfl⟩ := failed; exact ⟨rfl, rfl, rfl⟩
    | Ok u =>
      cases u
      cases hp : p.prepare candidate m with
      | ret answer =>
        cases answer with
        | Err err => simp [snapshotStep, hs, hp] at failed; obtain ⟨_, rfl, rfl⟩ := failed; exact ⟨rfl, rfl, rfl⟩
        | Ok pair => cases pair; simp [snapshotStep, hs, hp] at failed
      | vis i k => cases i; simp [snapshotStep, hs, hp] at failed
      | div => simp [snapshotStep, hs, hp] at failed
  | vis i k => cases i; simp [snapshotStep, hs] at failed
  | div => simp [snapshotStep, hs] at failed

end transaction
