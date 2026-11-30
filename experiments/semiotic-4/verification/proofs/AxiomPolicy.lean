import Lean.Elab.Command
import Lean.Util.CollectAxioms

open Lean

/-- Inspect the entire dependency closure before passing a declaration to the independent checker. -/
def auditGuarantees (decls : List Name) : Elab.Command.CommandElabM Unit := do
  let allowed := [``propext, ``Classical.choice, ``Quot.sound]
  for decl in decls do
    let actual ← collectAxioms decl
    for ax in actual do
      unless allowed.contains ax do
        throwError "{decl} depends on an unreviewed axiom {ax}"
    logInfo m!"{decl}: {actual.qsort Name.lt}"
    logInfo m!"EXPORTED {decl}"
