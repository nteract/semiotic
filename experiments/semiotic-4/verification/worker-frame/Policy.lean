namespace FramePolicy

def maxRevision : Nat := 4294967295

inductive Kind | full | delta | error deriving DecidableEq, Repr
inductive Action | invalid | stale | hold | defer | fail | unexpectedDelta | requestFull | paint deriving DecidableEq, Repr

/-- First matching condition wins. The TypeScript emitter walks these same lists. -/
inductive Rules (G A : Type) where
  | result (a : A)
  | check (g : G) (a : A) (rest : Rules G A)
  | branch (g : G) (yes no : Rules G A)

def Rules.eval (test : G → Bool) : Rules G A → A
  | .result a => a
  | .check g a rest => if test g then a else rest.eval test
  | .branch g yes no => if test g then yes.eval test else no.eval test

inductive RequestGuard | inactive | paused | pending
def requestRules : Rules RequestGuard Bool :=
  .check .inactive false (.check .paused false (.check .pending false (.result true)))

def canRequestFrame (active paused pending : Bool) : Bool :=
  requestRules.eval fun | .inactive => !active | .paused => paused | .pending => pending

/-- Equality uses exact private tickets. A missing ticket never matches a reply. -/
def matchesFrame (expected : Option Nat) (received : Nat) : Bool := decide (expected = some received)

/-- At the JavaScript boundary the emitter first checks that a value represents a natural number. -/
def validRevision (revision : Nat) : Bool := decide (revision ≤ maxRevision)

inductive FullGuard | sourceValid | sameRevision
def fullRequirements : List FullGuard := [.sourceValid, .sameRevision]
def validFullFrame (sourceRevision : Nat) (sceneRevision : Option Nat) : Bool :=
  fullRequirements.all fun
    | .sourceValid => validRevision sourceRevision
    | .sameRevision => decide (sceneRevision = some sourceRevision)

inductive DeltaGuard | baseValid | targetValid | sameBase | successor
def deltaRequirements : List DeltaGuard := [.baseValid, .targetValid, .sameBase, .successor]
def followsFrame (presented base revision : Nat) : Bool :=
  deltaRequirements.all fun
    | .baseValid => validRevision base
    | .targetValid => validRevision revision
    | .sameBase => decide (base = presented)
    | .successor => decide (revision = base + 1)

def confirmingActions : List Action := [.paint, .hold, .fail]
def confirmsRevision (action : Action) : Bool := confirmingActions.contains action

inductive Retry | stop | sameMode | fullFrame

def retryRules : Rules Action Retry :=
  .check .stale .sameMode (.check .requestFull .fullFrame (.result .stop))

/-- A stale response retries in the mode originally requested. A recovery
response therefore cannot silently re-enable delta delivery. -/
def nextFrameRequest (action : Action) (fullOnly : Bool) : Option Bool :=
  match retryRules.eval (fun expected => decide (action = expected)) with
  | .stop => none
  | .sameMode => some fullOnly
  | .fullFrame => some true

inductive ReplyGuard | invalidTarget | belowMinimum | inconsistentFull | stale | paused | error | forcedDelta | wrongBase

def replyRules : Rules ReplyGuard Action :=
  .check .invalidTarget .invalid <| .check .belowMinimum .invalid <| .check .inconsistentFull .invalid <|
  .check .stale .stale <|
  .branch .forcedDelta (.check .paused .defer (.result .unexpectedDelta)) <|
  .branch .wrongBase (.check .paused .defer (.result .requestFull)) <|
  .check .paused .hold <| .check .error .fail <| .result .paint

def decideFrame (minimum committed presented : Nat) (paused fullOnly : Bool)
    (kind : Kind) (revision : Nat) (base sceneRevision : Option Nat) : Action :=
  replyRules.eval fun
    | .invalidTarget => !validRevision revision
    | .belowMinimum => decide (revision < minimum)
    | .inconsistentFull => decide (kind = .full) && !validFullFrame revision sceneRevision
    | .stale => decide (revision < committed ∨ revision < presented)
    | .paused => paused
    | .error => decide (kind = .error)
    | .forcedDelta => decide (kind = .delta) && fullOnly
    | .wrongBase => decide (kind = .delta) && !(base.any fun b => followsFrame presented b revision)

theorem nextFrameRequest_spec (action : Action) (fullOnly : Bool) :
    nextFrameRequest action fullOnly = match action with
      | .stale => some fullOnly
      | .requestFull => some true
      | _ => none := by
  cases action <;> rfl

@[simp] theorem canRequestFrame_iff (active paused pending : Bool) :
    canRequestFrame active paused pending = true ↔ active = true ∧ paused = false ∧ pending = false := by
  cases active <;> cases paused <;> cases pending <;> decide

@[simp] theorem matchesFrame_iff (expected : Option Nat) (received : Nat) :
    matchesFrame expected received = true ↔ expected = some received := by simp [matchesFrame]

@[simp] theorem validFullFrame_iff (sourceRevision : Nat) (sceneRevision : Option Nat) :
    validFullFrame sourceRevision sceneRevision = true ↔
      sourceRevision ≤ maxRevision ∧ sceneRevision = some sourceRevision := by
  simp [validFullFrame, fullRequirements, validRevision]

@[simp] theorem followsFrame_iff (presented base revision : Nat) :
    followsFrame presented base revision = true ↔
      revision ≤ maxRevision ∧ base = presented ∧ revision = base + 1 := by
  simp [followsFrame, deltaRequirements, validRevision]
  omega

/-- The public classification includes terminal decisions and their precise priority. -/
theorem reply_spec (minimum committed presented : Nat) (paused fullOnly : Bool)
    (kind : Kind) (revision : Nat) (base sceneRevision : Option Nat) :
    decideFrame minimum committed presented paused fullOnly kind revision base sceneRevision =
      (if maxRevision < revision then .invalid
       else if revision < minimum then .invalid
       else if kind = .full ∧ sceneRevision ≠ some revision then .invalid
       else if revision < committed ∨ revision < presented then .stale
       else if kind = .delta ∧ fullOnly = true then (if paused then .defer else .unexpectedDelta)
       else if kind = .delta ∧ (base.any fun b => followsFrame presented b revision) = false then
         (if paused then .defer else .requestFull)
       else if paused then .hold
       else if kind = .error then .fail
       else .paint) := by
  simp [decideFrame, replyRules, Rules.eval, validFullFrame, fullRequirements, validRevision, Nat.not_le]
  grind

/-- Admission is characterized by precise order, lineage and payload conditions. -/
theorem paint_iff (minimum committed presented : Nat) (paused fullOnly : Bool)
    (kind : Kind) (revision : Nat) (base sceneRevision : Option Nat) :
    decideFrame minimum committed presented paused fullOnly kind revision base sceneRevision = .paint ↔
      revision ≤ maxRevision ∧ minimum ≤ revision ∧ committed ≤ revision ∧ presented ≤ revision ∧
      paused = false ∧ ((kind = .full ∧ sceneRevision = some revision) ∨
        (kind = .delta ∧ fullOnly = false ∧ base = some presented ∧ revision = presented + 1)) := by
  rw [reply_spec]
  cases kind <;> cases paused <;> cases fullOnly <;> cases base <;>
    simp [followsFrame, deltaRequirements, validRevision] <;> grind

/-- A usable frame or worker-reported failure may advance the commit only after
its target clears the request minimum and both currently known revisions. -/
theorem current_target {minimum committed presented : Nat} {paused fullOnly : Bool}
    {kind : Kind} {revision : Nat} {base sceneRevision : Option Nat}
    (good : decideFrame minimum committed presented paused fullOnly kind revision base sceneRevision ≠ .invalid)
    (fresh : decideFrame minimum committed presented paused fullOnly kind revision base sceneRevision ≠ .stale) :
    revision ≤ maxRevision ∧ minimum ≤ revision ∧ committed ≤ revision ∧ presented ≤ revision := by
  rw [reply_spec] at good fresh
  grind


/-- A bad delta on the ordinary path asks for a full snapshot; if the fallback
itself returns another delta, that response fails and cannot trigger another immediate fallback. -/
theorem full_recovery {minimum committed presented revision : Nat} (base : Option Nat)
    (valid : revision ≤ maxRevision) (hmin : minimum ≤ revision)
    (hcommit : committed ≤ revision) (hshown : presented ≤ revision) :
    (decideFrame minimum committed presented false false .delta revision base none = .requestFull ↔
      (base.any fun b => followsFrame presented b revision) = false) ∧
    decideFrame minimum committed presented false true .delta revision base none = .unexpectedDelta ∧
    decideFrame minimum committed presented false true .full revision none (some revision) = .paint := by
  simp [decideFrame, replyRules, Rules.eval, validFullFrame, fullRequirements, validRevision, valid, Nat.not_lt.mpr hmin, Nat.not_lt.mpr hcommit, Nat.not_lt.mpr hshown]

@[simp] theorem confirmsRevision_iff (a : Action) :
    confirmsRevision a = true ↔ a = .paint ∨ a = .hold ∨ a = .fail := by
  cases a <;> decide

/-- Only coherent evidence can advance the source watermark, including when
paused. A mismatched patch cannot force recovery to ask for a fictitious future revision. -/
theorem confirm_iff (minimum committed presented : Nat) (paused fullOnly : Bool)
    (kind : Kind) (revision : Nat) (base sceneRevision : Option Nat) :
    confirmsRevision (decideFrame minimum committed presented paused fullOnly kind revision base sceneRevision) = true ↔
      revision ≤ maxRevision ∧ minimum ≤ revision ∧ committed ≤ revision ∧ presented ≤ revision ∧
      (kind = .error ∨ (kind = .full ∧ sceneRevision = some revision) ∨
        (kind = .delta ∧ fullOnly = false ∧ base = some presented ∧ revision = presented + 1)) := by
  rw [reply_spec]
  cases kind <;> cases paused <;> cases fullOnly <;> cases base <;>
    simp [followsFrame, deltaRequirements, validRevision] <;> grind [confirmsRevision, confirmingActions]

end FramePolicy
