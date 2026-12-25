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
    // The version 3 wire the released hosts read, kept as it was recorded,
    // and the same members as the current host reads them. These inputs have
    // no legend, no reordering and one value per category.
    const recorded = { version: 3, chart, rows, plot: { width: 320, height: 180 } }
    const original = { ...recorded, version: 4 }
    const request = fromV3Chart(chart === "line" ? "LineChart" : "BarChart", { data: rows }, { plot: original.plot })
    const check = frame => {
      assert.deepEqual(frame.scene.rows, rows)
      assert.equal(frame.scene[chart === "line" ? "segments" : "bars"].length, chart === "line" ? 1 : 2)
      for (const { id } of rows) assert.ok(frame.svg.includes('data-source-id="' + id + '"'))
      return frame.scene.rows
    }
    if (old) {
      // The released engines read version 3 alone, so they refuse what the
      // converter writes today and members they never had.
      assert.throws(() => old(request))
      assert.throws(() => old({ ...recorded, units: { [chart === "bar" ? "value" : "y"]: { currency: "USD" } } }),
        { message: "invalidInput" })
    }
    if (chart === "line") {
      const stepped = { ...original, curve: "stepAfter" }
      if (old) assert.throws(() => old({ ...recorded, curve: "stepAfter" }), { message: "invalidInput" })
      if (modern) {
        const frame = modern(stepped)
        check(frame)
        assert.equal(frame.scene.curve, stepped.curve)
      }
    }
    const baseline = old && check(old(recorded))
    if (modern) {
      check(modern(original))
      readings.push(check(modern(request)))
    } else readings.push(baseline)
  }
}
console.log(JSON.stringify(readings))
