import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { compareRouting, ledgerSuite, scoreLedgers } from "./lib/v4-ledger-eval.mjs"

const [command, path, set] = process.argv.slice(2)
const suite = ledgerSuite(set)
if (command === "prepare" && path) {
  const { default: sharp } = await import("sharp")
  const binary = process.env.SEMIOTIC4_STATIC_BIN ??
    fileURLToPath(new URL("../experiments/semiotic-4/target/debug/semiotic4-static", import.meta.url))
  const images = {}
  for (const ledger of suite.ledgers) {
    for (const stage of ["before", "after"]) {
      const { chart, evidence } = ledger[stage]
      const frame = JSON.parse(execFileSync(binary, ["evidence"], { input: JSON.stringify(chart) }))
      const totals = evidence.totals.map(row => [row.category, row.value])
      assert.deepEqual(frame.semanticScene.table.rows.map(row => row.cells), totals)
      assert.equal(frame.evidence.markCount, totals.length)
      const [min, max] = chart.axes.x.extent
      assert.equal(min, 0, "The ledger bars start at zero")
      assert.ok(max > min)
      assert.deepEqual(frame.evidence.xDomain, [min, max])
      assert.equal(frame.evidence.plot.width, chart.plot.width)
      for (const { id, shape, cells } of frame.semanticScene.table.rows) {
        assert.equal(id, cells[0])
        assert.equal(shape.kind, "rect")
        assert.equal(shape.x, 0)
        assert.ok(Math.abs(shape.width - chart.plot.width * cells[1] / max) < 1e-6)
        assert.ok(frame.svg.includes('data-source-id="' + id + '"'))
      }
      assert.equal(frame.evidence.annotationCount, totals.length)
      const bytes = await sharp(Buffer.from(frame.svg), { density: 144 }).flatten({ background: "white" }).png().toBuffer()
      images[ledger.id + "-" + stage + ".png"] = bytes
    }
  }
  await mkdir(path, { recursive: true })
  const sha256 = {}
  for (const [name, bytes] of Object.entries(images)) {
    await writeFile(join(path, name), bytes)
    sha256[name] = createHash("sha256").update(bytes).digest("hex")
  }
  await writeFile(join(path, "jobs.json"), JSON.stringify({ ...suite.queue, sha256 }, null, 2) + "\n")
  console.log("Prepared", suite.queue.jobs.length, "jobs with fixture revision", suite.queue.fixtureRevision)
} else if (["score", "compare"].includes(command) && path) {
  const results = JSON.parse(await readFile(path, "utf8"))
  const evaluate = command === "score" ? scoreLedgers : compareRouting
  console.log(JSON.stringify(evaluate(results, suite), null, 2))
} else {
  throw new Error("Use prepare <directory> or score|compare <responses.json> [original|holdout|challenge]")
}
