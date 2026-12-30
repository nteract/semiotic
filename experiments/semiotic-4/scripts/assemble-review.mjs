// Assemble only artifacts from one workflow run, then exercise the same
// local server and entry points the facilitator will use.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const [source, destination] = process.argv.slice(2)
const kit = resolve(destination)
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
await mkdir(kit)
for (const [from, to] of [["documentation", "reader"], ["regional-observer", "facilitator"],
  ["regional-upgrade/author", "author"], ["regional-upgrade/plain", "profile"], ["shipment-review", "advanced"]])
  await cp(join(source, "semiotic-4-" + from), join(kit, to), { recursive: true })
await cp(new URL("../examples/frameworks/shipments", import.meta.url), join(kit, "shipment"), { recursive: true })
for (const file of ["preview.mjs", "README.md"])
  await cp(new URL("../examples/review-kit/" + file, import.meta.url), join(kit, file))
const observer = join(kit, "facilitator")
assert.equal((await readFile(join(observer, "BUILD.txt"), "utf8")).trim(), revision)
assert.equal((await readdir(join(kit, "author/packages"))).length, 5)
await writeFile(join(kit, "author/BUILD.txt"), revision + "\n")
await writeFile(join(kit, "shipment/BUILD.txt"), revision + "\n")
const { preview } = await import(pathToFileURL(join(kit, "author/serve.mjs")))
for (const folder of ["reader", "profile", "advanced/vue", "advanced/angular", "advanced/svelte", "advanced/web-components"]) {
  const reader = folder === "reader"
  const server = await preview(join(kit, folder), { reader, port: 0 })
  try {
    const origin = "http://127.0.0.1:" + server.address().port
    const route = reader ? "/features/linked-charts?reading=regional" : folder === "profile" ? "/profile.html" : "/"
    const response = await fetch(origin + route)
    assert.equal(response.status, 200)
    assert.match(await response.text(), /<html/i)
    for (const path of ["/facilitator/BUILD.txt", "/%2e%2e%2ffacilitator/regional-session.html", "/author/README.md"])
      assert.equal((await fetch(origin + path)).status, 404)
  } finally {
    server.closeAllConnections()
    server.close()
  }
}
