// Copied to the clean installation. Every import and WASM binary resolves there.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { fromV3Chart } from "@semiotic/migrate/v3"

const mode = process.argv[2]
const previous = "@semiotic-experiment/static-host"
const current = "@semiotic/static-host"
async function renderer(name) {
  const { loadStaticRenderer } = await import(name)
  const bytes = await readFile(new URL(import.meta.resolve(name + "/engine.wasm")))
  return loadStaticRenderer(await WebAssembly.compile(bytes))
}
const old = mode !== "current" && await renderer(previous)
const modern = mode !== "published" && await renderer(current)
for (const name of ["react", "@semiotic/react/static", "@semiotic/scatter-host", ...(!old ? [previous] : []),
  ...(!modern ? [current] : [])]) {
  assert.throws(() => import.meta.resolve(name), { code: "ERR_MODULE_NOT_FOUND" })
}

const readings = []
for (const corrected of [false, true]) {
  const line = [{ id: "first", x: 1, y: 0 }, { id: "refund", x: 2, y: corrected ? -7 : -5 }, { id: "last", x: 3, y: 10 }]
  const bars = [{ id: "North", category: "North", value: corrected ? 155 : 150 },
    { id: "South", category: "South", value: corrected ? 147 : 154 }]
  for (const [chart, rows] of [["line", line], ["bar", bars]]) {
    // Recorded version 3 wire subset. These inputs have no legend, no
    // reordering and one value per category. Keep the original wire intact.
    const original = { version: 3, chart, rows, plot: { width: 320, height: 180 } }
    const request = fromV3Chart(chart === "line" ? "LineChart" : "BarChart", { data: rows }, { plot: original.plot })
    const check = frame => {
      assert.deepEqual(frame.scene.rows, rows)
      assert.equal(frame.scene[chart === "line" ? "segments" : "bars"].length, chart === "line" ? 1 : 2)
      for (const { id } of rows) assert.ok(frame.svg.includes('data-source-id="' + id + '"'))
      return frame.scene.rows
    }
    if (old) {
      // A plain vertical bar with an explicit plot still works. The old
      // engines refuse sort, even on already ordered line data.
      if (chart === "bar") check(old(request))
      const ordered = chart === "line" ? request : fromV3Chart("BarChart", { data: rows, sort: "desc" }, { plot: original.plot })
      assert.throws(() => old(ordered), { message: "invalidInput" })
      assert.throws(() => old({ ...original, units: { [chart === "bar" ? "value" : "y"]: { currency: "USD" } } }),
        { message: "invalidInput" })
    }
    if (chart === "line") {
      const stepped = { ...original, curve: "stepAfter" }
      if (old) assert.throws(() => old(stepped), { message: "invalidInput" })
      if (modern) {
        const frame = modern(stepped)
        check(frame)
        assert.equal(frame.scene.curve, stepped.curve)
      }
    }
    const baseline = old && check(old(original))
    if (modern) {
      check(modern(original))
      readings.push(check(modern(request)))
    } else readings.push(baseline)
  }
}
console.log(JSON.stringify(readings))
