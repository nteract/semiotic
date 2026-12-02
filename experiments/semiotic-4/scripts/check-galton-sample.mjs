import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { resolve } from "node:path"

const [binary, reference] = process.argv.slice(2)
if (!binary || !reference) throw Error("Usage: node scripts/check-galton-sample.mjs BINARY V3_INSTALLATION")
const load = createRequire(resolve(reference, "package.json"))
assert.equal(load("semiotic/package.json").version, "3.15.0")
const React = load("react")
const { renderToStaticMarkup } = load("react-dom/server")
const { GaltonBoardChart, buildGaltonBoardPhysics } = load("semiotic/physics")

function native(mode, obj) {
  return JSON.parse(execFileSync(resolve(binary), [mode], { input: JSON.stringify(obj), encoding: "utf8" }))
}

function publishedRows(p) {
  const rows = new Map()
  // The released chart invokes its public accessor with the seeded samples.
  renderToStaticMarkup(React.createElement(GaltonBoardChart, {
    simulationMode: "mechanical", size: [320, 180], bins: p.bins, pegRows: p.pegRows,
    mechanicalCount: p.count, seed: p.seed, branchProbability: p.branchProbability,
    valueAccessor(row) { rows.set(row.id, row); return row.value }
  }))
  assert.equal(rows.size, p.count)
  return [...rows.values()]
}

for (const [seed, probability] of [[11, 0.625], [0, 0], [4294967295, 1], [1, 0.3], [12345, 0.5]]) {
  const p = { version: 1, bins: 5, pegRows: 4, count: 5, seed, branchProbability: probability }
  const sample = native("galton-sample", p)
  const rows = publishedRows(p)
  assert.deepEqual(sample.balls.map(b => [b.id, b.pathRights, b.side]),
    rows.map(b => [b.id, b.pathRights, b.side]))
  assert.deepEqual(sample.source.recipe.spec.data, rows.map(({ id, value }) => ({ id, value })))
  // A one-peg board consumes the same PRNG stream one turn per sample, so
  // this independent public API observation exposes every native path bit.
  const singleTurns = publishedRows({ ...p, pegRows: 1, count: p.count * p.pegRows })
  assert.deepEqual(sample.balls.flatMap(b => b.turns), singleTurns.map(b => b.pathRights === 1))
  const layout = buildGaltonBoardPhysics({ data: rows, valueAccessor: "value", valueExtent: [0, p.pegRows],
    bins: p.bins, ballRadius: 4, seed, size: [320,180] })
  const counts = Array(p.bins).fill(0)
  for (const ball of sample.balls) counts[ball.bin]++
  assert.deepEqual(layout.projectionRows.map(d => d.value), counts)
  assert.equal(native("chart", sample.source).bodies.length, p.count)
}
console.log("Mechanical Galton parity passed: 25 published sample records, 100 individual turns and all five histogram projections.")
