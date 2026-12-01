import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"

const { build } = createRequire(import.meta.url)("esbuild")
const bench = fileURLToPath(new URL("./", import.meta.url))
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
export const plot = { width: 480, height: 240 }
export const arms = ["typescript", "wasm", "snapshot"]

export async function installConsumer(work, tarballs) {
  const cache = join(work, "npm-cache")
  const npm = (cwd, ...args) =>
    execFileSync("npm", [...args, "--cache", cache], { cwd, encoding: "utf8" }).trim()
  const control = join(work, "control")
  const consumer = join(work, "consumer")
  await Promise.all([mkdir(control), mkdir(consumer)])
  await writeFile(
    join(control, "package.json"),
    JSON.stringify({ name: "benchmark-control", version: "0.0.0", type: "module", exports: "./index.mjs" })
  )
  await build({
    entryPoints: [join(bench, "browser-control.mts")],
    bundle: true,
    format: "esm",
    target: "es2022",
    outfile: join(control, "index.mjs")
  })
  const controlTar = join(work, npm(control, "pack", "--pack-destination", work, "--silent"))
  await writeFile(
    join(consumer, "package.json"),
    '{"name":"fixed-delivery-consumer","private":true,"type":"module"}'
  )
  npm(
    consumer,
    "install",
    "--offline",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--package-lock=false",
    ...tarballs,
    controlTar
  )
  return { consumer, controlTar }
}

export async function buildDelivery(work, host, snapshot, binary, smoke) {
  const { consumer, controlTar } = await installConsumer(work, [host, snapshot])
  const installed = join(consumer, "node_modules")
  const wasmEntry = join(consumer, "engine.mjs")
  await writeFile(
    wasmEntry,
    'export {loadScatterRuntime as loadBenchRuntime} from "@semiotic-experiment/scatter-host"'
  )
  const files = new Map()
  const publish = (path, data, mime) => {
    const bytes = Buffer.from(data)
    files.set(path, { bytes, encoded: gzipSync(bytes, { level: 9 }), mime, sha256: hash(bytes) })
  }
  // Resolve the entries from the real external consumer with only packed libraries installed.
  for (const file of ["fixed-entry.mjs", "fixed-snapshot.mjs", "fixed-dynamic.mjs"]) {
    await copyFile(join(bench, file), join(consumer, file))
  }
  for (const arm of arms) {
    const bundle = await build({
      entryPoints: [join(consumer, "fixed-entry.mjs")],
      absWorkingDir: consumer,
      alias: {
        "benchmark-delivery": join(consumer, arm === "snapshot" ? "fixed-snapshot.mjs" : "fixed-dynamic.mjs"),
        "benchmark-engine": arm === "typescript" ? "benchmark-control" : wasmEntry
      },
      bundle: true,
      minify: true,
      format: "esm",
      target: "es2022",
      write: false,
      metafile: true
    })
    if (arm === "snapshot") {
      assert.ok(
        !Object.keys(bundle.metafile.inputs).some((path) =>
          /scatter-host|benchmark-control|\.wasm$/.test(path)
        ),
        "engine-free packed graph"
      )
    }
    publish("/" + arm + "/app.js", bundle.outputFiles[0].contents, "text/javascript")
    publish(
      "/" + arm + "/",
      "<!doctype html><meta charset=utf-8><main></main><script type=module src=./app.js></script>",
      "text/html"
    )
  }
  publish(
    "/wasm/semiotic_scatter_wasm.wasm",
    await readFile(join(installed, "@semiotic-experiment/scatter-host/dist/semiotic_scatter_wasm.wasm")),
    "application/wasm"
  )
  const references = {}
  const publicationInputs = new Map()
  const compile = {}
  for (const n of smoke ? [128] : [128, 10000, 50000]) {
    const rows = Array.from({ length: n }, (_, id) => ({ id, x: id, y: (id * 71) % 997 }))
    const dynamic = JSON.stringify({
      version: 2,
      capacity: n,
      plot,
      commands: [{ op: "replace", expectedRevision: 0, rows }]
    })
    const source = { version: 1, sourceRevision: 1, plot, rows }
    for (const arm of ["typescript", "wasm"])
      publish("/" + arm + "/" + n + ".json", dynamic, "application/json")
    const native = (mode, input) => execFileSync(binary, [mode], { input, maxBuffer: 64 * 1024 * 1024 })
    const scene = JSON.parse(native("scene", dynamic))
    assert.equal(scene.marks.length, n)
    references[n] = {
      marks: scene.marks,
      viewport: scene.presentation.viewport,
      plotRect: scene.presentation.plotRect
    }
    for (const variant of n === 128 ? [false, true] : [false]) {
      const key = n + (variant ? "-variants" : "")
      const request = { version: 1, source, viewportPolicy: variant ? "variants" : "fixed" }
      if (variant)
        request.variants = [
          { minWidth: 0, plot: { width: 320, height: 160 } },
          { minWidth: 520, plot }
        ]
      const input = JSON.stringify(request)
      publicationInputs.set("/snapshot/" + key + ".json", input)
      const warmups = smoke ? 0 : 2
      const runs = smoke ? 1 : 10
      const samples = []
      let output, digest
      for (let i = -warmups; i < runs; i++) {
        const start = performance.now()
        output = native("compile", input)
        const ms = performance.now() - start
        if (i >= 0) samples.push(ms)
        const sha = hash(output)
        if (digest) assert.equal(sha, digest, "deterministic compile")
        digest = sha
      }
      publish("/snapshot/" + key + ".json", output, "application/json")
      compile[key] = {
        inputBytes: Buffer.byteLength(input),
        inputSha256: hash(input),
        artifactSha256: digest,
        elapsedMs: samples
      }
    }
  }
  const probe = await build({
    stdin: {
      contents:
        'import { loadArtifact } from "@semiotic-experiment/snapshot"; window.validateArtifact = loadArtifact',
      resolveDir: consumer
    },
    bundle: true,
    minify: true,
    format: "iife",
    target: "es2022",
    write: false
  })
  return {
    files,
    references,
    compile,
    publicationInputs,
    validationProbe: probe.outputFiles[0].text,
    packages: {
      control: hash(await readFile(controlTar)),
      dynamic: hash(await readFile(host)),
      snapshot: hash(await readFile(snapshot)),
      native: hash(await readFile(binary))
    }
  }
}
