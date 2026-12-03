import AxiomPolicy
import PublicationSpec

open publication in
run_cmd auditGuarantees [
  ``append_chunk_contract, ``write_trace_contract, ``publish_ok, ``publish_error,
  ``publication_trace_contract]
