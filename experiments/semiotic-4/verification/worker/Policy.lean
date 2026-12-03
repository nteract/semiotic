namespace WorkerPolicy

def maxPending : Nat := 64
def maxRevision : Nat := 4294967295

/-- JavaScript inputs outside the natural numbers are represented as none. -/
structure Facts where
  stopped : Bool := false
  pending : Bool := false
  size : Nat := 0
  limit : Nat := maxPending
  requested : Option Nat := none
  presented : Option Nat := none
  failed : Option Nat := none

def reached (requested threshold : Option Nat) : Bool :=
  match requested, threshold with
  | some r, some t => decide (r ≤ t)
  | _, _ => false

inductive Guard | stopped | pending | full | invalid | presented | failed

def Guard.test (f : Facts) : Guard → Bool
  | .stopped => f.stopped
  | .pending => f.pending
  | .full => decide (f.limit ≤ f.size)
  | .invalid => !(f.requested.any fun n => decide (n ≤ maxRevision))
  | .presented => reached f.requested f.presented
  | .failed => reached f.requested f.failed

/-- The browser emitter walks these same first-match rules. -/
inductive Rules (α : Type) where
  | result : α → Rules α
  | check : Guard → α → Rules α → Rules α

def Rules.eval (f : Facts) : Rules α → α
  | .result v => v
  | .check g v fallback => if g.test f then v else fallback.eval f

inductive Admission | closed | full | accept deriving DecidableEq
inductive Progress | presented | failed | wait deriving DecidableEq
inductive Presentation | closed | invalid | presented | failed | full | wait deriving DecidableEq

def admissionRules : Rules Admission := .check .stopped .closed (.check .full .full (.result .accept))
def consumeRules : Rules Bool := .check .stopped false (.check .pending true (.result false))

def progressRules (presented failed : α) (fallback : Rules α) : Rules α :=
  .check .presented presented (.check .failed failed fallback)

def presentationRules : Rules Presentation :=
  .check .stopped .closed (.check .invalid .invalid (progressRules .presented .failed (.check .full .full (.result .wait))))

def admission (stopped : Bool) (size limit : Nat) : Admission :=
  admissionRules.eval { stopped, size, limit }

def consume (stopped pending : Bool) : Bool :=
  consumeRules.eval { stopped, pending }

def presentationProgress (requested : Nat) (presented failed : Option Nat) : Progress :=
  (progressRules .presented .failed (.result .wait)).eval { requested := some requested, presented, failed }

def presentation (stopped : Bool) (requested presented failed : Option Nat) (size limit : Nat) : Presentation :=
  presentationRules.eval { stopped, requested, presented, failed, size, limit }

@[simp] theorem admission_accept_iff (stopped : Bool) (size limit : Nat) :
    admission stopped size limit = .accept ↔ stopped = false ∧ size < limit := by
  cases stopped <;> by_cases h : limit ≤ size <;> simp [admission, admissionRules, Rules.eval, Guard.test, h] <;> omega

@[simp] theorem consume_iff (stopped pending : Bool) :
    consume stopped pending = true ↔ stopped = false ∧ pending = true := by
  cases stopped <;> cases pending <;> decide

/-- A previously failed threshold is superseded once a displayed frame reaches the request. -/
theorem presentation_recovery (r shown : Nat) (h : r ≤ shown) (failed : Option Nat) :
    presentationProgress r (some shown) failed = .presented := by
  simp [presentationProgress, progressRules, Rules.eval, Guard.test, reached, h]

/-- Specify each action exactly, including overlaps, initialization and queue limits. -/
theorem presentation_spec (closed : Bool) (r shown failed : Option Nat) (size limit : Nat) :
    presentation closed r shown failed size limit =
      (if closed then .closed
       else if !(r.any fun n => decide (n ≤ maxRevision)) then .invalid
       else if reached r shown then .presented
       else if reached r failed then .failed
       else if limit ≤ size then .full
       else .wait) := by
  simp only [presentation, presentationRules, progressRules, Rules.eval, Guard.test, decide_eq_true_eq]

theorem progress_exact (r : Nat) (shown failed : Option Nat) :
    (presentationProgress r shown failed = .presented ↔ ∃ t, shown = some t ∧ r ≤ t) ∧
    (presentationProgress r shown failed = .failed ↔
      (∀ t, shown = some t → t < r) ∧ ∃ t, failed = some t ∧ r ≤ t) ∧
    (presentationProgress r shown failed = .wait ↔
      (∀ t, shown = some t → t < r) ∧ (∀ t, failed = some t → t < r)) := by
  cases shown with
  | none =>
    cases failed with
    | none => simp [presentationProgress, progressRules, Rules.eval, Guard.test, reached]
    | some f =>
      by_cases hf : r ≤ f <;> simp [presentationProgress, progressRules, Rules.eval, Guard.test, reached, hf] <;> omega
  | some s =>
    cases failed with
    | none =>
      by_cases hs : r ≤ s <;> simp [presentationProgress, progressRules, Rules.eval, Guard.test, reached, hs] <;> omega
    | some f =>
      by_cases hs : r ≤ s <;> by_cases hf : r ≤ f <;>
        simp [presentationProgress, progressRules, Rules.eval, Guard.test, reached, hs, hf] <;> omega

end WorkerPolicy
