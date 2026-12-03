import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { loadInteraction } from "@semiotic-experiment/static-host"
import { createTransactionalFeed } from "../layout-feed/transaction.mjs"

const root = new URL("../../", import.meta.url)
const network = await readFile(process.env.SEMIOTIC_NETWORK_WASM ?? new URL("target/wasm32-unknown-unknown/release/examples/network_author.wasm", root))
const bounds = await loadInteraction(await WebAssembly.compile(await readFile(new URL("./dist/semiotic_static_wasm.wasm", import.meta.url))))
for (const fixture of ["dag-optimal", "treemap-optimal"]) {
  test("measures authored-to-optimized movement for the real " + fixture + " scene", async () => {
    const graph = JSON.parse(await readFile(new URL("fixtures/network/" + fixture + ".json", root)))
    const feed = await createTransactionalFeed({ ...graph, includeScene: true }, { source: network })
    const { authoredScene, scene } = feed.snapshot()
    const stability = bounds.networkStability(authoredScene, scene)
    assert.equal(stability.matched, scene.nodes.length)
    assert.equal(stability.entered + stability.exited, 0)
    const sum = scene.nodes.reduce((distance, node) => {
      const prior = authoredScene.nodes.find(other => other.id === node.id)
      return distance + Math.hypot(node.x - prior.x, node.y - prior.y)
    }, 0)
    assert.ok(Math.abs(sum - stability.totalDisplacement) <= 1e-8)
    assert.equal(bounds.networkStability(scene, scene).totalAreaChange, 0)
    feed.dispose()
  })
}
