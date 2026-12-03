import Emit
import AxiomPolicy

run_cmd auditGuarantees [
  ``ChartAttachment.lifetime_accounting,
  ``ChartAttachment.notification_gates,
  ``ChartAttachment.detach_quarantines,
  ``ChartAttachment.detach_idempotent,
  ``ChartAttachment.cancelled_arrival,
  ``ChartAttachment.ready_and_failure_exclusive,
  ``ChartAttachment.independent_attachments,
  ``ChartAttachment.all_rows,
  ``ChartAttachment.all_columns,
  ``ChartAttachment.distinct_wire_names]
