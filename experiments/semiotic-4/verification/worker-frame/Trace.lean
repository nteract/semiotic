import Std
import Policy

namespace FrameTrace
open FramePolicy

/-- The payload is the published semantic scene. Different scenes can carry the same revision. -/
structure Scene (α : Type) where
  revision : Nat
  payload : α

structure Ticket where
  id : Nat
  minimum : Nat
  base : Nat
  fullOnly : Bool
  deriving DecidableEq

/-- Start immediately after publication of the initial ready scene. -/
structure State (α : Type) where
  committed : Nat
  shown : Scene α
  serial : Nat := 0
  pending : Option Ticket := none
  paused : Bool := false
  closed : Bool := false

def initial (scene : Scene α) : State α := { committed := scene.revision, shown := scene }

inductive Content (α : Type)
  | full (sceneRevision : Nat) (payload : α)
  | delta (base : Nat) (apply : α → α)
  | error

def Content.kind : Content α → Kind
  | .full .. => .full | .delta .. => .delta | .error => .error

def Content.base : Content α → Option Nat
  | .delta b _ => some b | _ => none

def Content.sceneRevision : Content α → Option Nat
  | .full v _ => some v | _ => none

def Content.applyTo (content : Content α) (prior : α) : α :=
  match content with
  | .full _ body => body
  | .delta _ apply => apply prior
  | .error => prior

structure Reply (α : Type) where
  id : Nat
  revision : Nat
  content : Content α
  /-- Whether the renderer actually published the admitted candidate. -/
  published : Bool

def classify (s : State α) (t : Ticket) (p : Reply α) :=
  decideFrame t.minimum s.committed s.shown.revision s.paused t.fullOnly
    p.content.kind p.revision p.content.base p.content.sceneRevision

def schedule (s : State α) (fullOnly : Bool) : State α :=
  if canRequestFrame (!s.closed) s.paused s.pending.isSome then
    { s with serial := s.serial + 1,
             pending := some ⟨s.serial + 1, s.committed, s.shown.revision, fullOnly⟩ }
  else s

def accept (s : State α) (t : Ticket) (p : Reply α) : State α :=
  let act := classify s t p
  let committed := if confirmsRevision act then p.revision else s.committed
  let released := { s with committed, pending := none }
  match nextFrameRequest act t.fullOnly with
  | some force => schedule released force
  | none =>
    if act = .paint then
      { released with shown := if p.published then ⟨p.revision, p.content.applyTo s.shown.payload⟩ else s.shown }
    else released

def receive (s : State α) (p : Reply α) : State α :=
  match s.pending with
  | some t => if matchesFrame (some t.id) p.id then accept s t p else s
  | none => s

inductive Event (α : Type)
  | commit (revision : Nat)
  /-- Command tickets share the worker's serial with frame tickets. -/
  | allocateCommand
  | pause
  | resume
  | reply (p : Reply α)
  | stop

def step (s : State α) (e : Event α) : State α :=
  if s.closed then s else
    match e with
    | .commit revision =>
      if validRevision revision = true ∧ s.committed < revision then schedule { s with committed := revision } false else s
    | .allocateCommand => { s with serial := s.serial + 1 }
    | .pause => { s with paused := true }
    | .resume => schedule { s with paused := false } false
    | .reply p => receive s p
    | .stop => { s with closed := true, pending := none }

def run (s : State α) (events : List (Event α)) := events.foldl step s

/-- A live ticket remembers exactly the still-visible base. Its minimum and id
are snapshots of monotone counters taken when it was sent. -/
structure Coherent (s : State α) : Prop where
  ordered : s.shown.revision ≤ s.committed
  ticket : ∀ t, s.pending = some t →
    s.closed = false ∧ t.base = s.shown.revision ∧ t.minimum ≤ s.committed ∧ t.id ≤ s.serial

private theorem schedule_preserves (s : State α) (force : Bool) (ok : Coherent s) :
    Coherent (schedule s force) := by
  unfold schedule
  split
  next h =>
    simp only [canRequestFrame_iff, Bool.not_eq_true'] at h
    exact ⟨ok.ordered, fun t eq => by cases eq; exact ⟨h.1, rfl, Nat.le_refl _, Nat.le_refl _⟩⟩
  next => exact ok

private theorem schedule_observations (s : State α) (force : Bool) :
    (schedule s force).shown = s.shown ∧ (schedule s force).committed = s.committed ∧
    s.serial ≤ (schedule s force).serial := by
  unfold schedule
  split <;> simp

private theorem accept_safe (s : State α) (t : Ticket) (p : Reply α) (ok : Coherent s) :
    Coherent (accept s t p) ∧ s.shown.revision ≤ (accept s t p).shown.revision ∧
    s.committed ≤ (accept s t p).committed := by
  have safe : Coherent ({s with pending := none}) := ⟨ok.ordered, by simp⟩
  unfold accept
  cases h : classify s t p <;> simp only [nextFrameRequest_spec]
  case invalid | defer | unexpectedDelta =>
    exact ⟨safe, Nat.le_refl _, Nat.le_refl _⟩
  case stale | requestFull =>
    refine ⟨schedule_preserves _ _ safe, ?_, ?_⟩
    · rw [(schedule_observations ..).1]; exact Nat.le_refl _
    · rw [(schedule_observations ..).2.1]; exact Nat.le_refl _
  case hold | fail =>
    have ni : classify s t p ≠ .invalid := by simp [h]
    have ns : classify s t p ≠ .stale := by simp [h]
    have fresh := current_target ni ns
    exact ⟨⟨fresh.2.2.2, by simp⟩, Nat.le_refl _, fresh.2.2.1⟩
  case paint =>
    have clear := (paint_iff ..).mp h
    cases hp : p.published <;> simp only [confirmsRevision, ↓reduceIte, Bool.false_eq_true]
    · exact ⟨⟨clear.2.2.2.1, by simp⟩, Nat.le_refl _, clear.2.2.1⟩
    · exact ⟨⟨Nat.le_refl _, by simp⟩, clear.2.2.2.1, clear.2.2.1⟩

private theorem step_safe (s : State α) (e : Event α) (ok : Coherent s) :
    Coherent (step s e) ∧ s.shown.revision ≤ (step s e).shown.revision ∧
    s.committed ≤ (step s e).committed := by
  have still : Coherent s ∧ s.shown.revision ≤ s.shown.revision ∧ s.committed ≤ s.committed :=
    ⟨ok, Nat.le_refl _, Nat.le_refl _⟩
  unfold step
  split
  next => exact still
  next live =>
    cases e <;> dsimp only
    case commit r =>
      split
      next advance =>
        have upd : Coherent ({s with committed := r}) :=
          ⟨Nat.le_trans ok.ordered (Nat.le_of_lt advance.2), fun t h => by
            obtain ⟨l,b,m,i⟩ := ok.ticket t h
            exact ⟨l,b,Nat.le_trans m (Nat.le_of_lt advance.2),i⟩⟩
        refine ⟨schedule_preserves _ _ upd, ?_, ?_⟩
        · rw [(schedule_observations ..).1]; exact Nat.le_refl _
        · rw [(schedule_observations ..).2.1]; exact Nat.le_of_lt advance.2
      next => exact still
    case allocateCommand =>
      exact ⟨⟨ok.ordered, fun t h => by
                obtain ⟨l,b,m,i⟩ := ok.ticket t h
                exact ⟨l,b,m,Nat.le_succ_of_le i⟩⟩, Nat.le_refl _, Nat.le_refl _⟩
    case pause => exact ⟨⟨ok.ordered, ok.ticket⟩, Nat.le_refl _, Nat.le_refl _⟩
    case resume =>
      refine ⟨schedule_preserves _ _ ⟨ok.ordered, ok.ticket⟩, ?_, ?_⟩
      · rw [(schedule_observations ..).1]; exact Nat.le_refl _
      · rw [(schedule_observations ..).2.1]; exact Nat.le_refl _
    case reply p =>
      unfold receive
      split
      next t _ => split
                  next => exact accept_safe s t p ok
                  next => exact still
      next => exact still
    case stop => exact ⟨⟨ok.ordered, by simp⟩, Nat.le_refl _, Nat.le_refl _⟩

/-- For any finite history the displayed revision stays within the committed
revision, a live request still names the exact displayed base, and extending
any prefix of the history can only advance either revision. -/
theorem history_order (start : Scene α) (past future : List (Event α)) :
    let s := run (initial start) past
    let later := run s future
    Coherent s ∧ Coherent later ∧ s.shown.revision ≤ later.shown.revision ∧ s.committed ≤ later.committed := by
  have extend (s : State α) (ok : Coherent s) (events : List (Event α)) :
      Coherent (run s events) ∧ s.shown.revision ≤ (run s events).shown.revision ∧
      s.committed ≤ (run s events).committed := by
    induction events generalizing s with
    | nil => exact ⟨ok, Nat.le_refl _, Nat.le_refl _⟩
    | cons e es ih =>
      obtain ⟨next,shown,commit⟩ := step_safe s e ok
      obtain ⟨last,shown',commit'⟩ := ih (step s e) next
      exact ⟨last,Nat.le_trans shown shown',Nat.le_trans commit commit'⟩
  have ok := (extend (initial start) ⟨Nat.le_refl _, by simp [initial]⟩ past).1
  exact ⟨ok, extend _ ok future⟩


private theorem rejected_keeps_scene (s : State α) (t : Ticket) (p : Reply α)
    (no : classify s t p ≠ .paint ∨ p.published = false) : (accept s t p).shown = s.shown := by
  unfold accept
  cases h : classify s t p <;> simp only [nextFrameRequest_spec]
  all_goals first | rfl | exact (schedule_observations ..).1 | simp_all

/-- A change of semantic scene requires the live owner, the exact outstanding
request, an eligible revision and publication by the renderer. The new payload
is the full scene or the delta applied to the last visible payload. -/
theorem publication_requires (s : State α) (p : Reply α)
    (changed : (step s (.reply p)).shown ≠ s.shown) :
    s.closed = false ∧ ∃ t, s.pending = some t ∧ t.id = p.id ∧
      classify s t p = .paint ∧ p.published = true ∧
      (step s (.reply p)).shown = ⟨p.revision, p.content.applyTo s.shown.payload⟩ := by
  cases live : s.closed
  · refine ⟨rfl, ?_⟩
    cases ticket : s.pending with
    | none => simp [step, receive, live, ticket] at changed
    | some t =>
      by_cases id : t.id = p.id
      · have act : step s (.reply p) = accept s t p := by simp [step, receive, live, ticket, id]
        rw [act] at changed ⊢
        have eligible : classify s t p = .paint := by
          by_cases no : classify s t p = .paint
          · exact no
          · exact False.elim (changed (rejected_keeps_scene _ _ _ (Or.inl no)))
        have published : p.published = true := by
          cases h : p.published
          · exact False.elim (changed (rejected_keeps_scene _ _ _ (Or.inr h)))
          · rfl
        exact ⟨t,rfl,id,eligible,published,by simp [accept, eligible, published, nextFrameRequest_spec]⟩
      · simp [step, receive, live, ticket, id] at changed
  · simp [step, live] at changed

/-- For a delta to change any payload, its base must be the visible revision
whose payload it extends. The fresh output must be its immediate successor. -/
theorem delta_lineage (s : State α) (id target base : Nat) (apply : α → α) (published : Bool)
    (changed : (step s (.reply ⟨id,target,.delta base apply,published⟩)).shown ≠ s.shown) :
    base = s.shown.revision ∧ target = base + 1 ∧
    (step s (.reply ⟨id,target,.delta base apply,published⟩)).shown = ⟨target,apply s.shown.payload⟩ := by
  obtain ⟨_,_,_,_,ok,_,out⟩ := publication_requires _ _ changed
  have admission := (paint_iff ..).mp ok
  simp [Content.kind, Content.base, Content.sceneRevision] at admission
  exact ⟨admission.2.2.2.2.2.2.1, by grind, out⟩

/-- This id can never belong to a new request, including after intervening commands. -/
def Retired (s : State α) (id : Nat) : Prop :=
  id ≤ s.serial ∧ ∀ t, s.pending = some t → id < t.id

private theorem schedule_retired (s : State α) (force : Bool) (id : Nat) (old : Retired s id) :
    Retired (schedule s force) id := by
  unfold schedule
  split
  next =>
    refine ⟨Nat.le_succ_of_le old.1, fun t eq => ?_⟩
    cases eq
    exact Nat.lt_succ_of_le old.1
  next => exact old

private theorem released_retired (s : State α) (t : Ticket) (p : Reply α) (id : Nat) (le : id ≤ s.serial) :
    Retired (accept s t p) id := by
  unfold accept
  cases h : classify s t p <;> simp only [nextFrameRequest_spec]
  all_goals first | apply schedule_retired <;> exact ⟨le,by simp⟩ | exact ⟨le,by simp⟩

private theorem step_retired (s : State α) (id : Nat) (e : Event α) (old : Retired s id) :
    Retired (step s e) id := by
  unfold step
  split
  next => exact old
  next =>
    cases e <;> dsimp only
    case commit r => split <;> first | exact schedule_retired _ _ _ old | exact old
    case resume => exact schedule_retired _ _ _ old
    case allocateCommand => exact ⟨Nat.le_succ_of_le old.1, old.2⟩
    case pause => exact old
    case stop => exact ⟨old.1, by simp⟩
    case reply p =>
      unfold receive
      split
      next t _ => split <;> first | exact released_retired _ _ _ _ old.1 | exact old
      next => exact old

/-- Once a matching reply has consumed its ticket, any later reply with that
id leaves the entire owner unchanged, even if newer requests are outstanding. -/
theorem duplicate_quarantined (s : State α) (t : Ticket) (p later : Reply α) (future : List (Event α))
    (well : Coherent s) (held : s.pending = some t) (sameId : t.id = p.id) (same : later.id = p.id) :
    let next := run (step s (.reply p)) future
    step next (.reply later) = next := by
  obtain ⟨live,_,_,le⟩ := well.ticket t held
  have consumed : step s (.reply p) = accept s t p := by simp [step, receive, live, held, sameId]
  have start := released_retired s t p p.id (sameId ▸ le)
  have extend (state : State α) (old : Retired state p.id) :
      Retired (run state future) p.id := by
    induction future generalizing state with
    | nil => exact old
    | cons e es ih => exact ih _ (step_retired _ _ _ old)
  dsimp only
  rw [consumed]
  let next := run (accept s t p) future
  have dead : Retired next p.id := extend _ start
  change step next (.reply later) = next
  cases closed : next.closed
  · cases slot : next.pending with
    | none => simp [step, receive, closed, slot]
    | some current =>
      have lt := dead.2 current slot
      have ne : current.id ≠ later.id := by omega
      simp [step, receive, closed, slot, ne]
  · simp [step, closed]

/-- While paused, in-flight replies cannot replace the semantic payload. -/
private theorem step_paused (s : State α) (e : Event α) (paused : s.paused = true) (noResume : e ≠ .resume) :
    (step s e).paused = true ∧ (step s e).shown = s.shown := by
  cases closed : s.closed with
  | true => simp [step, closed, paused]
  | false =>
    cases e with
    | commit r => by_cases inc : validRevision r = true ∧ s.committed < r <;> simp [step, closed, inc, schedule, paused]
    | allocateCommand | pause | stop => simp [step, closed, paused]
    | resume => contradiction
    | reply p =>
      cases slot : s.pending with
      | none => simp [step, receive, closed, slot, paused]
      | some t =>
        by_cases id : t.id = p.id
        · have unfoldStep : step s (.reply p) = accept s t p := by simp [step, receive, closed, slot, id]
          rw [unfoldStep]
          have no : classify s t p ≠ .paint := fun h => by
            have opposite := ((paint_iff ..).mp h).2.2.2.2.1
            simp [paused] at opposite
          refine ⟨?_, rejected_keeps_scene _ _ _ (Or.inl no)⟩
          unfold accept
          cases classify s t p <;> simp [nextFrameRequest_spec, schedule, paused]
        · simp [step, receive, closed, slot, id, paused]

theorem paused_history (s : State α) (events : List (Event α))
    (paused : s.paused = true) (noResume : Event.resume ∉ events) :
    (run s events).paused = true ∧ (run s events).shown = s.shown := by
  induction events generalizing s with
  | nil => exact ⟨paused,rfl⟩
  | cons e es ih =>
    have diff : .resume ≠ e := fun eq => noResume (eq ▸ List.Mem.head es)
    have rest : Event.resume ∉ es := fun mem => noResume (List.Mem.tail e mem)
    obtain ⟨p, same⟩ := step_paused _ _ paused (Ne.symm diff)
    obtain ⟨endPaused, endSame⟩ := ih _ p rest
    exact ⟨endPaused, endSame.trans same⟩

theorem stopped_history (s : State α) (events : List (Event α)) (closed : s.closed = true) :
    run s events = s := by
  induction events with
  | nil => rfl
  | cons e es ih => simpa [run, step, closed] using ih

/-- A stale response consumes its request. An active host asks again against its
current commit and its unchanged displayed base, retaining full-only recovery. -/
theorem stale_reissues (s : State α) (t : Ticket) (p : Reply α)
    (active : s.closed = false) (playing : s.paused = false) (slot : s.pending = some t)
    (id : t.id = p.id) (stale : classify s t p = .stale) :
    let next := step s (.reply p)
    next.shown = s.shown ∧ next.committed = s.committed ∧
      next.pending = some ⟨s.serial + 1,s.committed,s.shown.revision,t.fullOnly⟩ := by
  simp [step, receive, active, slot, id, accept, stale, schedule, nextFrameRequest_spec, confirmsRevision, confirmingActions, playing]

/-- Progress under explicit delivery and renderer premises. An idle, open host
resumes at its retained base; a matching published full response at or above
the commit becomes the exact visible scene in the next transition. -/
theorem resume_full_reaches (s : State α) (target : Nat) (payload : α)
    (open_ : s.closed = false) (idle : s.pending = none) (well : Coherent s)
    (current : s.committed ≤ target) (valid : target ≤ maxRevision) :
    let next := step s .resume
    let shown := step next (.reply ⟨s.serial + 1, target, .full target payload, true⟩)
    next.shown = s.shown ∧
    next.pending = some ⟨s.serial + 1, s.committed, s.shown.revision, false⟩ ∧
    shown.shown = ⟨target,payload⟩ ∧ shown.committed = target ∧ shown.pending = none := by
  have prev : s.shown.revision ≤ target := Nat.le_trans well.ordered current
  simp [step, schedule, receive, open_, idle, accept, classify, reply_spec, Content.kind,
    Content.sceneRevision, Content.base, Content.applyTo, nextFrameRequest_spec, confirmsRevision, confirmingActions, Nat.not_lt.mpr valid,
    Nat.not_lt.mpr current, Nat.not_lt.mpr prev]

/-- A response below either known watermark preserves the entire semantic
scene even when it has the live token and purports to be renderable. -/
theorem older_never_replaces (s : State α) (p : Reply α)
    (older : p.revision < s.shown.revision ∨ p.revision < s.committed) :
    (step s (.reply p)).shown = s.shown := by
  by_cases eq : (step s (.reply p)).shown = s.shown
  · exact eq
  · obtain ⟨_,_,_,_,accepted,_,_⟩ := publication_requires _ _ eq
    obtain ⟨_,_,commit,shown,_⟩ := (paint_iff ..).mp accepted
    omega

/-- A bad base cannot poison the repair request's minimum. Even if the bad
delta advertised a much larger target, the next legitimate full response may
recover at the original commit. -/
theorem fallback_recovers (s : State α) (t : Ticket) (p : Reply α) (target : Nat) (payload : α)
    (open_ : s.closed = false) (playing : s.paused = false) (slot : s.pending = some t)
    (id : t.id = p.id) (bad : classify s t p = .requestFull)
    (well : Coherent s) (current : s.committed ≤ target) (valid : target ≤ maxRevision) :
    let repair := step s (.reply p)
    let next := step repair (.reply ⟨s.serial + 1, target, .full target payload, true⟩)
    repair.shown = s.shown ∧ repair.committed = s.committed ∧
      repair.pending = some ⟨s.serial + 1,s.committed,s.shown.revision,true⟩ ∧
      next.shown = ⟨target,payload⟩ ∧ next.committed = target ∧ next.pending = none := by
  have prev : s.shown.revision ≤ target := Nat.le_trans well.ordered current
  have repair : step s (.reply p) = {s with
      serial := s.serial + 1
      pending := some ⟨s.serial + 1,s.committed,s.shown.revision,true⟩} := by
    simp [step, receive, open_, slot, id, accept, bad, schedule, nextFrameRequest_spec, confirmsRevision, confirmingActions, playing]
  dsimp only
  rw [repair]
  simp [step, receive, open_, accept, classify, reply_spec, Content.kind,
    Content.sceneRevision, Content.base, Content.applyTo, nextFrameRequest_spec, confirmsRevision, confirmingActions,
    playing, Nat.not_lt.mpr valid, Nat.not_lt.mpr current, Nat.not_lt.mpr prev]

end FrameTrace
