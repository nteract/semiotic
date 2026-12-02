#!/bin/sh
set -eu

base=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/semiotic4-process-structure.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
case "$(lean --version)" in
  "Lean (version 4.36.0,"*) ;;
  *) echo "Lean 4.36.0 is required" >&2; exit 2 ;;
esac

cp "$base"/ProcessClearance.lean "$base"/ProcessArrangement.lean \
  "$base"/ProcessPathGeometry.lean "$base"/ProcessHub.lean "$base"/ProcessComponents.lean "$base"/../proofs/AxiomPolicy.lean "$work/"
cd "$work"
export LEAN_PATH=".:${LEAN_PATH:-}"
for module in ProcessClearance ProcessArrangement ProcessPathGeometry ProcessHub ProcessComponents AxiomPolicy; do
  lean -DwarningAsError=true -o "$module.olean" "$module.lean"
done
cat > ProcessStructureAudit.lean <<'LEAN'
import ProcessPathGeometry
import ProcessComponents
import ProcessHub
import AxiomPolicy

run_cmd auditGuarantees [
  ``ProcessPathGeometry.zeroTimeScore,
  ``ProcessPathGeometry.spanLowerBound,
  ``ProcessPathGeometry.adjacentSpan,
  ``ProcessPathGeometry.groupLowerBound,
  ``ProcessPathGeometry.contiguousGroupGaps,
  ``ProcessPathGeometry.inspectionLowerBound,
  ``ProcessPathGeometry.fullActivityCovers,
  ``ProcessComponents.componentMinimum,
  ``ProcessHub.greedy_minimal,
  ``ProcessHub.hubNoCrossings,
  ``ProcessHub.excessLowerBound,
  ``ProcessHub.degreeAggregation]
LEAN
lean -DwarningAsError=true -o ProcessStructureAudit.olean ProcessStructureAudit.lean > audit.log
cat audit.log
declarations=$(sed -n 's/^EXPORTED //p' audit.log)
test -n "$declarations"
sh "$base/../recheck-export.sh" ProcessStructureAudit $declarations
