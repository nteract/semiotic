import Std

namespace GaltonSampler

/-- A state increment and Mulberry32 output, both modulo 2^32. -/
def draw (state : UInt32) : UInt32 × UInt32 :=
  let a := state + 0x6d2b79f5
  let t := (a ^^^ (a >>> 15)) * (1 ||| a)
  let t := (t + (t ^^^ (t >>> 7)) * (61 ||| t)) ^^^ t
  (a, t ^^^ (t >>> 14))

def turns (threshold : Nat) : Nat → UInt32 → List Bool × UInt32
  | 0, state => ([], state)
  | rows+1, state =>
    let (next, word) := draw state
    let (tailTurns, final) := turns threshold rows next
    (decide (word.toNat < threshold) :: tailTurns, final)

theorem turns_length (threshold rows : Nat) (state : UInt32) :
    (turns threshold rows state).1.length = rows := by
  induction rows generalizing state with
  | zero => rfl
  | succ rows ih => simp [turns, ih]

inductive Side where | left | center | right deriving DecidableEq

structure Ball where
  path : List Bool
  rights : Nat
  side : Side
  bin : Nat
  deriving DecidableEq

def tally (rows bins : Nat) (path : List Bool) : Ball :=
  let rights := (path.filter id).length
  ⟨path, rights,
   if 2 * rights < rows then .left else if 2 * rights > rows then .right else .center,
   min (rights * bins / rows) (bins-1)⟩

theorem tally_in_range (path : List Bool) (rows bins : Nat) (h : 0 < bins) :
    (tally rows bins path).rights ≤ path.length ∧ (tally rows bins path).bin < bins := by
  refine ⟨List.length_filter_le _ _, ?_⟩
  simp only [tally]
  omega

def sample (rows bins threshold : Nat) : Nat → UInt32 → List Ball
  | 0, _ => []
  | count+1, state =>
    let (path,next) := turns threshold rows state
    tally rows bins path :: sample rows bins threshold count next

theorem sample_length (rows bins threshold count : Nat) (state : UInt32) :
    (sample rows bins threshold count state).length = count := by
  induction count generalizing state with
  | zero => rfl
  | succ n ih => simp [sample, ih]

theorem all_paths_bounded (rows bins threshold count : Nat) (state : UInt32) (hb : 0 < bins)
    (b : Ball) (h : b ∈ sample rows bins threshold count state) :
    b.path.length = rows ∧ b.rights ≤ rows ∧ b.bin < bins := by
  induction count generalizing state with
  | zero => simp [sample] at h
  | succ n ih =>
    simp only [sample, List.mem_cons] at h
    rcases h with same | later
    · subst b
      have len := turns_length threshold rows state
      have bound := tally_in_range (turns threshold rows state).1 rows bins hb
      exact ⟨len, Nat.le_trans bound.1 (Nat.le_of_eq len), bound.2⟩
    · exact ih _ later

end GaltonSampler
