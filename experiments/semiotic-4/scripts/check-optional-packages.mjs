import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { gzipSync } from "node:zlib"

const { build } = createRequire(import.meta.url)("esbuild")
if (process.argv.length !== 3) throw Error("Usage: node scripts/check-optional-packages.mjs <packed-directory>")
const packages = resolve(process.argv[2])
const work = await mkdtemp(join(tmpdir(), "semiotic4-optional-packages-"))
const scope = "@semiotic-experiment/"
const manifests = new Map()
const unpack = (...args) => execFileSync("tar", args, { encoding: "utf8" })

async function bundle(entry, feature) {
  const result = await build({
    stdin: { contents: `export * from ${JSON.stringify(scope + entry)}`, resolveDir: work },
    format: "esm", platform: "browser", bundle: true, write: false, metafile: true,
    external: ["react", "vue", "@angular/core"]
  })
  const included = new Set(Object.keys(result.metafile.inputs).flatMap(path => {
    const name = path.match(/@semiotic-experiment\/([^/]+)\//)?.[1]
    return name ? [name] : []
  }))
  const expected = [entry.split("/")[0], ...(feature ? [feature] : [])]
  assert.deepEqual([...included].sort(), [...new Set(expected)].sort(), entry + " packed import graph")
  assert.equal(result.outputFiles.length, 1)
  const source = result.outputFiles[0].text
  if (feature) {
    const selected = feature === "scatter-host" ? "scatter" : "static"
    assert.ok(source.includes("semiotic_" + selected + "_wasm.wasm"), entry + " loads its own asset")
    assert.ok(!source.includes(selected === "static" ? "semiotic_scatter_wasm" : "semiotic_static_wasm"))
  } else {
    assert.ok(!/\.wasm\b|from ["']react["']/.test(source), "converter has no runtime framework or engine import")
  }
}

try {
  const names = ["static-host", "scatter-host", "scatter-react", "scatter-vue", "scatter-angular", "source-emitter"]
  for (const name of names) {
    const file = join(packages, "semiotic-experiment-" + name + "-0.0.0-experiment.tgz")
    const paths = unpack("-tzf", file).trim().split("\n")
    const dir = join(work, "node_modules", scope + name)
    await mkdir(dir, { recursive: true })
    unpack("-xzf", file, "-C", dir, "--strip-components", "1")
    const manifest = JSON.parse(await readFile(join(dir, "package.json")))
    assert.equal(manifest.name, scope + name)
    assert.equal(manifest.private, true)
    assert.deepEqual(manifest.dependencies ?? {}, {}, name + " runtime npm dependencies")
    manifests.set(name, manifest)
    const files = paths.filter(path => path.endsWith(".wasm"))
    if (name.endsWith("-host")) {
      const feature = name.split("-")[0]
      assert.deepEqual(files.sort(), ["package/dist/semiotic_" + feature + "_wasm.wasm", "package/dist/semiotic_motion.wasm"].sort())
      const motion = await WebAssembly.compile(await readFile(join(dir, "dist/semiotic_motion.wasm")))
      assert.deepEqual(WebAssembly.Module.imports(motion), [])
      assert.ok(WebAssembly.Module.exports(motion).some(item => item.name === "motion_call"))
      const bytes = await readFile(join(dir, manifest.exports["./engine.wasm"]))
      for (const asset of ["frame-vocabulary", "intent-vocabulary", "chart-capabilities"]) {
        const authoringJson = await readFile(new URL("../contracts/" + asset + ".json", import.meta.url))
        assert.ok(!bytes.includes(authoringJson), name + " embeds the full " + asset + " registry")
      }
      const module = await WebAssembly.compile(bytes)
      assert.deepEqual(WebAssembly.Module.imports(module), [])
      const exports = WebAssembly.Module.exports(module).map(symbol => symbol.name)
      assert.ok(exports.includes(feature + "_abi_version"))
      assert.ok(!exports.some(symbol => symbol.startsWith(feature === "static" ? "scatter_" : "static_")))
      console.log(`${name}: ${bytes.length} WASM bytes, ${gzipSync(bytes).length} gzip bytes`)
    } else assert.deepEqual(files, [], name + " contains no binary")
  }
  for (const kind of ["react", "vue", "angular"]) {
    const entry = "scatter-" + kind
    for (const host of ["scatter-host", "static-host"]) {
      assert.equal(manifests.get(entry).peerDependenciesMeta[scope + host].optional, true)
    }
    await bundle(entry, "scatter-host")
    await bundle(entry + "/static", "static-host")
    await bundle(entry + "/line", "static-host")
    await bundle(entry + "/scatterplot", "scatter-host")
  }
  await bundle("scatter-react/v3", "static-host")
  await bundle("scatter-react/v3-profile")
  for (const [crate, absent] of [["semiotic-scatter-wasm", "semiotic4-static"], ["semiotic-static-wasm", "semiotic4-scatter"]]) {
    const tree = execFileSync("cargo", ["tree", "--locked", "--target", "wasm32-unknown-unknown", "-p", crate, "--prefix", "none"], { encoding: "utf8" })
    assert.ok(!tree.includes(absent), crate + " unexpectedly depends on " + absent)
  }
  // Both author-facing engines produce intent receipts from frame evidence.
  // Keep the underlying scatter geometry crate and the native recommender separate.
  for (const crate of ["semiotic-scatter", "semiotic4-scatter", "semiotic-scatter-wasm", "semiotic-static-wasm"]) {
    const features = execFileSync("cargo", ["tree", "--locked", "-p", crate, "-i", "semiotic-chart-core",
      "-e", "features", ...(crate.endsWith("-wasm") ? ["--target", "wasm32-unknown-unknown"] : [])],
    { encoding: "utf8" })
    for (const feature of ["frames", "intent"]) {
      assert.equal(features.includes('semiotic-chart-core feature "' + feature + '"'), crate !== "semiotic-scatter", crate + " " + feature)
    }
    assert.ok(!features.includes('semiotic-chart-core feature "recommend"'), crate + " includes the chart recommender")
  }
  console.log("Six packed modules checked. All adapter entries resolve only their selected host.")
} finally {
  await rm(work, { recursive: true, force: true })
}
