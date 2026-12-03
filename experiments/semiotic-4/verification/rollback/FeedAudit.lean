import AxiomPolicy
import FeedRollback

open FeedRollback in
run_cmd auditGuarantees [``logged_inverse, ``complete_inverse, ``feed_history, ``feed_retry]
