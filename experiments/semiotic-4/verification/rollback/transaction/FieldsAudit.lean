import AxiomPolicy
import FieldSpec

open StreamFields in
run_cmd auditGuarantees [``checkpoint_fields, ``restore_fields, ``restore_observations]
