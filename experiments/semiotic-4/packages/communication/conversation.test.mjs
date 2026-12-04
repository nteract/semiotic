import assert from "node:assert/strict"
import test from "node:test"
import { bindExternalFinding, createChartConversation } from "./conversation.mjs"

function page(id, revision, value = 12) {
  return {
    version: 1, sourceRevision: revision,
    table: { rows: [{ id, rowIndex: 0, cells: [1, value], missing: [],
      shape: { kind: "point", x: 0, y: 0, radius: 3 } }],
      offset: 0, totalRows: 1, nextOffset: null, columns: ["Hour", "Orders"] },
    evidence: { component: "Scatterplot", ariaLabel: "Orders", sourceRowCount: 1,
      drawnRowCount: 1, omittedRowCount: 0, markCount: 1 }
  }
}

test("retention, revision and disposal govern a live conversation", async () => {
  let current = page(2, 0)
  const chat = createChartConversation({ semanticScene: () => current }, "orders", { capacity: 1 })
  const turn = await chat.ask({ kind: "lookup", id: 2 })
  assert.equal(turn.change, "initial")
  assert.equal((await chat.refresh(turn.id)).change, "unchanged")
  await assert.rejects(chat.ask({ kind: "guess" }))
  assert.deepEqual(chat.history().map(t => t.id), [turn.id])
  current = page(2, 1, 17)
  const change = await chat.refresh(turn.id)
  assert.deepEqual([change.change, change.previousRevision, change.answer.citations[0].cells], ["revised", 0, [1, 17]])
  current = page("2", 2)
  assert.equal((await chat.refresh(turn.id)).change, "retracted")
  const next = await chat.ask({ kind: "lookup", id: "2" })
  const history = chat.history()
  history[0].answer.text = "modified by consumer"
  assert.notEqual(chat.history()[0].answer.text, history[0].answer.text)
  assert.deepEqual(chat.history().map(t => t.id), [next.id])
  await assert.rejects(chat.refresh(turn.id), /outside/)
  chat.dispose()
  await assert.rejects(chat.refresh(next.id), /disposed/)
})

test("a slow refresh cannot replace a newer revision or revive a disposed conversation", async () => {
  const pending = []
  const owner = { semanticScene: () => new Promise(resolve => pending.push(resolve)) }
  const chat = createChartConversation(owner, "sales", { capacity: 1 })
  const first = chat.ask({ kind: "lookup", id: "a" })
  await assert.rejects(chat.ask({ kind: "overview" }), /pending/)
  pending.shift()(page("a", 0))
  const { id } = await first
  const slow = chat.refresh(id)
  const fast = chat.refresh(id)
  pending.pop()(page("a", 2))
  assert.equal((await fast).answer.source.revision, 2)
  pending.shift()(page("a", 1))
  await assert.rejects(slow, /superseded/)
  assert.equal(chat.history()[0].answer.source.revision, 2)
  const last = chat.refresh(id)
  chat.dispose()
  pending.shift()(page("a", 3))
  await assert.rejects(last, /disposed/)
})

test("external findings preserve attribution and require exact typed source witnesses", () => {
  const source = page(2, 5)
  const finding = { sourceId: "warehouse", provider: "quality monitor", message: "Review sensor calibration",
    revision: 5, id: 2, cells: [1, 12] }
  const bind = patch => bindExternalFinding(source, "warehouse", { ...finding, ...patch })
  const matched = bind({})
  assert.equal(matched.status, "source-matched")
  assert.equal(matched.provider, "quality monitor")
  assert.equal(matched.message, finding.message)
  assert.deepEqual(matched.citation.cells, [1, 12])
  for (const [patch, status] of [[{ revision: 4 }, "stale-source"], [{ sourceId: "other" }, "stale-source"],
    [{ id: "2" }, "not-found"], [{ cells: [1, "12"] }, "witness-mismatch"]]) {
    const result = bind(patch)
    assert.equal(result.status, status)
    assert.equal(result.citation, null)
  }
})
