// Build a downstream application from the three path dependencies. Only the
// temporary consumer gets a manifest. It uses the checkout's cached dependencies.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { closeSync, copyFileSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { rejectedCases, consumerCases, nativeCharts, readingIds } from "../scripts/native-chart-requests.mjs"

const directory = resolve(process.argv[2])
const work = resolve(process.argv[3])
const manifest = readFileSync(join(directory, "SHA256SUMS"), "utf8")
const archive = manifest.split("\n").map(line => line.trim().split(/\s+/)[1]).find(name => name?.endsWith(".tar.gz"))
assert(archive && /^semiotic4-[\w-]+\.tar\.gz$/.test(archive))
execFileSync("tar", ["-xzf", join(directory, archive), "-C", work, "semiotic4/bin"])

const app = join(work, "rust-reader")
mkdirSync(app)
copyFileSync("Cargo.lock", join(app, "Cargo.lock"))
copyFileSync("examples/native-reader.rs", join(app, "main.rs"))
writeFileSync(join(app, "Cargo.toml"), `[workspace]
[package]
name = "chart-reader"
version = "0.0.0"
edition = "2021"
[[bin]]
name = "chart-reader"
path = "main.rs"
[dependencies]
semiotic4-static = { path = ${JSON.stringify(resolve("crates/static"))} }
semiotic4-scatter = { path = ${JSON.stringify(resolve("crates/cli"))} }
semiotic4-network = { path = ${JSON.stringify(resolve("crates/network"))} }
serde_json = "1"
`)
// The combined fixture now exceeds 64 KiB. Cargo can spend minutes compiling
// before the consumer reads stdin. Pass the batch through a file in its
// disposable workspace and leave the ordinary stdin interface unchanged.
const batch = join(app, "cases.json")
writeFileSync(batch, JSON.stringify([...consumerCases, ...rejectedCases]))
const input = openSync(batch, "r")
let results: string[]
try {
  results = execFileSync("cargo", ["run", "--quiet", "--offline", "--manifest-path", join(app, "Cargo.toml")],
    { encoding: "utf8", stdio: [input, "pipe", "inherit"], maxBuffer: 16 * 1024 * 1024 }).trim().split("\n")
} finally {
  closeSync(input)
}
assert.equal(results.length, consumerCases.length + rejectedCases.length)
for (const [i, sample] of rejectedCases.entries()) {
  assert.deepEqual(JSON.parse(results[consumerCases.length + i]), { error: sample.reason })
}
writeFileSync(join(work, "rejections.json"), JSON.stringify(rejectedCases))
assert.deepEqual(Object.keys(readingIds).sort(), Object.keys(nativeCharts).sort())
const expectedIds: Record<string, readonly string[]> = readingIds
const references = consumerCases.map((sample, i) => {
  const { name, component, input, engine } = sample
  const status = "status" in sample ? sample.status : undefined
  const run = (...args: string[]) => JSON.parse(execFileSync(join(work, "semiotic4/bin/semiotic4-" + engine),
    args, { encoding: "utf8", input: JSON.stringify(input) }))
  const frame = run("evidence")
  const page = run("semantics", "1", "1")
  assert.deepEqual(JSON.parse(results[i]), { frame, page }, name + " in-process Rust vs shipped executable")
  assert.equal(frame.evidence.component, input.kind || component, name)
  assert.deepEqual(frame.evidence, frame.semanticScene.evidence, name)
  const table = frame.semanticScene.table
  assert.deepEqual(page.table.rows, [table.rows[1]], name)
  if (status) {
    assert.equal(frame.evidence.direction.status, status, name)
    assert.deepEqual(frame.evidence.xDomain, input.axes.x.extent, name)
    assert.deepEqual(frame.evidence.yDomain, input.axes.y.extent, name)
  } else if (name === component) {
    assert.deepEqual(table.rows.map((row: { id: string }) => row.id), expectedIds[component], name)
  }
  return { name, input, frame, page }
})
writeFileSync(join(work, "references.json"), JSON.stringify(references))
console.log("Direct Rust and native archive agree on " + references.length + " images, scenes and table pages.")
