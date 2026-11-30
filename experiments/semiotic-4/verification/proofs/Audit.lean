import Lifecycle
import Append
import Resize
import Selection
import Lean.Util.CollectAxioms

open Lean semiotic_retention

/- Fail the build if an imported proof, including a transitive dependency,
uses any assumption outside the reviewed foundation. -/
run_cmd do
  let allowed := [``propext, ``Classical.choice, ``Quot.sound]
  for decl in [``initialize_zero, ``initialize_positive, ``stale_preserves_state,
      ``resize_zero_preserves_state, ``duplicate_preserves_state, ``missing_selection_preserves_state,
      ``Retention.evict_oldest_spec, ``Retention.append_spec, ``Retention.resize_spec,
      ``Retention.select_spec, ``Retention.overflow_preserves_state] do
    let actual ← collectAxioms decl
    for ax in actual do
      unless allowed.contains ax do
        throwError "{decl} depends on an unreviewed axiom {ax}"
    logInfo m!"{decl}: {actual.qsort Name.lt}"
