import Std
/-! A keyed scalar track and its logical clock. Coordinates in the concrete replay
use exact rational arithmetic. The endpoint laws hold for any interior easing. -/
namespace Motion

def elapsed (start duration now : Nat) : Nat := min duration (now - start)

theorem progress_bounded (start duration now : Nat) :
    elapsed start duration now ≤ duration := Nat.min_le_left ..

theorem progress_monotone (start duration : Nat) {a b : Nat} (h : a ≤ b) :
    elapsed start duration a ≤ elapsed start duration b := by
  unfold elapsed
  omega

-- Endpoint selection precedes interpolation, including when a preceding tween is interrupted.
def sample {α : Type} (interior : Nat → Nat → α → α → α)
    (start duration now : Nat) (a b : α) : α :=
  if start + duration ≤ now then b else
    if now ≤ start then a else interior (elapsed start duration now) duration a b

theorem complete {α} (f : Nat → Nat → α → α → α) (s d t : Nat) (a b : α)
    (done : s+d ≤ t) : sample f s d t a b = b := by simp [sample, done]

theorem continuous_retarget {α} (old new : Nat → Nat → α → α → α)
    (start duration t delay nextDuration : Nat) (a b next : α) (positive : 0 < nextDuration) :
    sample new (t+delay) nextDuration t (sample old start duration t a b) next =
      sample old start duration t a b := by
  have early : ¬ (t+delay+nextDuration ≤ t) := by omega
  have waiting : t ≤ t+delay := by omega
  simp [sample, early, waiting]

inductive Easing | linear | easeOut | easeInOut deriving DecidableEq

def interpolate (e : Easing) (ticks duration : Nat) (a b : Rat) : Rat :=
  let t : Rat := (ticks : Rat) / (duration : Rat)
  let u := match e with
    | .linear => t
    | .easeOut => 1-(1-t)*(1-t)*(1-t)
    | .easeInOut => t*t*(3-2*t)
  a+(b-a)*u

-- A channel may sleep freely once it reaches its end. Zero requests the next
-- animation frame. A positive delay requests the first future boundary.
def tweenDeadlines (start duration now : Nat) : List Nat :=
  if start+duration ≤ now then [] else if now ≤ start then [start-now] else [0]

def earliest : List Nat → Option Nat
  | [] => none
  | x::xs => some (match earliest xs with | some y => min x y | none => x)

theorem idle_iff (xs : List Nat) : earliest xs = none ↔ xs = [] := by
  cases xs <;> simp [earliest]

theorem earliest_spec {xs : List Nat} {d : Nat} (h : earliest xs = some d) :
    d ∈ xs ∧ ∀ x ∈ xs, d ≤ x := by
  induction xs generalizing d with
  | nil => simp [earliest] at h
  | cons a xs ih =>
    cases e : earliest xs with
    | none =>
      have empty := (idle_iff xs).mp e
      subst xs
      simp [earliest] at h
      subst d
      simp
    | some b =>
      have hs := ih e
      simp [earliest,e] at h
      subst d
      constructor
      · by_cases h : a ≤ b
        · simp [Nat.min_eq_left h]
        · have h' : b ≤ a := by omega
          exact List.mem_cons_of_mem a (by simpa [Nat.min_eq_right h'] using hs.1)
      · intro x hx
        rcases List.mem_cons.mp hx with h | h
        · subst x; exact Nat.min_le_left ..
        · exact Nat.le_trans (Nat.min_le_right ..) (hs.2 x h)

-- The chosen sleep is the longest sleep that can meet every channel deadline.
theorem longest_safe_sleep {xs : List Nat} {d : Nat} (h : earliest xs = some d)
    (k : Nat) : (∀ x ∈ xs, k ≤ x) ↔ k ≤ d := by
  have hs := earliest_spec h
  exact ⟨fun bounded => bounded d hs.1, fun kd x hx => Nat.le_trans kd (hs.2 x hx)⟩

theorem settled_idle (s d t : Nat) (h : s+d ≤ t) :
    earliest (tweenDeadlines s d t) = none := by simp [tweenDeadlines,h,earliest]

end Motion
