import assert from "node:assert/strict"
import test from "node:test"
import { prepareBoxPlot } from "../layout-feed/box-plot.mjs"

const fields = { idField: "order", categoryField: "region", valueField: "amount", unit: "USD", revision: 1 } as const
const orders = [
  { order: "Retail", region: "South", amount: 20 },
  { order: "Store", region: "South", amount: 28 },
  { order: "Wholesale", region: "South", amount: 80 },
  { order: "Web", region: "South", amount: 26 },
  { order: "Refund", region: "North", amount: -5 },
  { order: "Pending", region: "North", amount: null },
  { order: "Gift", region: "North", amount: 0 },
]

test("box ranks, outliers and exclusions follow order IDs across a correction", () => {
  const before = prepareBoxPlot({ ...fields, data: orders })
  const [south, north] = before.trace.groups
  assert.equal(before.trace.unit, "USD")
  assert.equal(before.trace.revision, 1)
  assert.deepEqual(south.sourceIds, ["Retail", "Store", "Wholesale", "Web"])
  assert.equal(south.count, 4)
  assert.deepEqual(south.median, { markId: '["median",["South"]]', value: 27, sourceIds: ["Store", "Web"] })
  assert.deepEqual(south.quartiles.q1, { value: 24.5, sourceIds: ["Retail", "Web"] })
  assert.deepEqual(south.quartiles.q3, { value: 41, sourceIds: ["Store", "Wholesale"] })
  assert.equal(south.whisker.upper.value, 28)
  assert.deepEqual(south.outliers, [{ markId: '["outlier",["South","Wholesale"]]', sourceId: "Wholesale", value: 80 }])
  assert.equal(north.median.value, -2.5)
  assert.equal(before.trace.inputs[5].omission, "missingValue")
  const corrected = orders.map(row => row.order === "Refund" ? { ...row, amount: -7, region: "South" } : row)
  const after = prepareBoxPlot({ ...fields, data: corrected, revision: 2 })
  assert.equal(after.trace.revision, 2)
  const [changed, single] = after.trace.groups
  assert.deepEqual(changed.median, { markId: south.median.markId, value: 26, sourceIds: ["Web"] })
  assert.equal(changed.count, 5)
  assert.deepEqual(changed.outliers.map(row => row.sourceId), ["Wholesale", "Refund"])
  assert.deepEqual(single.median.sourceIds, ["Gift"])
  assert.equal(single.median.value, 0)
  assert.deepEqual(after.data.groups[1], { id: "North", samples: [{ id: "Gift", value: 0 }] })
  assert.equal(before.data.groups[1].samples[0].value, -5)
})

test("ties retain every matching ID, including at the inclusive fences", () => {
  const region = 'one,["two"]'
  const data = [-3, 0, 0, 0, 2, 2, 2, 5, 6].map((amount, i) => ({ region, order: String(i), amount }))
  const [group] = prepareBoxPlot({ ...fields, data }).trace.groups
  assert.deepEqual(group.median.sourceIds, ["4", "5", "6"])
  assert.deepEqual(group.quartiles.q1.sourceIds, ["1", "2", "3"])
  assert.deepEqual(group.whisker.lower.sourceIds, ["0"])
  assert.deepEqual(group.whisker.upper.sourceIds, ["7"])
  assert.deepEqual(group.outliers.map(row => JSON.parse(row.markId)), [["outlier", [region, "8"]]])
})

test("empty selections and missing-only categories have no fabricated boxes", () => {
  for (const includeIds of [[], ["Pending"]]) {
    const { data, trace } = prepareBoxPlot({ ...fields, data: orders, includeIds })
    assert.deepEqual(data.groups, [])
    assert.deepEqual(trace.groups, [])
    assert.deepEqual(trace.inputs.map(row => row.omission),
      orders.map(row => includeIds.includes(row.order) ? "missingValue" : "filtered"))
  }
})

test("filtering the first source row preserves category order and the requested inset", () => {
  const data = [orders[0], orders[4], orders[1]]
  const result = prepareBoxPlot({ ...fields, data, includeIds: ["Refund", "Store"], inset: 8 })
  assert.equal(result.data.inset, 8)
  assert.deepEqual(result.data.groups.map(group => group.id), ["South", "North"])
  assert.deepEqual(result.trace.groups.map(group => group.median.sourceIds), [["Store"], ["Refund"]])
})

test("reject ambiguous joins, malformed measurements and inputs outside solver limits", () => {
  const input = { ...fields, data: orders }
  assert.throws(() => prepareBoxPlot({ ...input, inset: -1 }), /inset/)
  assert.throws(() => prepareBoxPlot({ ...input, revision: 1.5 }), /revision/)
  assert.throws(() => prepareBoxPlot({ ...input, unit: "" }), /unit/)
  assert.throws(() => prepareBoxPlot({ ...input, includeIds: ["Retail", "Retail"] }), /duplicate/)
  assert.throws(() => prepareBoxPlot({ ...input, includeIds: ["Unknown"] }), /unknown/)
  assert.throws(() => prepareBoxPlot({ ...input, data: [...orders, orders[0]], includeIds: [] }), /duplicates/)
  assert.throws(() => prepareBoxPlot({ ...fields, data: [{ ...orders[0], order: "é".repeat(129) }] }), /256/)
  assert.throws(() => prepareBoxPlot({ ...fields, data: [{ ...orders[0], region: "\ud800" }] }), /Unicode/)
  for (const amount of ["1", Infinity, NaN, 1e101])
    assert.throws(() => prepareBoxPlot({ ...fields, data: [{ ...orders[0], amount }], includeIds: [] }), /data\[0\].amount/)
  const many = Array.from({ length: 4097 }, (_, i) => ({ ...orders[0], order: String(i) }))
  assert.throws(() => prepareBoxPlot({ ...fields, data: many }), /4096/)
})
