import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const [experiment, generated, mode] = process.argv.slice(2)
const source = join(experiment, "packages/layout-feed/attachment.mjs")
const original = readFileSync(source, "utf8")
const begin = "// Generated from verification/attachment/Attachment.lean. Begin transitions.\n"
const end = "// End generated transitions."
assert.equal(original.split(begin).length, 2)
assert.equal(original.split(end).length, 2)
const start = original.indexOf(begin) + begin.length
const finish = original.indexOf(end)
assert(start <= finish)
const table = readFileSync(generated, "utf8")
if (mode === "--write") writeFileSync(source, original.slice(0, start) + table + original.slice(finish))
else assert.equal(original.slice(start, finish), table, "Regenerate with bash verification/attachment/check.sh --write")

const owner = readFileSync(source)
for (const framework of ["angular", "react", "vue"]) {
  const adapter = join(experiment, "packages", framework, "src/attachment.mjs")
  assert(readFileSync(adapter).equals(owner), framework + " packages the checked lifecycle")
}
