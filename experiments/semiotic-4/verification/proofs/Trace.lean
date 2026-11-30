import KernelStep
import RetainSelected
import Edits

open Aeneas Aeneas.Std Result

namespace semiotic_retention

/-- The verified retention interface. Each constructor dispatches to the extracted Rust method. -/
inductive TraceAction where
  | kernel (command : Command)
  | retainSelected
  | acknowledge
  /-- The Rust replacement API rejects duplicates before entering its commit kernel. -/
  | replace (ids : alloc.vec.Vec U32) (unique : ids.val.Nodup)

structure TraceRequest where
  expected : U32
  action : TraceAction

/-- The two edit kernels return a separate Rust error enum. Expose their receipt codes
in the same trace as the basic operations. Duplicate IDs have already been screened
at the replacement boundary. -/
private def editObservation (call : Result (core.result.Result U32 EditRejection × Retention)) :
    Result (Receipt × Retention) := do
  let (receipt, t) ← call
  let code : Receipt := match receipt with
    | .Ok revision => .Ok revision
    | .Err .StaleRevision => .Err .StaleRevision
    | .Err .RevisionOverflow => .Err .RevisionOverflow
    | .Err (.DuplicateId _) => .Err .DuplicateId
  ok (code, t)

def TraceRequest.run (request : TraceRequest) (s : Retention) : Result (Receipt × Retention) :=
  match request.action with
  | .kernel cmd => Retention.step s request.expected cmd
  | .retainSelected => Retention.retain_selected s request.expected
  | .acknowledge => editObservation (Retention.acknowledge s request.expected)
  | .replace ids _ => editObservation (Retention.commit_order s request.expected ids)

def TraceRequest.rejection (request : TraceRequest) (s : Retention) : Option Rejection :=
  rejectionFor s request.expected (match request.action with
    | .kernel cmd => kernelError s cmd
    | .retainSelected | .acknowledge | .replace .. => none)

def TraceRequest.effect (request : TraceRequest) (s t : Retention) : Prop :=
  match request.action with
  | .kernel cmd => kernelEffect s t cmd
  | .retainSelected => t.capacity = s.capacity ∧ t.ids.val = s.selected.toList ∧ t.selected = s.selected
  | .acknowledge => t.capacity = s.capacity ∧ t.ids.val = s.ids.val ∧ t.selected = s.selected
  | .replace ids _ =>
    let kept := ids.val.drop (ids.val.length - s.capacity.val)
    t.capacity = s.capacity ∧ t.ids.val = kept ∧ t.selected = s.selected.filter kept.contains

private theorem retained_selection_valid (s t : Retention) (valid : WindowInvariant s)
    (cap : t.capacity = s.capacity) (ids : t.ids.val = s.selected.toList)
    (selected : t.selected = s.selected) : WindowInvariant t := by
  refine ⟨cap ▸ valid.positive, ?_, ?_, ?_⟩
  · rw [ids, cap]
    have positive := valid.positive
    cases s.selected <;> simp
    omega
  · rw [ids]
    cases s.selected <;> simp
  · intro id h
    exact ids ▸ Option.mem_toList.mpr (selected ▸ h)

private theorem edit_contract (s : Retention) (expected : U32) (valid : WindowInvariant s)
    (op : U32 → Result (core.result.Result U32 EditRejection × Retention))
    (effect : Retention → Prop)
    (stale : ∀ rev, rev ≠ s.revision → op rev = ok (.Err .StaleRevision, s))
    (overflow : s.revision.val = U32.max → op s.revision = ok (.Err .RevisionOverflow, s))
    (success : s.revision.val < U32.max → op s.revision ⦃ receipt t =>
      receipt = .Ok t.revision ∧ t.revision.val = s.revision.val + 1 ∧ WindowInvariant t ∧ effect t ⦄) :
    editObservation (op expected) ⦃ receipt t => WindowInvariant t ∧
      receiptAgrees s t receipt (rejectionFor s expected none) (effect t) ⦄ := by
  by_cases current : expected = s.revision
  · subst expected
    by_cases full : s.revision.val = U32.max
    · rw [overflow full]
      simpa [editObservation, rejectionFor, full, receiptAgrees] using valid
    · unfold editObservation
      apply WP.spec_bind (success (by scalar_tac))
      rintro ⟨r, t⟩ ⟨rfl, next, inv, shape⟩
      exact (WP.spec_ok _).mpr ⟨inv, by simpa [rejectionFor, full, receiptAgrees] using And.intro next shape⟩
  · rw [stale _ current]
    simpa [editObservation, rejectionFor, current, receiptAgrees] using valid

/-- Every request terminates. Successful and rejected receipts follow the independent
admission contract, and both paths preserve the invariant. -/
theorem TraceRequest.run_contract (request : TraceRequest) (s : Retention) (valid : WindowInvariant s) :
    request.run s ⦃ receipt t => WindowInvariant t ∧
      receiptAgrees s t receipt (request.rejection s) (request.effect s t) ⦄ := by
  rcases request with ⟨expected, action⟩
  cases action with
  | kernel cmd => exact Retention.kernel_step_contract s expected cmd valid
  | retainSelected =>
    simp only [TraceRequest.run, TraceRequest.rejection, TraceRequest.effect]
    by_cases current : expected = s.revision
    · subst expected
      by_cases exhausted : s.revision.val = U32.max
      · rw [Retention.retain_selected_overflow s exhausted]
        simpa [rejectionFor, exhausted, receiptAgrees] using valid
      · have canCommit : s.revision.val < U32.max := by scalar_tac
        apply WP.spec_mono (Retention.retain_selected_spec s canCommit)
        rintro ⟨receipt, t⟩ ⟨revision, hr, next, stateRev, cap, ids, selected⟩
        exact ⟨retained_selection_valid s t valid cap ids selected, by
          simpa [rejectionFor, exhausted, receiptAgrees, stateRev] using
            (show receipt = .Ok revision ∧ revision.val = s.revision.val + 1 ∧
              t.capacity = s.capacity ∧ t.ids.val = s.selected.toList ∧ t.selected = s.selected
              from ⟨hr, next, cap, ids, selected⟩)⟩
    · rw [Retention.retain_selected_stale s expected current]
      simpa [rejectionFor, current, receiptAgrees] using valid
  | acknowledge =>
    apply edit_contract s expected valid (Retention.acknowledge s) _
      (Retention.acknowledge_stale s) (Retention.acknowledge_overflow s)
    intro canCommit
    obtain ⟨next, inc, checked⟩ := Retention.acknowledge_spec s canCommit
    rw [checked]
    exact (WP.spec_ok _).mpr ⟨rfl, inc, ⟨valid.positive, valid.bounded, valid.unique, valid.selectedLive⟩,
      rfl, rfl, rfl⟩
  | replace ids unique =>
    apply edit_contract s expected valid (fun rev => Retention.commit_order s rev ids) _
      (fun rev stale => Retention.commit_order_stale s rev ids stale) (Retention.commit_order_overflow s ids)
    intro canCommit
    apply WP.spec_mono (Retention.commit_order_spec s ids canCommit)
    rintro ⟨r, t⟩ ⟨revision, hr, next, stateRev, cap, kept, selected⟩
    refine ⟨stateRev ▸ hr, stateRev ▸ next, ⟨cap ▸ valid.positive, ?_, ?_, ?_⟩, cap, kept, selected⟩
    · rw [cap, kept, List.length_drop]
      omega
    · exact kept ▸ unique.sublist (List.drop_sublist _ _)
    · intro id chosen
      rw [selected] at chosen
      simpa [kept] using (Option.filter_eq_some_iff.mp chosen).2

/-- Specification of every observable receipt and post-state in order. -/
inductive TraceMatches : Retention → List TraceRequest → List (Receipt × Retention) → Prop where
  | nil (s) : TraceMatches s [] []
  | cons {s t receipt hd tl rest}
      (valid : WindowInvariant t)
      (step : receiptAgrees s t receipt (hd.rejection s) (hd.effect s t))
      (tail : TraceMatches t tl rest) :
      TraceMatches s (hd :: tl) ((receipt, t) :: rest)

/-- Record the receipt and all fields of the post-state after each real extracted call,
including a rejected call. Aeneas failure or divergence propagates through bind. -/
def Retention.replay (s : Retention) : List TraceRequest → Result (List (Receipt × Retention))
  | [] => ok []
  | hd :: tl => do
    let result ← hd.run s
    let rest ← Retention.replay result.2 tl
    ok (result :: rest)

theorem Retention.trace_contract (s : Retention) (requests : List TraceRequest)
    (valid : WindowInvariant s) :
    Retention.replay s requests ⦃ observations => TraceMatches s requests observations ⦄ := by
  induction requests generalizing s with
  | nil => exact (WP.spec_ok _).mpr (.nil s)
  | cons hd tl ih =>
    unfold Retention.replay
    apply WP.spec_bind (hd.run_contract s valid)
    rintro ⟨receipt, t⟩ ⟨inv, agrees⟩
    apply WP.spec_bind (ih t inv)
    intro rest tail
    exact (WP.spec_ok _).mpr (.cons inv agrees tail)

def lastState (s : Retention) : List (Receipt × Retention) → Retention
  | [] => s
  | (_, t) :: rest => lastState t rest

def acceptedCount : List (Receipt × Retention) → Nat
  | [] => 0
  | (.Ok _, _) :: rest => acceptedCount rest + 1
  | (.Err _, _) :: rest => acceptedCount rest

theorem TraceMatches.final_invariant {s requests observations}
    (trace : TraceMatches s requests observations) (initial : WindowInvariant s) :
    WindowInvariant (lastState s observations) := by
  induction trace with
  | nil => exact initial
  | cons valid _ _ ih => exact ih valid

/-- All successes are counted, including successful no-ops. Rejected calls add zero. -/
theorem TraceMatches.final_revision {s requests observations}
    (trace : TraceMatches s requests observations) :
    (lastState s observations).revision.val = s.revision.val + acceptedCount observations := by
  induction trace with
  | nil => simp [lastState, acceptedCount]
  | @cons s t receipt hd tl rest _ step _ ih =>
    dsimp only [lastState]
    rw [ih]
    cases reject : hd.rejection s <;> simp [receiptAgrees, reject] at step
    · obtain ⟨rfl, next, _⟩ := step
      simp only [next, acceptedCount]
      omega
    · obtain ⟨rfl, rfl⟩ := step
      rfl

/-- Initialization and arbitrary finite traces, including zero capacity, stale requests,
invalid operations and revision exhaustion. There are no preconditions on the trace. -/
theorem Retention.initialized_trace (capacity : U32) (requests : List TraceRequest) :
    Retention.new capacity ⦃ initialized => match initialized with
      | .Err reason => capacity = 0#u32 ∧ reason = .InvalidCapacity
      | .Ok s => capacity ≠ 0#u32 ∧ s.capacity = capacity ∧ s.revision.val = 0 ∧
        s.ids.val = [] ∧ s.selected = none ∧ WindowInvariant s ∧
        Retention.replay s requests ⦃ observations => TraceMatches s requests observations ∧
          WindowInvariant (lastState s observations) ∧
          (lastState s observations).revision.val = acceptedCount observations ⦄ ⦄ := by
  by_cases zero : capacity = 0#u32
  · subst capacity
    rw [initialize_zero]
    exact (WP.spec_ok _).mpr ⟨rfl, rfl⟩
  · obtain ⟨s, checked, cap, rev, ids, sel⟩ := initialize_positive capacity zero
    have valid : WindowInvariant s := by
      refine ⟨?_, ?_, ?_, ?_⟩
      · rw [cap]
        have nonzero : capacity.val ≠ 0 := by
          intro eq
          apply zero
          apply UScalar.eq_of_val_eq
          simpa using eq
        omega
      · simp [ids]
      · simp [ids]
      · simp [sel]
    rw [checked]
    apply (WP.spec_ok _).mpr
    refine ⟨zero, cap, rev, ids, sel, valid, ?_⟩
    apply WP.spec_mono (Retention.trace_contract s requests valid)
    intro observations agrees
    exact ⟨agrees, agrees.final_invariant valid, by simpa [rev] using agrees.final_revision⟩

end semiotic_retention
