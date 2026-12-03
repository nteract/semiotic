import Std
import Policy

namespace WorkerRegistry

inductive Outcome | resolve | reject deriving DecidableEq

/-- Tickets name individual deferred promises. A fresh ordinal models the identity
of each admission, even when two waiters request the same displayed revision.
The issued counter and completion history are proof observations. -/
structure State where
  stopped : Bool := false
  issued : Nat := 0
  pending : List Nat := []
  completed : List (Nat × Outcome) := []

inductive Event where
  | admit
  | settle (ticket : Nat) (outcome : Outcome)
  | present (revisionOf : Nat → Nat) (shown failed : Option Nat)
  | stop

def decision (revisionOf : Nat → Nat) (shown failed : Option Nat) (ticket : Nat) : Option Outcome :=
  match WorkerPolicy.presentationProgress (revisionOf ticket) shown failed with
  | .presented => some .resolve
  | .failed => some .reject
  | .wait => none

def waiting (f : Nat → Option Outcome) (ts : List Nat) := ts.filter fun t => (f t).isNone
def effects (f : Nat → Option Outcome) (ts : List Nat) :=
  ts.filterMap fun t => (f t).map fun outcome => (t, outcome)

def step (limit : Nat) (s : State) : Event → State
  | .admit =>
    if WorkerPolicy.admission s.stopped s.pending.length limit = .accept then
      { s with issued := s.issued + 1, pending := s.pending ++ [s.issued] }
    else s
  | .settle ticket outcome =>
    if WorkerPolicy.consume s.stopped (s.pending.contains ticket) then
      { s with pending := s.pending.erase ticket, completed := s.completed ++ [(ticket, outcome)] }
    else s
  | .present revisionOf shown failed =>
    if s.stopped then s else
      let f := decision revisionOf shown failed
      { s with pending := waiting f s.pending, completed := s.completed ++ effects f s.pending }
  | .stop =>
    if s.stopped then s else
      { s with stopped := true, pending := [],
               completed := s.completed ++ s.pending.map (fun t => (t, .reject)) }

def run (limit : Nat) (s : State) (events : List Event) : State := events.foldl (step limit) s

def Safe (limit : Nat) (s : State) : Prop :=
  s.pending.length ≤ limit ∧ (s.stopped = true → s.pending = []) ∧
  ∀ t, s.pending.count t + (s.completed.map Prod.fst).count t = if t < s.issued then 1 else 0

private theorem sweep_counts (f : Nat → Option Outcome) (ts : List Nat) (t : Nat) :
    (waiting f ts).count t + ((effects f ts).map Prod.fst).count t = ts.count t := by
  induction ts with
  | nil => rfl
  | cons a rest ih =>
    by_cases eq : a = t
    · subst a
      cases h : f t <;> simp [waiting, effects, h] at * <;> omega
    · cases h : f a <;> simp [waiting, effects, h, eq] at * <;> omega

private theorem step_safe (limit : Nat) (s : State) (e : Event) (safe : Safe limit s) :
    Safe limit (step limit s e) := by
  obtain ⟨bound, closed, counts⟩ := safe
  cases e with
  | admit =>
    simp only [step, WorkerPolicy.admission_accept_iff]
    split
    next h =>
      refine ⟨by simp; omega, by simp [h.1], ?_⟩
      intro t
      have prev := counts t
      by_cases eq : t = s.issued
      · subst t
        simp [List.count_append] at prev ⊢
        omega
      · have lt : (t < s.issued + 1) ↔ t < s.issued := by omega
        simpa [List.count_append, lt, Ne.symm eq] using prev
    next => exact ⟨bound, closed, counts⟩
  | settle ticket outcome =>
    simp only [step, WorkerPolicy.consume_iff, List.contains_iff_mem]
    split
    next h =>
      refine ⟨Nat.le_trans (List.length_erase_le ..) bound, by simp [h.1], ?_⟩
      intro t
      have prev := counts t
      by_cases eq : t = ticket
      · subst t
        have positive := List.count_pos_iff.mpr h.2
        simp [List.map_append, List.count_append, List.count_erase_self]
        omega
      · simp [List.count_erase_of_ne eq, List.count_append, Ne.symm eq, prev]
    next => exact ⟨bound, closed, counts⟩
  | present revisionOf shown failed =>
    simp only [step]
    split
    next => exact ⟨bound, closed, counts⟩
    next h =>
      refine ⟨Nat.le_trans (List.length_filter_le ..) bound, by simp_all, ?_⟩
      intro t
      have prev := counts t
      have splitCounts := sweep_counts (decision revisionOf shown failed) s.pending t
      simp only [List.map_append, List.count_append]
      omega
  | stop =>
    simp only [step]
    split
    next => exact ⟨bound, closed, counts⟩
    next =>
      refine ⟨by simp, by simp, ?_⟩
      intro t
      simpa [List.map_map, Function.comp_def, Nat.add_comm] using counts t

/-- For arbitrary histories, each registry remains bounded. Every admitted ticket
is held or has emitted one outcome, while unissued tickets have neither. -/
theorem lifetime_accounting (limit : Nat) (events : List Event) :
    Safe limit (run limit {} events) := by
  have preserve (s : State) (h : Safe limit s) : Safe limit (run limit s events) := by
    induction events generalizing s with
    | nil => exact h
    | cons e es ih => exact ih _ (step_safe _ _ _ h)
  exact preserve {} (by simp [Safe])

theorem at_most_one_settlement (limit ticket : Nat) (events : List Event) :
    (((run limit {} events).completed.map Prod.fst).count ticket) ≤ 1 := by
  have h := (lifetime_accounting limit events).2.2 ticket
  split at h <;> omega

/-- An actual reply, clone failure or other terminal signal settles the registered
promise. A duplicate or late reply produces no additional effect. -/
theorem settle_once (limit ticket : Nat) (s : State) (outcome again : Outcome)
    (open_ : s.stopped = false) (held : ticket ∈ s.pending) (unique : s.pending.Nodup) :
    let next := step limit s (.settle ticket outcome)
    next.pending = s.pending.erase ticket ∧ next.completed = s.completed ++ [(ticket,outcome)] ∧
    step limit next (.settle ticket again) = next := by
  have absent : ticket ∉ s.pending.erase ticket := unique.not_mem_erase
  simp [step, open_, held, absent]

/-- Every outstanding promise receives a rejection on teardown in iteration
order. This includes a command sent before the worker reports readiness. -/
theorem stop_drains (limit : Nat) (s : State) (open_ : s.stopped = false) :
    let dead := step limit s .stop
    dead.stopped = true ∧ dead.pending = [] ∧
    dead.completed = s.completed ++ s.pending.map (fun t => (t,.reject)) := by
  simp [step, open_]

/-- Stopping is permanent under any sequence of late replies, new requests,
presentation progress or repeated stops. -/
theorem stopped_absorbs (limit : Nat) (s : State) (dead : s.stopped = true) (events : List Event) :
    run limit s events = s := by
  induction events with
  | nil => rfl
  | cons e es ih =>
    have fixed : step limit s e = s := by cases e <;> simp [step, dead]
    simpa [run, List.foldl_cons, fixed] using ih

/-- A completed presentation sweep visits the current waiters. Every eligible
ticket settles with its selected outcome and all later tickets remain pending. -/
theorem presentation_sweep (limit : Nat) (s : State) (open_ : s.stopped = false)
    (revisionOf : Nat → Nat) (shown failed : Option Nat) :
    let f := decision revisionOf shown failed
    let next := step limit s (.present revisionOf shown failed)
    (∀ t, t ∈ next.pending ↔ t ∈ s.pending ∧ f t = none) ∧
    (∀ t o, (t,o) ∈ effects f s.pending ↔ t ∈ s.pending ∧ f t = some o) ∧
    next.completed = s.completed ++ effects f s.pending := by
  simp only [step, open_, Bool.false_eq_true, ↓reduceIte]
  refine ⟨fun t => by simp [waiting], ?_, trivial⟩
  intro t o
  simp only [effects, List.mem_filterMap, Option.map_eq_some_iff]
  constructor
  · rintro ⟨k, member, outcome, choice, eq⟩
    cases eq
    exact ⟨member, choice⟩
  · rintro ⟨member, choice⟩
    exact ⟨t, member, o, choice, rfl⟩

/-- One iteration of the browser waiter loop, conditional on the iterator
returning this ticket. Choosing no outcome leaves it registered. -/
def visit (limit : Nat) (f : Nat → Option Outcome) (s : State) (t : Nat) : State :=
  match f t with
  | none => s
  | some o => step limit s (.settle t o)

private theorem walk (limit issued : Nat) (f : Nat → Option Outcome)
    (todo kept : List Nat) (done : List (Nat × Outcome)) (ineligible : ∀ t ∈ kept, f t = none) :
    todo.foldl (visit limit f) ⟨false, issued, kept ++ todo, done⟩ =
      ⟨false, issued, kept ++ waiting f todo, done ++ effects f todo⟩ := by
  induction todo generalizing kept done with
  | nil => simp [effects, waiting]
  | cons t rest ih =>
    cases ht : f t with
    | none =>
      have h : ∀ k ∈ kept ++ [t], f k = none := by
        intro k mem
        rcases List.mem_append.mp mem with left | right
        · exact ineligible k left
        · simpa only [List.mem_singleton.mp right] using ht
      simpa [visit, effects, waiting, ht, List.append_assoc] using ih (kept ++ [t]) done h
    | some o =>
      have absent : t ∉ kept := fun mem => by simpa [ht] using ineligible t mem
      simpa [visit, step, effects, waiting, ht, List.erase_append_right _ absent, List.append_assoc]
        using ih kept (done ++ [(t,o)]) ineligible

/-- Visiting each current waiter in iteration order and consuming it before
settling its promise implements the bulk sweep, including its effect order. -/
theorem waiter_iteration (limit : Nat) (s : State) (open_ : s.stopped = false)
    (revisionOf : Nat → Nat) (shown failed : Option Nat) :
    s.pending.foldl (visit limit (decision revisionOf shown failed)) s =
      step limit s (.present revisionOf shown failed) := by
  obtain ⟨stopped, issued, pending, completed⟩ := s
  cases open_
  simpa only [step, Bool.false_eq_true, ↓reduceIte, List.nil_append] using
    walk limit issued (decision revisionOf shown failed) pending [] completed (by simp)

/-- At any point in a real history, one stop completes every admitted ticket
exactly once. The effect ledger then stays fixed however the trace continues. -/
theorem closed_accounting (limit : Nat) (past future : List Event) :
    let s := run limit {} past
    let dead := step limit s .stop
    run limit dead future = dead ∧ dead.pending = [] ∧
      (∀ t, (dead.completed.map Prod.fst).count t = if t < s.issued then 1 else 0) := by
  let s := run limit {} past
  have h : Safe limit s := lifetime_accounting limit past
  have hd : Safe limit (step limit s .stop) := step_safe _ _ _ h
  have stopped : (step limit s .stop).stopped = true := by cases hs : s.stopped <;> simp [step, hs]
  have issued : (step limit s .stop).issued = s.issued := by cases hs : s.stopped <;> simp [step, hs]
  have empty := hd.2.1 stopped
  refine ⟨stopped_absorbs _ _ stopped _, empty, fun t => ?_⟩
  simpa only [empty, issued, List.count_nil, Nat.zero_add] using hd.2.2 t

/-- One owner has two independent registries. Stop drains them in the same turn. -/
inductive HostEvent where
  | command (e : Event)
  | waiter (e : Event)
  | stop

def deliver (limit : Nat) (owner : State × State) : HostEvent → State × State
  | .command e => (step limit owner.1 e, owner.2)
  | .waiter e => (owner.1, step limit owner.2 e)
  | .stop => (step limit owner.1 .stop, step limit owner.2 .stop)

/-- The command and presentation limits are independent under any interleaving.
One owner can retain at most 64 command promises and 64 presentation promises. -/
theorem two_registry_bound (events : List HostEvent) :
    let owner := events.foldl (deliver WorkerPolicy.maxPending) (({}, {}) : State × State)
    owner.1.pending.length ≤ 64 ∧ owner.2.pending.length ≤ 64 ∧
      owner.1.pending.length + owner.2.pending.length ≤ 128 := by
  let cap := WorkerPolicy.maxPending
  have preserve (a b : State) (ha : Safe cap a) (hb : Safe cap b) :
      let owner := events.foldl (deliver cap) (a,b)
      Safe cap owner.1 ∧ Safe cap owner.2 := by
    induction events generalizing a b with
    | nil => exact ⟨ha, hb⟩
    | cons e es ih =>
      cases e with
      | command _ => exact ih _ _ (step_safe _ _ _ ha) hb
      | waiter _ => exact ih _ _ ha (step_safe _ _ _ hb)
      | stop => exact ih _ _ (step_safe _ _ _ ha) (step_safe _ _ _ hb)
  have ⟨a,b⟩ := preserve {} {} (by simp [Safe]) (by simp [Safe])
  exact ⟨a.1, b.1, Nat.add_le_add a.1 b.1⟩

end WorkerRegistry
