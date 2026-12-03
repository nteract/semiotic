#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
clean=$(cd "${1:?Pass the clean Lean build directory}" && pwd)
test -f "$clean/Policy.olean"
test -f "$clean/Registry.olean"
python3 "$here/../check-theorem-mutations.py" "$here" "$clean" <<'JSON'
[
  ["overfilled command or waiter registry", "Policy", "admission_accept_iff",
   ".check .full .full (.result .accept)",
   ".check .full .accept (.result .accept)"],
  ["duplicate or unknown settlement", "Policy", "consume_iff",
   ".check .pending true (.result false)",
   ".check .pending true (.result true)"],
  ["stale failure wins over a recovered presentation", "Policy", "presentation_recovery",
   ".check .presented presented (.check .failed failed fallback)",
   ".check .failed failed (.check .presented presented fallback)"],
  ["teardown skips its first pending ticket", "Registry", "stop_drains",
   "completed := s.completed ++ s.pending.map (fun t => (t, .reject))",
   "completed := s.completed ++ (s.pending.drop 1).map (fun t => (t, .reject))"],
  ["a command posts before it reserves its queue slot", "Dispatch", "reserve_before_clone",
   "def postOrder : List Op := [.reserve, .transmit]",
   "def postOrder : List Op := [.transmit, .reserve]"]
]
JSON
