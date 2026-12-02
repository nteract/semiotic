import RollingWindow
/-! Exact-rational replay for the checked dyadic fixtures. The general
window/reconstruction proofs above accept any row projection. -/
namespace RollingWindow.Replay

structure Row where
  id : Nat
  x : Option Rat
  y : Option Rat
  deriving DecidableEq

structure Mark where
  id : Nat
  x : Rat
  y : Rat
  deriving DecidableEq

abbrev Interval := Option (Rat × Rat)
abbrev Domains := Interval × Interval
abbrev Omission := Nat × List Nat

def extend (d : Interval) (v : Rat) : Interval :=
  match d with
  | none => some (v, v)
  | some (lo, hi) => some (min lo v, max hi v)

def domains (rows : List Row) : Domains :=
  rows.foldl (fun d r =>
    match r.x, r.y with
    | some x, some y => (extend d.1 x, extend d.2 y)
    | _, _ => d) (none, none)

def position (v lo hi span : Rat) : Rat :=
  if lo = hi then span / 2 else ((v-lo) / (hi-lo)) * span

def project (d : Domains) (width height : Rat) (r : Row) : Option Mark := do
  let (lo, hi) ← d.1
  let (bottom, top) ← d.2
  let x ← r.x
  let y ← r.y
  return ⟨r.id, position x lo hi width, position y top bottom height⟩

def omittedFields (r : Row) : Option Omission :=
  match r.x, r.y with
  | none, none => some (r.id, [0, 1])
  | none, _ => some (r.id, [0])
  | _, none => some (r.id, [1])
  | _, _ => none

end RollingWindow.Replay
