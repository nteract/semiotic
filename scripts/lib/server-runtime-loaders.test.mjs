import assert from "node:assert/strict"
import { test } from "node:test"
import { resolve } from "node:path"
import { build, transform } from "esbuild"
import { serverRuntimeLoadersPlugin } from "./server-runtime-loaders.mjs"

async function loadRegistry(name) {
  let load
  serverRuntimeLoadersPlugin().setup({
    onLoad(_filter, callback) {
      load = callback
    }
  })
  const result = await load({ path: resolve(`src/components/stream/${name}.ts`) })
  assert.doesNotMatch(result.contents, /\bimport\("\.\//)
  const { code } = await transform(result.contents, {
    loader: "ts",
    format: "esm"
  })
  return import(`data:text/javascript,${encodeURIComponent(code)}`)
}

/** A registry that imports the shared slot helper: bundle it, as the server build does. */
async function loadBundledRegistry(name) {
  const result = await build({
    entryPoints: [resolve(`src/components/stream/${name}.ts`)],
    bundle: true,
    format: "esm",
    write: false,
    logLevel: "silent",
    plugins: [serverRuntimeLoadersPlugin()]
  })
  const code = result.outputFiles[0].text
  // The engine's chunk is replaced, not bundled: nothing imports it.
  assert.doesNotMatch(code, /\bimport\(/)
  return import(`data:text/javascript,${encodeURIComponent(code)}`)
}

test("server perspective engines require registration and retain registered identities", async () => {
  const registry = await loadRegistry("networkPerspectiveLoader")
  await assert.rejects(
    registry.loadNetworkPerspectiveEngine(),
    /synchronous engine registration/
  )
  await assert.rejects(
    registry.preloadNetworkPerspectiveExtras(),
    /synchronous engine registration/
  )
  const engine = { project: () => "projected" }
  const extras = { grid: () => "grid" }
  registry.provideNetworkPerspectiveEngine(engine)
  registry.provideNetworkPerspectiveExtras(extras)
  await registry.loadNetworkPerspectiveEngine()
  await registry.preloadNetworkPerspectiveExtras()
  assert.equal(registry.getNetworkPerspectiveEngine(), engine)
  assert.equal(registry.getNetworkPerspectiveExtras(), extras)
})

test("server XY transitions resolve the installed engine without an asynchronous import", async () => {
  const registry = await loadBundledRegistry("pipelineTransitionEngine")
  await assert.rejects(
    registry.loadXYTransitionEngine(),
    /synchronous engine registration/
  )
  const engine = { advanceTransition: () => true }
  registry.provideXYTransitionEngine(engine)
  assert.equal(await registry.loadXYTransitionEngine(), engine)
  assert.equal(registry.getXYTransitionEngine(), engine)
})

test("server ordinal transitions resolve the installed engine without an asynchronous import", async () => {
  const registry = await loadBundledRegistry("ordinalTransitionEngine")
  assert.equal(registry.getOrdinalTransitionEngine(), null)
  await assert.rejects(registry.ordinalTransitions.load(), /synchronous engine registration/)
  const engine = { advanceTransition: () => true }
  registry.ordinalTransitions.provide(engine)
  assert.equal(await registry.ordinalTransitions.load(), engine)
  assert.equal(registry.getOrdinalTransitionEngine(), engine)
})

test("server network intros resolve the installed engine without an asynchronous import", async () => {
  const registry = await loadBundledRegistry("networkIntroEngine")
  assert.equal(registry.getNetworkIntroEngine(), null)
  await assert.rejects(registry.networkIntros.load(), /synchronous engine registration/)
  const engine = { arm: () => true }
  registry.networkIntros.provide(engine)
  assert.equal(await registry.networkIntros.load(), engine)
  assert.equal(registry.getNetworkIntroEngine(), engine)
})

test("static pattern rendering uses the registered SVG engine", async () => {
  const registry = await loadBundledRegistry("fillPattern/runtime")
  const svg = { render() {}, bodyRegion() {} }
  registry.installFillPatternSVGEngine(svg)
  assert.equal(registry.fillPatternSVGEngineOrLoad(), svg)
})
