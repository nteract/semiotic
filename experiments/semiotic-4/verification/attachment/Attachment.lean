import Std

namespace ChartAttachment

inductive Phase where
  | mounting | waiting | published | reporting | failed | cancelled | closed
  deriving DecidableEq, Repr

inductive Event where
  | arrive | ready | reject | notify | detach
  deriving DecidableEq, Repr

inductive Effect where
  | acquire | release | publish | clear | report | remove
  deriving DecidableEq, Repr

structure Rule where
  next : Phase
  effects : List Effect
  deriving DecidableEq, Repr

/-- Each instance owns one mount promise and its private surface. A rejected
    readiness promise releases the owner before notifying the application.
    Separating reject from notify also covers teardown re-entered during release. -/
def step (phase : Phase) (event : Event) : Rule :=
  match phase, event with
  | .mounting,  .arrive => ⟨.waiting, [.acquire]⟩
  | .mounting,  .reject => ⟨.reporting, []⟩
  | .mounting,  .detach => ⟨.cancelled, [.remove]⟩
  | .waiting,   .ready  => ⟨.published, [.publish]⟩
  | .waiting,   .reject => ⟨.reporting, [.release]⟩
  | .waiting,   .detach => ⟨.closed, [.remove, .release]⟩
  | .published, .detach => ⟨.closed, [.remove, .release, .clear]⟩
  | .reporting, .notify => ⟨.failed, [.report]⟩
  | .reporting, .detach => ⟨.closed, [.remove]⟩
  | .failed,    .detach => ⟨.closed, [.remove]⟩
  | .cancelled, .arrive => ⟨.closed, [.acquire, .release]⟩
  | .cancelled, .reject => ⟨.closed, []⟩
  | p, _ => ⟨p, []⟩

/-- Cumulative external actions for one mount, including a possible late owner. -/
structure Ledger where
  acquired : Nat := 0
  released : Nat := 0
  published : Nat := 0
  cleared : Nat := 0
  reported : Nat := 0
  removed : Nat := 0
  deriving DecidableEq, Repr

def record (l : Ledger) : Effect → Ledger
  | .acquire => { l with acquired := l.acquired + 1 }
  | .release => { l with released := l.released + 1 }
  | .publish => { l with published := l.published + 1 }
  | .clear   => { l with cleared := l.cleared + 1 }
  | .report  => { l with reported := l.reported + 1 }
  | .remove  => { l with removed := l.removed + 1 }

abbrev State := Phase × Ledger

def advance (s : State) (e : Event) : State :=
  let r := step s.1 e
  (r.next, r.effects.foldl record s.2)

def initial : State := (.mounting, {})

def run (s : State) (events : List Event) : State := events.foldl advance s

def owns : Phase → Nat
  | .waiting | .published => 1
  | _ => 0

def showing : Phase → Nat
  | .published => 1
  | _ => 0

def detached : Phase → Nat
  | .cancelled | .closed => 1
  | _ => 0

private def mayAcquire : Phase → Nat
  | .mounting | .cancelled => 1
  | _ => 0

private def mayPublish : Phase → Nat
  | .mounting | .waiting => 1
  | _ => 0

private def mayReport : Phase → Nat
  | .mounting | .waiting | .reporting => 1
  | _ => 0

def Safe (s : State) : Prop :=
  let (p, l) := s
  l.acquired = l.released + owns p ∧
  l.published = l.cleared + showing p ∧
  l.removed = detached p ∧
  l.acquired + mayAcquire p ≤ 1 ∧
  l.published + mayPublish p ≤ 1 ∧
  l.reported + mayReport p ≤ 1

theorem advance_safe (s : State) (e : Event) (h : Safe s) : Safe (advance s e) := by
  obtain ⟨p, l⟩ := s
  cases p <;> cases e <;>
    simp [Safe, advance, step, List.foldl, record, owns, showing, detached, mayAcquire, mayPublish, mayReport] at * <;>
    omega

theorem run_safe (s : State) (events : List Event) : Safe s → Safe (run s events) := by
  induction events generalizing s with
  | nil => exact id
  | cons e rest ih => exact fun h => ih (advance s e) (advance_safe s e h)

/-- For every finite history (also every finite prefix of a longer one), there
    is at most one acquisition, release, publication, clear, report and removal.
    The differences give precisely the live owner and published-handle counts. -/
theorem lifetime_accounting (events : List Event) :
    let (p, l) := run initial events
    l.acquired = l.released + owns p ∧ l.acquired ≤ 1 ∧ l.released ≤ 1 ∧
    l.published = l.cleared + showing p ∧ l.published ≤ 1 ∧ l.cleared ≤ 1 ∧
    l.removed = detached p ∧ l.removed ≤ 1 ∧ l.reported ≤ 1 := by
  have h := run_safe initial events (by simp [Safe, initial, owns, showing, detached, mayAcquire, mayPublish, mayReport])
  generalize eq : run initial events = endState at h ⊢
  obtain ⟨p,l⟩ := endState
  cases p <;> simp [Safe, owns, showing, detached, mayAcquire, mayPublish, mayReport] at * <;> omega

/-- Only an accepted owner whose readiness event has arrived can publish a handle.
    Only a pending failure can notify the application. -/
theorem notification_gates (p : Phase) (e : Event) :
    (.publish ∈ (step p e).effects ↔ p = .waiting ∧ e = .ready) ∧
    (.report ∈ (step p e).effects ↔ p = .reporting ∧ e = .notify) := by
  cases p <;> cases e <;> decide

private theorem after_detach (s : State) : detached (advance s .detach).1 = 1 := by
  obtain ⟨p,l⟩ := s
  cases p <;> rfl

private theorem quiet (s : State) (es : List Event) (h : detached s.1 = 1) :
    let (p,l) := run s es
    detached p = 1 ∧ l.published = s.2.published ∧ l.cleared = s.2.cleared ∧
      l.reported = s.2.reported ∧ l.removed = s.2.removed := by
  induction es generalizing s with
  | nil => exact ⟨h,rfl,rfl,rfl,rfl⟩
  | cons e es ih =>
    obtain ⟨p,l⟩ := s
    cases p <;> cases e <;> simp [detached] at h <;>
      exact ih _ rfl

/-- A cancelled generation cannot publish, clear a newer handle, report an error,
    or remove a second surface, however late its other events arrive. -/
theorem detach_quarantines (s : State) (future : List Event) :
    let dead := advance s .detach
    let (p,l) := run dead future
    detached p = 1 ∧ l.published = dead.2.published ∧ l.cleared = dead.2.cleared ∧
      l.reported = dead.2.reported ∧ l.removed = dead.2.removed :=
  quiet _ _ (after_detach s)

theorem detach_idempotent (s : State) :
    advance (advance s .detach) .detach = advance s .detach := by
  obtain ⟨p,l⟩ := s
  cases p <;> rfl

/-- The asynchronous owner is released in either ordering of arrival and
    teardown; no second teardown or later ready notification is needed. -/
theorem cancelled_arrival (l : Ledger) :
    run (.mounting,l) [.detach,.arrive] = run (.mounting,l) [.arrive,.detach] ∧
    run (.mounting,l) [.detach,.arrive] =
      (.closed, {l with acquired := l.acquired + 1, released := l.released + 1, removed := l.removed + 1}) :=
  ⟨rfl,rfl⟩

theorem ready_and_failure_exclusive (events : List Event) :
    (run initial events).2.published + (run initial events).2.reported ≤ 1 := by
  let remaining : Phase → Nat := fun p =>
    match p with | .mounting | .waiting | .reporting => 1 | _ => 0
  let valid : State → Prop := fun (p,l) => l.published + l.reported + remaining p ≤ 1
  have one (s : State) (e : Event) (h : valid s) : valid (advance s e) := by
    obtain ⟨p,l⟩ := s
    cases p <;> cases e <;> simp [valid, remaining, advance, step, record] at * <;> omega
  have all (s : State) (es : List Event) (h : valid s) : valid (run s es) := by
    induction es generalizing s with
    | nil => exact h
    | cons e es ih => exact ih _ (one s e h)
  have h := all initial events (by simp [initial, valid, remaining])
  generalize eq : run initial events = endState at h ⊢
  obtain ⟨p,l⟩ := endState
  change l.published + l.reported + remaining p ≤ 1 at h
  change l.published + l.reported ≤ 1
  omega

/-- Interleaving two private mount owners has the same result as delivering
    each its own events in order. The DOM binding gives each mount a private
    surface, owner slot and transition state. -/
def deliver (s : State × State) : Sum Event Event → State × State
  | .inl e => (advance s.1 e, s.2)
  | .inr e => (s.1, advance s.2 e)

theorem independent_attachments (a b : State) (schedule : List (Sum Event Event)) :
    schedule.foldl deliver (a,b) =
      (run a (schedule.filterMap Sum.getLeft?), run b (schedule.filterMap Sum.getRight?)) := by
  induction schedule generalizing a b with
  | nil => rfl
  | cons e rest ih =>
    cases e with
    | inl e => exact ih _ _
    | inr e => exact ih _ _

end ChartAttachment
