import { cp, mkdir, readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

if (process.argv.length !== 3) throw Error("Usage: node build.mjs <new-directory>")
const source = dirname(fileURLToPath(import.meta.url))
const out = resolve(process.argv[2])
const { chart, profile, assets } = JSON.parse(await readFile(join(source, "integration.json"), "utf8"))
const files = ["index.html"]
let runtime
if (profile === "snapshot") {
  const entry = fileURLToPath(import.meta.resolve("@semiotic-experiment/snapshot/framework"))
  runtime = dirname(entry)
  files.push("delivery.json", ...assets)
} else if (profile === "dynamic") {
  const pkg =
    chart === "scatter" ? "@semiotic-experiment/scatter-host/framework" : "@semiotic-experiment/static-host"
  runtime = dirname(fileURLToPath(import.meta.resolve(pkg)))
  files.push("request.json", "animation.json")
}
if (runtime) files.push("client.js", "chart.js")
await mkdir(dirname(out), { recursive: true })
await mkdir(out)
for (const file of files) await cp(join(source, file), join(out, file))
const browserFiles = { recursive: true, filter: (path) => !path.endsWith(".d.ts") }
if (runtime) await cp(runtime, join(out, "runtime"), browserFiles)
if (profile === "dynamic") {
  const motion = fileURLToPath(import.meta.resolve("@semiotic-experiment/host-core/motion.wasm"))
  await cp(dirname(motion), join(out, "host-core"), browserFiles)
}
