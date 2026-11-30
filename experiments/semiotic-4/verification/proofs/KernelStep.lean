import Append
import Resize
import Selection

open Aeneas Aeneas.Std Result

namespace semiotic_retention

/-- The public window invariant, stated in terms of the ordered live identities. -/
structure WindowInvariant (s : Retention) : Prop where
  positive : 0 < s.capacity.val
  bounded : s.ids.val.length ≤ s.capacity.val
  unique : s.ids.val.Nodup
  selectedLive : ∀ id, s.selected = some id → id ∈ s.ids.val

abbrev Receipt := core.result.Result U32 Rejection

/-- Admission at the current revision. Operation validation precedes overflow. -/
def kernelError (s : Retention) : Command → Option Rejection
  | .Append id => if id ∈ s.ids.val then some .DuplicateId else none
  | .Resize cap => if cap = 0#u32 then some .InvalidCapacity else none
  | .Select none => none
  | .Select (some id) => if id ∈ s.ids.val then none else some .MissingId

def rejectionFor (s : Retention) (expected : U32) (operationError : Option Rejection) :
    Option Rejection :=
  if expected ≠ s.revision then some .StaleRevision
  else operationError.orElse (fun _ => if s.revision.val = U32.max then some .RevisionOverflow else none)

/-- Only IDs in the evicted prefix lose their selection. -/
def selectionAfterDrop (s : Retention) (count : Nat) : Option U32 :=
  s.selected.filter (fun id => !(s.ids.val.take count).contains id)

/-- The contract on a successful step, independent of the implementation's eviction loop. -/
def kernelEffect (s t : Retention) : Command → Prop
  | .Append id =>
    let count := s.ids.val.length + 1 - s.capacity.val
    t.capacity = s.capacity ∧ t.ids.val = (s.ids.val ++ [id]).drop count ∧
      t.selected = selectionAfterDrop s count
  | .Resize cap =>
    let count := s.ids.val.length - cap.val
    t.capacity = cap ∧ t.ids.val = s.ids.val.drop count ∧ t.selected = selectionAfterDrop s count
  | .Select chosen => t.capacity = s.capacity ∧ t.ids.val = s.ids.val ∧ t.selected = chosen

def receiptAgrees (s t : Retention) (receipt : Receipt) (rejection : Option Rejection)
    (effect : Prop) : Prop :=
  match rejection with
  | some error => receipt = .Err error ∧ t = s
  | none => receipt = .Ok t.revision ∧ t.revision.val = s.revision.val + 1 ∧ effect

private theorem held_selection_in_suffix (s : Retention) (valid : WindowInvariant s) (count : Nat)
    (id : U32) (h : selectionAfterDrop s count = some id) : id ∈ s.ids.val.drop count := by
  obtain ⟨selected, kept⟩ := Option.filter_eq_some_iff.mp h
  have live := valid.selectedLive id selected
  have excluded : id ∉ s.ids.val.take count := by simpa using kept
  rw [← List.take_append_drop count s.ids.val, List.mem_append] at live
  exact live.resolve_left excluded

private theorem capacity_positive (cap : U32) (h : cap ≠ 0#u32) : 0 < cap.val := by
  by_contra bad
  apply h
  apply UScalar.eq_of_val_eq
  simp
  omega

private theorem kernel_preserves (s t : Retention) (cmd : Command)
    (valid : WindowInvariant s) (admitted : kernelError s cmd = none)
    (shape : kernelEffect s t cmd) : WindowInvariant t := by
  cases cmd with
  | Append id =>
    obtain ⟨hc, hi, hs⟩ := shape
    have fresh : id ∉ s.ids.val := by simpa [kernelError] using admitted
    have extended := valid.unique.append (by simp : [id].Nodup) (List.disjoint_singleton.mpr fresh)
    have countBound : s.ids.val.length + 1 - s.capacity.val ≤ s.ids.val.length := by
      have := valid.positive
      omega
    refine ⟨hc ▸ valid.positive, ?_, ?_, ?_⟩
    · rw [hc, hi]
      simp
      omega
    · rw [hi]
      exact extended.sublist (List.drop_sublist _ _)
    · intro key selected
      rw [hi, List.drop_append_of_le_length countBound, List.mem_append]
      exact .inl (held_selection_in_suffix s valid _ key (hs ▸ selected))
  | Resize cap =>
    obtain ⟨hc, hi, hs⟩ := shape
    have positive : cap ≠ 0#u32 := by simpa [kernelError] using admitted
    refine ⟨hc ▸ capacity_positive cap positive, ?_, ?_, ?_⟩
    · rw [hc, hi, List.length_drop]
      omega
    · rw [hi]
      exact valid.unique.sublist (List.drop_sublist _ _)
    · intro key selected
      rw [hi]
      exact held_selection_in_suffix s valid _ key (hs ▸ selected)
  | Select chosen =>
    obtain ⟨hc, hi, hs⟩ := shape
    refine ⟨hc ▸ valid.positive, ?_, hi ▸ valid.unique, ?_⟩
    · simpa only [hc, hi] using valid.bounded
    · intro key selected
      rw [hs] at selected
      rw [selected] at admitted
      rw [hi]
      simpa [kernelError] using admitted

private theorem invalid_kernel (s : Retention) (cmd : Command) (e : Rejection)
    (invalid : kernelError s cmd = some e) :
    Retention.step s s.revision cmd = ok (.Err e, s) := by
  cases cmd with
  | Append id =>
    by_cases present : id ∈ s.ids.val <;> simp [kernelError, present] at invalid
    exact invalid ▸ duplicate_preserves_state s id present
  | Resize cap =>
    by_cases zero : cap = 0#u32 <;> simp [kernelError, zero] at invalid
    subst cap
    exact invalid ▸ resize_zero_preserves_state s
  | Select chosen =>
    cases chosen with
    | none => simp [kernelError] at invalid
    | some id =>
      by_cases present : id ∈ s.ids.val <;> simp [kernelError, present] at invalid
      exact invalid ▸ missing_selection_preserves_state s id present

private theorem exhausted_kernel (s : Retention) (cmd : Command)
    (exhausted : s.revision.val = U32.max) (admitted : kernelError s cmd = none) :
    Retention.step s s.revision cmd = ok (.Err .RevisionOverflow, s) := by
  apply Retention.overflow_preserves_state s cmd exhausted
  cases cmd with
  | Select chosen =>
    cases chosen with
    | none => trivial
    | some _ => simpa [kernelError] using admitted
  | Append id => simpa [kernelError] using admitted
  | Resize cap => simpa [kernelError] using admitted

private theorem committed_kernel (s : Retention) (cmd : Command) (valid : WindowInvariant s)
    (admitted : kernelError s cmd = none) (canCommit : s.revision.val < U32.max) :
    Retention.step s s.revision cmd ⦃ receipt t =>
      receiptAgrees s t receipt none (kernelEffect s t cmd) ⦄ := by
  cases cmd with
  | Append id =>
    have fresh : id ∉ s.ids.val := by simpa [kernelError] using admitted
    apply WP.spec_mono (Retention.append_spec s id valid.positive valid.bounded fresh canCommit)
    rintro t ⟨revision, receipt, next, hr, rest⟩
    exact ⟨hr ▸ receipt, hr ▸ next, rest⟩
  | Resize cap =>
    have positive : cap ≠ 0#u32 := by simpa [kernelError] using admitted
    apply WP.spec_mono (Retention.resize_spec s cap positive canCommit)
    rintro t ⟨revision, receipt, next, hr, rest⟩
    exact ⟨hr ▸ receipt, hr ▸ next, rest⟩
  | Select chosen =>
    have live : ∀ id, chosen = some id → id ∈ s.ids.val := by
      rintro id rfl
      simpa [kernelError] using admitted
    obtain ⟨next, hnext, checked⟩ := Retention.select_spec s chosen live canCommit
    rw [checked]
    exact (WP.spec_ok _).mpr ⟨rfl, hnext, rfl, rfl, rfl⟩

/-- Total, priority-sensitive refinement and invariance of the extracted three-command kernel. -/
theorem Retention.kernel_step_contract (s : Retention) (expected : U32) (cmd : Command)
    (valid : WindowInvariant s) :
    Retention.step s expected cmd ⦃ receipt t => WindowInvariant t ∧
      receiptAgrees s t receipt (rejectionFor s expected (kernelError s cmd)) (kernelEffect s t cmd) ⦄ := by
  by_cases current : expected = s.revision
  · subst expected
    cases admitted : kernelError s cmd with
    | some e =>
      rw [invalid_kernel s cmd e admitted]
      simpa [rejectionFor, receiptAgrees] using valid
    | none =>
      by_cases exhausted : s.revision.val = U32.max
      · rw [exhausted_kernel s cmd exhausted admitted]
        simpa [rejectionFor, exhausted, receiptAgrees] using valid
      · have canCommit : s.revision.val < U32.max := by scalar_tac
        apply WP.spec_mono (committed_kernel s cmd valid admitted canCommit)
        rintro ⟨receipt, t⟩ h
        refine ⟨kernel_preserves s t cmd valid admitted h.2.2, ?_⟩
        simpa [rejectionFor, exhausted] using h
  · rw [stale_preserves_state s expected cmd current]
    simpa [rejectionFor, current, receiptAgrees] using valid

end semiotic_retention
