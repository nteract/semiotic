import JournalSpec
import AxiomPolicy

run_cmd auditGuarantees [
  ``StreamJournal.write_exact,
  ``StreamJournal.saved_keys,
  ``StreamJournal.restore_exact,
  ``StreamJournal.rollback_history,
  ``StreamJournal.lookup_roundtrip,
  ``StreamJournal.scalar_roundtrip]
