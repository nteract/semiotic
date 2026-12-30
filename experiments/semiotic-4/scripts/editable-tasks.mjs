import assert from "node:assert/strict"

export const entries = [
  { ticket: "x07", wait: 2, desk: "West", shift: "AM", change: 20 },
  { ticket: "x09", wait: 3, desk: "West", shift: "AM", change: -6 },
  { ticket: "x14", wait: 5, desk: "East", shift: "AM", change: 3 },
  { ticket: "x22", wait: 11, desk: "East", shift: "PM", change: 4 },
  { ticket: "x31", wait: 3, desk: "West", shift: "AM", change: -9 },
  { ticket: "x32", wait: 12, desk: "East", shift: "PM", change: 2 }
]
const jobs = [
  ["Histogram", "distribution", { value: "wait" }, [3, 1, 2]],
  ["Heatmap", "distribution", { x: "desk", y: "shift" }, [3, 1, 2]],
  ["WaterfallChart", "change-detection", { category: "ticket", delta: "change" }, entries.map(r => r.change)]
]

export async function checkEditableCalls(render, inspect = async () => {}) {
  for (const [component, intent, fields, values] of jobs) {
    const nativeIntent = { intent, rows: entries, fields: { id: "ticket", ...fields } }
    const nativeAnswer = { sourceId: "queue", question: { kind: "extreme", operation: "max", column: 1 } }
    const args = { component: "auto", nativeIntent, nativeAnswer }
    const result = await render(args)
    assert(!result.isError, JSON.stringify(result.content))
    const { semanticScene, chartAnswer, choice, evidence } = result.structuredContent
    assert.equal(choice.component, component)
    assert.equal(semanticScene.evidence.component, component)
    assert.equal(chartAnswer.status, "answered")
    assert.equal(chartAnswer.citations[0].cells[1], Math.max(...values))
    assert.ok(evidence.markCount >= values.length)
    const rows = semanticScene.table.rows
    assert.deepEqual(rows.map(row => row.cells[1]), values)
    for (const row of rows) {
      assert.ok(row.shape.width > 0 && row.shape.height > 0)
      assert.ok(result.content[0].text.includes("data-source-id="))
    }
    if (component === "WaterfallChart") assert.deepEqual(rows.at(-1).details.change, { before: 12, after: 14 })
    else assert.equal(rows[0].details.bin.count, 3)
    assert.match(choice.editable.javascript, /export default async function/)
    await inspect(choice, rows)

    const stale = await render({ ...args, nativeAnswer: { ...nativeAnswer, expectedRevision: 99 } })
    assert.equal(stale.structuredContent.chartAnswer.status, "stale-source")
    const missing = await render({ ...args, nativeAnswer: { sourceId: "queue", question: { kind: "lookup", id: "absent" } } })
    assert.notEqual(missing.structuredContent.chartAnswer.status, "answered")
    const fallback = { ...nativeIntent, audience: "agent" }
    const table = await render({ component: "auto", nativeIntent: fallback })
    assert.equal(table.structuredContent.table.rows.length, entries.length)
    assert(!table.structuredContent.choice.editable)
    const tiny = await render({ component: "auto", nativeIntent: { ...nativeIntent, plot: { width: 200, height: 0.5 } } })
    assert.equal(tiny.structuredContent.choice.component, "Table")
    assert.deepEqual(tiny.structuredContent.table.rows.map(row => row.id), entries.map(row => row.ticket))
    for (const invalid of [fallback, { ...nativeIntent, rows: [entries[0], entries[0]] }]) {
      const denied = await render({ ...args, nativeIntent: invalid })
      assert(denied.isError && !denied.structuredContent?.chartAnswer)
    }
  }
}
