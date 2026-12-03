import Dispatch
import AxiomPolicy

run_cmd auditGuarantees [
  ``WorkerPolicy.admission_accept_iff, ``WorkerPolicy.consume_iff,
  ``WorkerPolicy.presentation_spec, ``WorkerPolicy.progress_exact, ``WorkerPolicy.presentation_recovery,
  ``WorkerRegistry.lifetime_accounting, ``WorkerRegistry.at_most_one_settlement, ``WorkerRegistry.settle_once,
  ``WorkerRegistry.stop_drains, ``WorkerRegistry.stopped_absorbs, ``WorkerRegistry.presentation_sweep,
  ``WorkerRegistry.waiter_iteration,
  ``WorkerRegistry.closed_accounting, ``WorkerRegistry.two_registry_bound,
  ``WorkerDispatch.reserve_before_clone, ``WorkerDispatch.send_refines,
  ``WorkerDispatch.full_during_clone, ``WorkerDispatch.disposed_during_post]
