import assert from "node:assert/strict"
import { createRequire } from "node:module"
import test from "node:test"

const require = createRequire(import.meta.url)

test("chart extensions are shared across the shipped AI and core entries", async () => {
  // Load core first, as a host may import it before installing extensions.
  const core = require("semiotic/ai/core")
  const ai = require("semiotic/ai")
  const esmCore = await import("semiotic/ai/core")
  const cap = { ...ai.LineChartCapability, component: "PublicEntryProbe" }
  const rows = [{ x: 1, y: 2 }, { x: 2, y: 5 }, { x: 3, y: 4 }]
  const options = { allow: [cap.component], minScore: 0, includeVariants: false }
  const has = (entry, opts = options) =>
    entry.suggestCharts(rows, opts).some((x) => x.component === cap.component)
  const proposal = () => [
    { id: "public-entry-probe", baseComponent: "LineChart", source: "heuristic" }
  ]
  const context = { profile: core.profileData(rows) }
  const hasProposal = (entry) =>
    entry.proposeVariant("LineChart", ai.LineChartCapability, context)
      .some((x) => x.id === "public-entry-probe")
  try {
    assert.equal(has(core), false)
    assert.equal(has(core, { ...options, capabilities: [cap] }), true)
    ai.registerChartCapability(cap)
    assert.equal(has(core), true)
    assert.equal(has(esmCore), true)
    ai.registerChartCapability({ ...cap, fits: () => "Rejected by replacement" })
    assert.equal(has(core), false)
    ai.unregisterChartCapability(cap.component)
    assert.equal(has(core), false)
    assert.equal(hasProposal(core), false)
    const dispose = ai.registerVariantDiscovery(proposal)
    ai.registerVariantDiscovery(proposal)
    assert.equal(ai.getRegisteredVariantDiscovery().filter((fn) => fn === proposal).length, 1)
    assert.equal(hasProposal(core), true)
    assert.equal(hasProposal(esmCore), true)
    dispose()
    assert.equal(hasProposal(core), false)
    ai.registerVariantDiscovery(proposal)
    ai.clearVariantDiscovery()
    assert.equal(hasProposal(core), false)
  } finally {
    ai.unregisterChartCapability(cap.component)
    ai.clearVariantDiscovery()
  }
})

test("stream extensions are shared across shipped CJS and ESM entries", async () => {
  const core = require("semiotic/ai/core")
  const ai = require("semiotic/ai")
  const esmCore = await import("semiotic/ai/core")
  const entries = [ai, core, esmCore]
  const schema = {
    fields: [{ name: "ts", kind: "date" }, { name: "latency_ms", kind: "numeric" }, { name: "endpoint", kind: "categorical" }],
    throughput: "medium", retention: "windowed"
  }
  const cap = {
    component: "PublicEntryStreamProbe", family: "custom", importPath: "@acme/charts",
    rubric: { familiarity: 1, accuracy: 5, precision: 5 }, fits: () => null,
    intentScores: { trend: 5 }, buildProps: () => ({ marker: "original" })
  }
  const options = { allow: [cap.component], intent: "trend", minScore: 0 }
  const read = (entry, opts = options) =>
    entry.suggestStreamCharts(schema, opts).suggestions.map((s) => s.props.marker)
  const checkAll = (expected) => entries.forEach((entry) => assert.deepEqual(read(entry), expected))
  try {
    checkAll([])
    assert.deepEqual(read(core, { ...options, capabilities: [cap] }), ["original"])
    ai.registerStreamChartCapability(cap)
    checkAll(["original"])
    for (const entry of entries) {
      assert.equal(entry.explainStreamCapabilityFit(schema, cap.component, options).status, "suggested")
    }
    assert.equal(core.suggestStreamDashboard(schema, { ...options, budget: 1 }).panels[0]?.suggestion.props.marker, "original")
    assert.deepEqual(core.suggestCharts([{ x: 1, y: 2 }], { allow: [cap.component], minScore: 0 }), [])
    core.registerStreamChartCapability({ ...cap, buildProps: () => ({ marker: "replacement" }) })
    checkAll(["replacement"])
    esmCore.unregisterStreamChartCapability(cap.component)
    checkAll([])
    esmCore.registerStreamChartCapability(cap)
    checkAll(["original"])
    ai.unregisterStreamChartCapability(cap.component)
    checkAll([])
    assert.equal(core.suggestStreamCharts(schema, { intent: "trend" }).suggestions[0].component, "RealtimeLineChart")
  } finally {
    for (const entry of entries) entry.unregisterStreamChartCapability(cap.component)
  }
})
