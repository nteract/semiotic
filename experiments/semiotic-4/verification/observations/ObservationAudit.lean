import AxiomPolicy
import ObservationContract
import Accounting

run_cmd auditGuarantees [
  ``ScatterPartition.missing_exact, ``ScatterPartition.scan, ``ScatterPartition.project_rows_exact,
  ``ScatterDomain.scan_loop_exact, ``ScatterDomain.scan_exact, ``ScatterDomain.available_iff,
  ``ScatterObservation.snapshot_exact, ``ScatterObservation.static_snapshot_exact,
  ``ScatterObservation.reproject_window, ``ScatterAccounting.project_rows_accounted]
