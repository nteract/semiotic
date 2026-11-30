import Trace
import AxiomPolicy

open semiotic_retention

run_cmd auditGuarantees [
  ``initialize_zero, ``initialize_positive, ``Retention.evict_oldest_spec,
  ``Retention.append_spec, ``Retention.resize_spec, ``Retention.select_spec,
  ``stale_preserves_state, ``resize_zero_preserves_state, ``duplicate_preserves_state,
  ``missing_selection_preserves_state, ``Retention.overflow_preserves_state,
  ``Retention.retain_selected_spec, ``Retention.retain_selected_stale, ``Retention.retain_selected_overflow,
  ``Retention.acknowledge_spec, ``Retention.acknowledge_stale, ``Retention.acknowledge_overflow,
  ``Retention.commit_order_spec, ``Retention.commit_order_stale, ``Retention.commit_order_overflow,
  ``Retention.kernel_step_contract, ``TraceRequest.run_contract, ``Retention.trace_contract,
  ``TraceMatches.final_revision, ``TraceMatches.final_invariant, ``Retention.initialized_trace]
