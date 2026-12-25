/** Executed from an isolated npm consumer containing one release tarball and the tarballs it depends on. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const [name, snapshotFile] = process.argv.slice(2)
const wasm = async (specifier: string) => WebAssembly.compile(readFileSync(new URL(import.meta.resolve(specifier))))

switch (name) {
  case "snapshot": {
    const { loadArtifact, mountSnapshot } = await import("@semiotic-experiment/snapshot")
    const artifact = await loadArtifact(readFileSync(snapshotFile))
    assert.equal(typeof mountSnapshot, "function")
    assert.equal(artifact.variants.length, 2)
    assert.equal(artifact.semantics.labels.title, "Morning bike trips")
    break
  }
  case "host-core": {
    const { HostError } = await import("@semiotic-experiment/host-core/core/errors.js")
    assert.equal(typeof HostError, "function")
    const motion = await wasm("@semiotic-experiment/host-core/motion.wasm")
    assert(WebAssembly.Module.exports(motion).some(item => item.name === "motion_call"))
    break
  }
  case "static-host": {
    const { loadStaticEvidenceRenderer } = await import("@semiotic-experiment/static-host")
    const render = await loadStaticEvidenceRenderer(await wasm("@semiotic-experiment/static-host/engine.wasm"))
    const frame = render({ version: 4, chart: "bar", plot: { width: 320, height: 140 },
      rows: [{ id: "a", category: "East", value: 4 }, { id: "b", category: "West", value: null }] })
    assert.equal(frame.evidence.markCount, 1)
    assert.equal(frame.semanticScene.evidence.omittedRowCount, 1)
    assert.match(frame.svg, /data-source-id="a"/)
    break
  }
  case "communication": {
    const { chartCapabilities, frameCapabilities, translateChart } = await import("@semiotic-experiment/communication")
    assert(chartCapabilities().some((chart: { component: string }) => chart.component === "ConnectedScatterplot"))
    assert(frameCapabilities().some((frame: { id: string }) => frame.id === "flows"))
    assert.equal(typeof translateChart, "function")
    const { execFileSync } = await import("node:child_process")
    const registry = JSON.parse(execFileSync("node_modules/.bin/semiotic4-communicate", ["capabilities"], { encoding: "utf8" }))
    assert.deepEqual(registry.charts, chartCapabilities())
    break
  }
  case "stream-primitives": {
    const { createRetention } = await import("@semiotic-experiment/stream-primitives/retention")
    const owner = await createRetention(2, { source: await wasm("@semiotic-experiment/stream-primitives/retention.wasm") })
    try {
      for (const id of [1, 2, 3]) owner.append(id)
      assert.deepEqual(owner.snapshot().ids, [2, 3])
    } finally { owner.dispose() }
    break
  }
  default: throw new Error("Unknown packaged consumer " + name)
}
