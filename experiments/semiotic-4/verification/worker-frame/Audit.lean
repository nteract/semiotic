import Trace
import AxiomPolicy

run_cmd auditGuarantees [
  ``FramePolicy.canRequestFrame_iff, ``FramePolicy.matchesFrame_iff, ``FramePolicy.validFullFrame_iff,
  ``FramePolicy.followsFrame_iff, ``FramePolicy.reply_spec, ``FramePolicy.paint_iff,
  ``FramePolicy.current_target, ``FramePolicy.full_recovery, ``FramePolicy.confirmsRevision_iff,
  ``FramePolicy.confirm_iff, ``FramePolicy.nextFrameRequest_spec,
  ``FrameTrace.history_order, ``FrameTrace.publication_requires, ``FrameTrace.delta_lineage,
  ``FrameTrace.duplicate_quarantined, ``FrameTrace.paused_history, ``FrameTrace.stopped_history,
  ``FrameTrace.stale_reissues, ``FrameTrace.resume_full_reaches, ``FrameTrace.older_never_replaces,
  ``FrameTrace.fallback_recovers]
