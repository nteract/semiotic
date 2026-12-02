import RollingWindow

namespace RollingWindow.Waterfall

def expired (cap : Nat) (xs : List α) := xs.take (xs.length - cap)

theorem partition (cap : Nat) (xs : List α) : expired cap xs ++ window cap xs = xs :=
  List.take_append_drop ..

theorem expired_append (cap : Nat) (history batch : List α) :
    expired cap history ++ expired cap (window cap history ++ batch) =
      expired cap (history ++ batch) := by
  apply (List.append_left_inj (window cap (history ++ batch))).mp
  rw [List.append_assoc, ← window_append, partition cap (window cap history ++ batch),
      ← List.append_assoc, partition]
  rw [window_append, partition]

/-- Keep the order of arithmetic operations. This lemma applies even to an
accumulator operation that is not associative. -/
def advance (add : β → α → β) (cap : Nat) (s : List α × β) (batch : List α) :=
  (window cap (s.1 ++ batch), (expired cap (s.1 ++ batch)).foldl add s.2)

def fromHistory (add : β → α → β) (cap : Nat) (seed : β) (xs : List α) :=
  (window cap xs, (expired cap xs).foldl add seed)

theorem ordered_step (add : β → α → β) (cap : Nat) (seed : β) (history batch : List α) :
    advance add cap (fromHistory add cap seed history) batch =
      fromHistory add cap seed (history ++ batch) := by
  simp only [advance, fromHistory, window_append, Prod.mk.injEq, true_and]
  rw [← List.foldl_append, expired_append]

theorem ordered_history (add : β → α → β) (cap : Nat) (seed : β)
    (history : List α) (batches : List (List α)) :
    batches.foldl (advance add cap) (fromHistory add cap seed history) =
      fromHistory add cap seed (history ++ batches.flatten) := by
  induction batches generalizing history with
  | nil => simp
  | cons first rest ih =>
    simp only [List.foldl_cons, List.flatten_cons]
    rw [ordered_step, ih, List.append_assoc]

abbrev Value := Option Int
def addValue (a : Int) (v : Value) := a + v.getD 0

def bars (start : Int) : List Value → List (Int × Int)
  | [] => []
  | none :: rest => bars start rest
  | some change :: rest => (start, start+change) :: bars (start+change) rest

theorem bars_append (start : Int) (left right : List Value) :
    bars start (left ++ right) =
      bars start left ++ bars (left.foldl addValue start) right := by
  induction left generalizing start with
  | nil => rfl
  | cons v rest ih =>
    cases v <;> simp [bars, addValue, ih]

theorem carry_offset (start : Int) (rows : List Value) :
    rows.foldl addValue start = start + rows.foldl addValue 0 := by
  induction rows generalizing start with
  | nil => simp
  | cons v rest ih =>
    simp only [List.foldl_cons]
    rw [ih (addValue start v), ih (addValue 0 v)]
    simp [addValue, Int.add_assoc]

/-- The visible waterfall contains exactly the last drawable signed bars
of an unbounded integer waterfall, preserving both endpoints of every bar. -/
theorem visible_bars (cap : Nat) (start : Int) (history : List Value) :
    bars (start + (expired cap history).foldl addValue 0) (window cap history) =
      (bars start history).drop (bars start (expired cap history)).length := by
  have split := bars_append start (expired cap history) (window cap history)
  rw [partition, carry_offset start] at split
  rw [split, List.drop_left]

/-- A carried live window and the same history supplied as one static input
agree on every signed interval, irrespective of the batch boundaries. -/
theorem push_bars_are_static (cap : Nat) (start : Int) (history : List Value)
    (batches : List (List Value)) :
    let live := batches.foldl (advance addValue cap) (fromHistory addValue cap 0 history)
    let all := history ++ batches.flatten
    bars (start + live.2) live.1 = (bars start all).drop (bars start (expired cap all)).length := by
  dsimp only
  rw [ordered_history]
  exact visible_bars cap start _

end RollingWindow.Waterfall
