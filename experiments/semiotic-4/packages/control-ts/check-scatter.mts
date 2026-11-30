import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { prepareScatter } from "./scatter.mts"
import type { ScatterError, ScatterInputRow, ScatterPlot, ScatterScene } from "./scatter.mts"

interface Fixture {
  name: string
  rows: ScatterInputRow[]
  expected: Pick<ScatterScene, "xDomain" | "yDomain" | "marks" | "omissions"> | ScatterError
}

const fixturePath = new URL("../../fixtures/scatter-coordinates.json", import.meta.url)
const fixture: {
  version: number
  plot: ScatterPlot
  cases: Fixture[]
  hostOnly: {
    rows: ScatterInputRow[]
    substituteField: "x" | "y"
    eachValue: ("NaN" | "+Infinity" | "-Infinity")[]
    expected: ScatterError
  }
} = JSON.parse(readFileSync(fixturePath, "utf8"))
const sourceRevision = 27
assert.equal(fixture.version, 1)
assert.ok(fixture.cases.length > 0)

for (const { name, rows, expected } of fixture.cases) {
  test(name, () => {
    const before = structuredClone(rows)
    const result = prepareScatter(rows, fixture.plot, sourceRevision)
    assert.deepEqual(rows, before)
    if ("error" in expected) {
      assert.deepEqual(result, expected)
      return
    }
    assert.ok(!("error" in result))
    assert.deepEqual(result.plot, fixture.plot)
    assert.equal(result.sourceRevision, sourceRevision)
    assert.deepEqual(result.xDomain, expected.xDomain)
    assert.deepEqual(result.yDomain, expected.yDomain)
    assert.deepEqual(result.omissions, expected.omissions)
    const semanticValue = (v: unknown) => v === 0 ? 0 : v ?? null
    assert.deepEqual(result.rows, rows.map(({ id, x, y }) => ({ id, x: semanticValue(x), y: semanticValue(y) })))
    assert.equal(result.marks.length, expected.marks.length)
    for (const [i, [id, cx, cy]] of result.marks.entries()) {
      const [expectedId, expectedX, expectedY]: [number, number, number] = expected.marks[i]
      assert.equal(id, expectedId)
      assert.ok(cx >= 0 && cx <= fixture.plot.width && Math.abs(cx - expectedX) <= 1e-9)
      assert.ok(cy >= 0 && cy <= fixture.plot.height && Math.abs(cy - expectedY) <= 1e-9)
      assert.ok(!Object.is(cx, -0) && !Object.is(cy, -0))
    }
  })
}

test("host-only nonfinite coordinates match the portable rejection", () => {
  const values = { NaN, "+Infinity": Infinity, "-Infinity": -Infinity }
  const { rows, eachValue, substituteField, expected } = fixture.hostOnly
  for (const key of eachValue) {
    const input = rows.map(row => ({ ...row, [substituteField]: values[key] }))
    assert.deepEqual(prepareScatter(input, fixture.plot, sourceRevision), expected)
  }
})

test("plot rejection precedes row admission, and duplicate detection precedes coordinate checks", () => {
  const rows = [{ id: 0 }, { id: 0, x: NaN }]
  for (const value of [0, -3, NaN, Infinity]) {
    for (const axis of ["width", "height"]) {
      assert.deepEqual(prepareScatter(rows, { ...fixture.plot, [axis]: value }, 1), { error: "invalidPlot" })
    }
  }
  assert.deepEqual(prepareScatter(rows, fixture.plot, 1), { error: "duplicateId", id: 0 })
  assert.deepEqual(prepareScatter([{ id: 2, x: undefined, y: false }, ...rows], fixture.plot, 1),
    { error: "invalidCoordinate", id: 2, field: "x" })
  assert.deepEqual(prepareScatter([{ id: 0, x: null, y: false }], fixture.plot, 1),
    { error: "invalidCoordinate", id: 0, field: "y" })
})

test("normalization admits only u32 handles and revisions", () => {
  for (const invalid of [-1, 0.5, 2 ** 32, NaN, Infinity]) {
    assert.throws(() => prepareScatter([{ id: invalid }], fixture.plot, 0), TypeError)
    assert.throws(() => prepareScatter([], fixture.plot, invalid), TypeError)
  }
  const input = [{ id: -0, x: 0 }, { id: 2 ** 32 - 1, x: 2, y: 3 }]
  const scene = prepareScatter(input, fixture.plot, -0)
  assert.ok(!("error" in scene))
  assert.equal(scene.sourceRevision, 0)
  assert.deepEqual(scene.rows, [{ id: 0, x: 0, y: null }, { id: 2 ** 32 - 1, x: 2, y: 3 }])
  input[0].x = 9
  assert.equal(scene.rows[0].x, 0)
})

test("a representable pixel survives underflow of the unit-range fraction", () => {
  const extent = Number.MAX_VALUE
  const tiny = Number.MIN_VALUE
  const rows = [{ id: 0, x: 0, y: 0 }, { id: 1, x: tiny, y: -tiny }, { id: 2, x: extent, y: -extent }]
  const scene = prepareScatter(rows, { width: extent, height: extent }, 0)
  assert.ok(!("error" in scene))
  assert.deepEqual(scene.marks, [[0, 0, 0], [1, tiny, tiny], [2, extent, extent]])
})
