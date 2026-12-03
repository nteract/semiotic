import AxiomPolicy
import TransactionSpec

open transaction in
run_cmd auditGuarantees [
  ``staging_failure, ``prepare_failure, ``commit_prepared, ``refines_snapshot,
  ``history_refines_snapshots, ``retry_transparent]
