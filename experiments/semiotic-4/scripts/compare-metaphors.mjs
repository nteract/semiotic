// Run after building the static host. Use --json to save all pairs and
// their witnesses. No network access or observations about people needed.
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"
import assert from "node:assert/strict"
import { composeMarks, loadContinuity } from "../packages/static-host/dist/index.js"
import { compareProfiles } from "../examples/binary-profiles.mjs"
import { studies } from "../examples/metaphor-atlas.mjs"
import { layers, screen, opportunities, repairs, survey } from "../examples/metaphor-census.mjs"
import { buildHandbookFrames } from "../../../scripts/lib/v4-docs-frames.mjs"

const home = fileURLToPath(new URL("../", import.meta.url))
const get = name => JSON.parse(readFileSync(home + "contracts/" + name + ".json"))
const { frames } = get("frame-vocabulary")
const { tasks } = get("intent-vocabulary")
const descriptors = get("chart-capabilities").charts.map(c => ({ id: c.id, layers: [c.readings] }))
const configs = layers(buildHandbookFrames(home))
const catalog = screen(descriptors, frames, tasks)
const handbook = screen(configs, frames, tasks)
const design = opportunities(configs, frames)

// Validate proposed layers with the actual classifier. Keep the pilot
// separate from the frozen catalog we are evaluating.
const proposal = JSON.parse(execFileSync(home + "target/release/semiotic4-frames", {
  input: JSON.stringify({ version: 1, layers: [
    { id: "byHour", facts: ["orderedObservations","categoryMembership","encodedValue","distributionSummary"] },
    { id: "tie", facts: ["linkedItems","encodedValue"] }
  ] }), encoding: "utf8"
}))
for (const [i,id] of ["byHour","tie"].entries()) {
  assert.equal(proposal.matches.filter(m => m.layers.includes(id)).map(m => m.frame).sort().join("+"), design.ranked[i].shape)
}
const reader = await loadContinuity("profile-audit",await WebAssembly.compile(readFileSync(
  home + "packages/static-host/dist/semiotic_static_wasm.wasm")))
const trials = [[2,1],[3,2,true],[3,2],[4,2],[4,3]].map(args => compareProfiles(reader, composeMarks, ...args))
assert.deepEqual(trials.map(t => t.result.bridge?.annotations.length), [1,2,1,5,1])
assert.deepEqual(trials.map(t => !!t.pinned.bridge), [true,false,true,false,true])

const pairs = survey()
const attempts = repairs()
if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ catalog, handbook, design, proposal, studies, pairs, attempts, trials }))
} else {
  for (const [id,x] of Object.entries({ catalog, handbook })) {
    console.log(id, { pairs: x.pairs, overlap: x.overlap, retention: x.retention, singleGain: x.lessons.length,
      missingSteps: x.isolated.map(f => f.frame) })
  }
  console.log("Distinct layer signatures", design.observed, "steps", design.edges.length)
  console.table(design.ranked.slice(0,9).map(({ shape, added, weighted }) => ({ shape, added, weighted })))
  console.table(studies.map(s => {
    const local = pairs.filter(p => p.study === s.id)
    const count = status => local.filter(p => p.status === status).length
    return { id: s.id, datasets: s.cases.length, pairs: local.length, extensions: count("extension"),
      same: count("same answers"), contractions: count("contraction"), trades: count("trade"), unanchored: count("no named anchor"),
      scalarRepairs: attempts.find(a => a.id === s.id).working.join(", ") }
  }))
  console.table(trials.map(t => ({ dimensions: t.n, order: t.order, adjacent: t.adjacent,
    shown: t.shown.length, annotations: t.result.bridge.annotations.join(", ") })))
}
