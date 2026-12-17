import assert from "node:assert/strict"
import test from "node:test"
import { formalPath } from "./formal-scope.mts"
test("extraction, solver, rollback and emitted policy edits start the formal lane", () => {
  for (const file of [
    "crates/scatter/src/observation_domain.rs",
    "crates/static/src/line_stream/journal_core.rs",
    "crates/retention/src/lib.rs",
    "crates/network/src/dag_optimal.rs",
    "crates/network/src/families/treemap_adaptive/grid.rs",
    "graduation/treemap-family.mts",
    "scripts/check-treemap-adaptive.mts",
    "fixtures/network/treemap-adaptive.json",
    "packages/layout-feed/treemap-view.mjs",
    "packages/layout-feed/rect-view.mjs",
    "packages/layout-feed/measures.mjs",
    "packages/browser/src/worker-post.ts",
    "packages/layout-feed/attachment.mjs",
    "packages/layout-feed/transaction.mjs",
    "packages/browser/src/worker-entry.ts",
    "packages/stream-primitives/retention.mjs",
    "packages/communication/grounding.mjs",
    "tooling/grounding-provenance.json",
    "tooling/check-wall.mts",
    "packages/communication/answer.mjs",
    "packages/communication/answer-scene.mjs",
    "crates/retention/examples/retention_owner.rs",
    "graduation/provenance.json"
  ])
    assert(formalPath("experiments/semiotic-4/" + file), file)
  assert(formalPath("src/components/stream/workerAdmission.js"))
  assert(formalPath(".github/workflows/semiotic-4-lanes.yml"))
  for (const file of [
    "README.md",
    "packages/snapshot/src/player.ts",
    "crates/static/src/service.rs",
    "crates/chart-core/src/semantic.rs"
  ])
    assert(!formalPath("experiments/semiotic-4/" + file), file)
})
