#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
clean=$(cd "${1:?Pass the clean Lean build directory}" && pwd)
test -f "$clean/Policy.olean"
python3 "$here/../check-theorem-mutations.py" "$here" "$clean" <<'JSON'
[
  ["a reply consumes another ticket", "Policy", "matchesFrame_iff",
   "decide (expected = some received)",
   "decide (expected = some (received + 1))"],
  ["a successor is applied to a different displayed base", "Policy", "followsFrame_iff",
   "[.baseValid, .targetValid, .sameBase, .successor]",
   "[.baseValid, .targetValid, .successor]"],
  ["an obsolete frame repaints the display", "Policy", "reply_spec",
   ".check .stale .stale <|",
   ".check .stale .paint <|"],
  ["a paused chart paints eagerly", "Policy", "reply_spec",
   ".check .paused .hold <|",
   ".check .paused .paint <|"],
  ["a rejected delta poisons the recovery watermark", "Policy", "confirmsRevision_iff",
   "[.paint, .hold, .fail]",
   "[.paint, .hold, .fail, .requestFull]"],
  ["a full-only retry accepts another request for a full frame", "Policy", "full_recovery",
   ".branch .forcedDelta (.check .paused .defer (.result .unexpectedDelta))",
   ".branch .forcedDelta (.check .paused .defer (.result .requestFull))"],
  ["stale full-only recovery changes request mode", "Policy", "nextFrameRequest_spec",
   "| .sameMode => some fullOnly",
   "| .sameMode => some (fullOnly && false)"]
]
JSON
