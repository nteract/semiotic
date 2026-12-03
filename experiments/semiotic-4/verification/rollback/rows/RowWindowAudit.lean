import AxiomPolicy
import RowWindowSpec

open row_window in
run_cmd auditGuarantees [
  ``bounded_append, ``uncapped_append, ``restore_contract, ``restore_staged,
  ``restore_replacement, ``rejected_push_restores, ``stage_undo_inverse]
