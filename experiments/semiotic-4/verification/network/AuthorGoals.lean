import Mathlib.Tactic.Linarith
import Mathlib.Data.List.Basic

namespace NetworkAuthor

structure Dimension where
  weight : Nat
  low : Nat
  high : Nat
deriving DecidableEq

def penalty (d : Dimension) (value : Nat) : Nat :=
  if d.high = d.low then 0 else (value - d.low) * 10000 / (d.high - d.low)

def total (ds : List Dimension) (row : List Nat) : Nat :=
  ((ds.zip row).map fun (d, value) => d.weight * penalty d value).sum

def validRanges (ds : List Dimension) (rows : List (List Nat)) : Bool :=
  rows.all (fun r => r.length == ds.length) &&
  ds.zipIdx.all fun (d, i) =>
    let values := rows.map fun r => r[i]?.getD 0
    values.contains d.low && values.contains d.high &&
      values.all (fun x => decide (d.low ≤ x ∧ x ≤ d.high))

def wins (ds : List Dimension) (rows : List (List Nat)) (chosen : List Nat) : Bool :=
  rows.contains chosen && rows.all (fun r => decide (total ds chosen ≤ total ds r))

theorem bestCompared {ds : List Dimension} {rows : List (List Nat)} {chosen : List Nat}
    (ok : wins ds rows chosen = true) : ∀ r ∈ rows, total ds chosen ≤ total ds r := by
  unfold wins at ok
  intro r hr
  exact of_decide_eq_true ((List.all_eq_true.mp (Bool.and_eq_true_iff.mp ok).2) r hr)

/-- When only one slider increases and all other costs/ranges are unchanged,
the new winning drawing's normalized penalty on that slider cannot rise. -/
theorem increasingWeight {low high a b otherA otherB : Int} (more : low < high)
    (first : low*a + otherA ≤ low*b + otherB)
    (second : high*b + otherB ≤ high*a + otherA) : b ≤ a := by
  by_contra! worse
  have product := mul_pos (sub_pos.mpr more) (sub_pos.mpr worse)
  nlinarith

end NetworkAuthor
