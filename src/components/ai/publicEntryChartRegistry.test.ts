import { describe, expect, it } from "vitest"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..")
const execFileAsync = promisify(execFile)

describe("chart extensions across public entry bundles", () => {
  it("shares capabilities and discovery functions with the core entry", async () => {
    // Separate bundles model the independently built public entry points.
    const script = `
      import { build } from "esbuild"
      import { resolve } from "node:path"
      const root = ${JSON.stringify(repoRoot)}
      async function bundle(source) {
        const result = await build({
          stdin: { contents: source, resolveDir: root, loader: "ts" },
          bundle: true, format: "esm", platform: "node", target: "node22",
          treeShaking: true, write: false,
          plugins: [{ name: "public-entries", setup(b) {
            b.onResolve({ filter: /^semiotic\\/ai$/ }, () => ({
              path: resolve(root, "src/components/semiotic-ai.ts")
            }))
            b.onResolve({ filter: /^semiotic\\/ai\\/core$/ }, () => ({
              path: resolve(root, "src/components/semiotic-ai-core.ts")
            }))
          }}]
        })
        return import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"))
      }
      const core = await bundle('export { suggestCharts, proposeVariant, profileData, suggestStreamCharts, suggestStreamDashboard, explainStreamCapabilityFit, registerStreamChartCapability, unregisterStreamChartCapability } from "semiotic/ai/core"')
      const ai = await bundle('export { registerChartCapability, unregisterChartCapability, LineChartCapability, registerVariantDiscovery, getRegisteredVariantDiscovery, clearVariantDiscovery, suggestStreamCharts, registerStreamChartCapability, unregisterStreamChartCapability } from "semiotic/ai"')
      const cap = { ...ai.LineChartCapability, component: "PublicEntryProbe" }
      const rows = [{x: 1, y: 2}, {x: 2, y: 5}, {x: 3, y: 4}]
      const opts = { allow: [cap.component], minScore: 0, includeVariants: false }
      const has = (options) => core.suggestCharts(rows, options).some(x => x.component === cap.component)
      const results = [has(opts), has({ ...opts, capabilities: [cap] })]
      try {
        ai.registerChartCapability(cap)
        results.push(has(opts))
        ai.registerChartCapability({ ...cap, fits: () => "Rejected by replacement" })
        results.push(has(opts))
        ai.registerChartCapability(cap)
        results.push(has(opts))
        ai.unregisterChartCapability(cap.component)
        results.push(has(opts))
        const fn = () => [{ id: "public-entry-proposal", baseComponent: "LineChart", source: "heuristic" }]
        const context = { profile: core.profileData(rows) }
        const hasProposal = () => core.proposeVariant("LineChart", ai.LineChartCapability, context)
          .some(p => p.id === "public-entry-proposal")
        results.push(hasProposal())
        const dispose = ai.registerVariantDiscovery(fn)
        ai.registerVariantDiscovery(fn)
        results.push(hasProposal(), ai.getRegisteredVariantDiscovery().filter(x => x === fn).length === 1)
        dispose()
        results.push(hasProposal())
        ai.registerVariantDiscovery(fn)
        ai.clearVariantDiscovery()
        results.push(hasProposal())
      } finally {
        ai.unregisterChartCapability(cap.component)
        ai.clearVariantDiscovery()
      }
      const schema = {
        fields: [{ name: "ts", kind: "date" }, { name: "latency_ms", kind: "numeric" }, { name: "endpoint", kind: "categorical" }],
        throughput: "medium", retention: "windowed"
      }
      const streamCap = {
        component: "PublicEntryStreamProbe", family: "custom", importPath: "@acme/charts",
        rubric: { familiarity: 1, accuracy: 5, precision: 5 }, fits: () => null,
        intentScores: { trend: 5 }, buildProps: () => ({ marker: "original" })
      }
      const streamOptions = { allow: [streamCap.component], intent: "trend", minScore: 0 }
      const stream = (entry, opts = streamOptions) =>
        entry.suggestStreamCharts(schema, opts).suggestions.map(s => s.props.marker)
      try {
        results.push(stream(core).length === 0)
        results.push(stream(core, { ...streamOptions, capabilities: [streamCap] })[0] === "original")
        ai.registerStreamChartCapability(streamCap)
        results.push(stream(core)[0] === "original")
        results.push(core.explainStreamCapabilityFit(schema, streamCap.component, streamOptions).status === "suggested")
        results.push(core.suggestStreamDashboard(schema, { ...streamOptions, budget: 1 }).panels[0]?.suggestion.props.marker === "original")
        results.push(!core.suggestCharts(rows, { allow: [streamCap.component], minScore: 0 }).length)
        core.registerStreamChartCapability({ ...streamCap, buildProps: () => ({ marker: "replacement" }) })
        results.push(stream(ai)[0] === "replacement")
        core.unregisterStreamChartCapability(streamCap.component)
        results.push(stream(ai).length === 0)
      } finally {
        ai.unregisterStreamChartCapability(streamCap.component)
        core.unregisterStreamChartCapability(streamCap.component)
      }
      console.log(JSON.stringify(results))
    `
    const { stdout } = await execFileAsync(process.execPath, ["--input-type=module", "--eval", script], {
      cwd: repoRoot, timeout: 30_000,
    })
    expect(JSON.parse(stdout)).toEqual([false, true, true, false, true, false, false, true, true, false, false, true, true, true, true, true, true, true, true])
  }, 30_000)
})
