import Registry

namespace WorkerDispatch
open WorkerRegistry

/-- Sending to a worker can synchronously call user code through structured-clone
getters. Map insertion on the private command registry has no user callbacks. -/
inductive Op | reserve | transmit

def postOrder : List Op := [.reserve, .transmit]

structure Execution where
  state : State
  cloneEntry : Option State := none

/-- Reserve inserts the preallocated deferred without rechecking capacity.
The admission check was made by the caller. Transmit admits an arbitrary finite
history of synchronous re-entry while the browser clones the payload. -/
def perform (limit ticket : Nat) (nested : List Event) (exec : Execution) : Op → Execution
  | .reserve => { exec with state := { exec.state with
                    issued := exec.state.issued + 1, pending := exec.state.pending ++ [ticket] } }
  | .transmit => { state := run limit exec.state nested, cloneEntry := some exec.state }

/-- JavaScript catches a posting error after the two-operation helper returns
control. DataCloneError returns an invalid-input receipt; other errors reject. -/
def send (limit : Nat) (s : State) (nested : List Event) (onError : Option Outcome) : Execution :=
  let exec := postOrder.foldl (perform limit s.issued nested) ⟨s, none⟩
  match onError with
  | none => exec
  | some outcome => { exec with state := step limit exec.state (.settle s.issued outcome) }

/-- The map entry already exists and counts against capacity at the first
possible authored callback, for every nested history and transport outcome. -/
theorem reserve_before_clone (limit : Nat) (s : State) (nested : List Event) (error : Option Outcome)
    (admit : WorkerPolicy.admission s.stopped s.pending.length limit = .accept) :
    let held := step limit s .admit
    (send limit s nested error).cloneEntry = some held ∧
    s.issued ∈ held.pending ∧ held.pending.length = s.pending.length + 1 := by
  cases error <;> simp only [send, postOrder, List.foldl_cons, List.foldl_nil, perform, step, admit, ↓reduceIte] <;> simp

private theorem run_append (limit : Nat) (s : State) (a b : List Event) :
    run limit s (a ++ b) = run limit (run limit s a) b := List.foldl_append

/-- Source-ordered dispatch has the effects of one admission, all synchronous
callbacks in order and, if posting threw, a conditional settlement of the
original ticket. A callback that consumed it makes the catch a no-op. -/
theorem send_refines (limit : Nat) (s : State) (nested : List Event) (error : Option Outcome)
    (admit : WorkerPolicy.admission s.stopped s.pending.length limit = .accept) :
    (send limit s nested error).state =
      run limit (step limit s .admit)
        (nested ++ (error.map fun o => Event.settle s.issued o).toList) := by
  cases error <;> simp [send, postOrder, perform, step, admit, run, List.foldl_append]

/-- While the outer command occupies the last slot, any number of nested sends
that run before a slot is freed see the full registry and leave it unchanged. -/
theorem full_during_clone (limit n : Nat) (s : State) (nested : List Event) (error : Option Outcome)
    (admit : WorkerPolicy.admission s.stopped s.pending.length limit = .accept)
    (last : s.pending.length + 1 = limit) :
    ∃ held, (send limit s nested error).cloneEntry = some held ∧
      held.pending.length = limit ∧ run limit held (List.replicate n .admit) = held := by
  let held := step limit s .admit
  have entry := reserve_before_clone limit s nested error admit
  have full : held.pending.length = limit := entry.2.2.trans last
  refine ⟨held, entry.1, full, ?_⟩
  have fixed : step limit held .admit = held := by simp [step, full]
  induction n with
  | zero => rfl
  | succ n ih => simpa only [List.replicate_succ, run, List.foldl_cons, fixed] using ih

private theorem issued_mono (limit : Nat) (s : State) (es : List Event) :
    s.issued ≤ (run limit s es).issued := by
  induction es generalizing s with
  | nil => exact Nat.le_refl _
  | cons e es ih =>
    have monotone : s.issued ≤ (step limit s e).issued := by
      cases e <;> simp only [step] <;> split <;> simp
    exact Nat.le_trans monotone (ih _)

/-- Disposal inside structured cloning settles every ticket still held. Even if
the sender subsequently throws or more callbacks run, the outer promise has
exactly one outcome and the registry remains empty and closed. -/
theorem disposed_during_post (limit : Nat) (past beforeStop afterStop future : List Event)
    (error : Option Outcome)
    (admit : let s := run limit {} past
             WorkerPolicy.admission s.stopped s.pending.length limit = .accept) :
    let s := run limit {} past
    let dead := (send limit s (beforeStop ++ .stop :: afterStop) error).state
    dead.stopped = true ∧ dead.pending = [] ∧
      (dead.completed.map Prod.fst).count s.issued = 1 ∧ run limit dead future = dead := by
  let s := run limit {} past
  let held := step limit s .admit
  let cutoff := run limit held beforeStop
  let dead := step limit cutoff .stop
  have delivered : run limit {} (past ++ .admit :: beforeStop) = cutoff := by
    rw [run_append]
    rfl
  have closed : dead.stopped = true := by
    dsimp [dead]
    cases c : cutoff.stopped <;> simp [step, c]
  have counted := closed_accounting limit (past ++ .admit :: beforeStop) []
  rw [delivered] at counted
  have fresh : s.issued < cutoff.issued := by
    have first : held.issued = s.issued + 1 := by simp [held, step, show WorkerPolicy.admission s.stopped s.pending.length limit = .accept from admit]
    have growth := issued_mono limit held beforeStop
    change s.issued < (run limit held beforeStop).issued
    omega
  have collapse : (send limit s (beforeStop ++ .stop :: afterStop) error).state = dead := by
    rw [send_refines limit s _ error admit, List.append_assoc, run_append]
    change run limit dead (afterStop ++ _) = dead
    exact stopped_absorbs _ _ closed _
  change _ ∧ _ ∧ _ ∧ _
  rw [show run limit {} past = s from rfl, collapse]
  exact ⟨closed, counted.2.1, by simpa [fresh] using counted.2.2 s.issued, stopped_absorbs _ _ closed future⟩

end WorkerDispatch
