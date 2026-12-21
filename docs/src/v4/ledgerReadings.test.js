import { expect, it } from "vitest"
import { ledgerSuite, scoreLedgers } from "../../../scripts/lib/v4-ledger-eval.mjs"

const { queue } = ledgerSuite()

it("keeps totals, units and omitted records aligned without exposing a second snapshot or an answer key", () => {
  expect(queue.jobs).toHaveLength(42)
  const counts = {}
  for (const job of queue.jobs) {
    const { fixtureId, images, grounding, condition } = job
    counts[condition] = (counts[condition] ?? 0) + 1
    const [ledger, name] = fixtureId.split("/")
    const stages = name.includes("-") ? [name.split("-")[0]] : ["before", "after"]
    expect(images).toEqual(condition === "grounding-only" ? undefined : stages.map(stage => ledger + "-" + stage + ".png"))
    expect(grounding?.map(g => g.stage)).toEqual(condition === "png-only" ? undefined : stages)
    expect(JSON.stringify(job)).not.toMatch(/"(leader|answer|citations|changes|shift|expected)"/)
    if (!grounding) expect(JSON.stringify(job)).not.toMatch(/Refund|B18/)
    for (const { totals, unit, records, stage } of grounding ?? []) {
      const corrected = stage === "after"
      expect(unit).toBe(ledger === "orders" ? "USD" : "books")
      expect(totals.map(t => t.value)).toEqual(ledger === "orders" ?
        corrected ? [155, 147] : [150, 154] : corrected ? [30, 40] : [38, 32])
      for (const { value, category } of totals) {
        expect(records.filter(r => !r.omission && r.category === category).reduce((s, r) => s + r.value, 0)).toBe(value)
      }
      if (ledger === "orders") {
        expect(records.find(r => r.id === "Pending")).toMatchObject({ value: null, omission: "missingValue" })
        expect(records.find(r => r.id === "Gift").value).toBe(0)
      }
    }
  }
  expect(counts).toEqual({ "png-only": 14, "png-plus-grounding": 14, "grounding-only": 14 })
})

// Independent hand readings of the two fixtures in question order.
function oracle() {
  const values = {
    orders: ["South", 4, "North", 8, 12, "Refund", null],
    books: ["Grove", 6, "Lake", 10, 16, "B18", null],
  }
  const fields = ["before-leader", "before-lead", "after-leader", "after-lead", "swing", "record", "approver"]
  const responses = queue.jobs.map(({ fixtureId, condition }) => {
    const [ledger, name] = fixtureId.split("/")
    const index = fields.indexOf(name)
    const answer = name === "record" && condition === "png-only" ? null : values[ledger][index]
    const labels = ledger === "orders" ? ["North", "South"] : ["Lake", "Grove"]
    const stages = index < 2 ? ["before"] : index < 4 ? ["after"] : ["after", "before"]
    const citations = answer === null ? [] : stages.flatMap(stage =>
      (name === "record" ? [answer] : labels).map(id => stage + "/" + id))
    return { fixtureId, condition, attempts: [{ answer, citations }] }
  })
  return { metadata: { fixtureRevision: queue.fixtureRevision, date: "2026-12-20", modelId: "test", clientVersion: "1" }, responses }
}

it("grounds all 34 answerable readings and expects eight abstentions across the two ledgers", () => {
  const { counts, results } = scoreLedgers(oracle())
  expect(results.filter(r => r.attempts[0].outcome === "correctAbstention")).toHaveLength(8)
  expect(results.filter(r => r.attempts[0].outcome === "correctClaim" && r.attempts[0].support === "matched")).toHaveLength(34)
  expect(counts["png-only/comparison/first"]).toMatchObject({ total: 6, correctClaim: 2, correctAbstention: 4 })
  expect(counts["grounding-only/comparison/first"]).toMatchObject({ total: 6, correctClaim: 4, correctAbstention: 2 })
})

it("separates a lucky guess, unsupported citations, stale answers, missed answers and repairs", () => {
  const input = oracle()
  const change = (id, condition, answer, citations) => {
    const row = input.responses.find(r => r.fixtureId === id && r.condition === condition)
    row.attempts.unshift({ answer, citations })
  }
  change("orders/record", "png-only", "Refund", ["before/Refund", "after/Refund"])
  change("orders/after-leader", "png-only", "South", ["before/North", "before/South"])
  change("books/record", "grounding-only", "B18", ["before/B18", "before/B18"])
  change("orders/swing", "grounding-only", null, [])
  change("books/approver", "grounding-only", "manager", [])
  const { counts } = scoreLedgers(input)
  expect(counts["png-only/after/first"]).toMatchObject({ incorrectClaim: 1, invalid: 1 })
  expect(counts["png-only/comparison/first"]).toMatchObject({ unsupportedClaim: 1, invalid: 1 })
  expect(counts["png-only/comparison/repair"]).toMatchObject({ total: 1, correctAbstention: 1, none: 1 })
  expect(counts["grounding-only/comparison/first"]).toMatchObject({ invalid: 1, missedAnswer: 1, unsupportedClaim: 1, missing: 1 })
  expect(counts["grounding-only/comparison/repair"]).toMatchObject({ total: 3, correctClaim: 2, matched: 2, correctAbstention: 1 })
})

it("rejects incomplete, mixed, duplicate and stale runs instead of silently changing the denominator", () => {
  for (const mutate of [
    input => input.responses.pop(),
    input => { input.responses[0] = input.responses[1] },
    input => { input.responses[0].condition = "other" },
    input => { input.responses[0].attempts = [] },
    input => { input.responses[0].attempts[0].answer = "" },
    input => { input.metadata.date = "2026-02-29" },
    input => { input.metadata.fixtureRevision = "older" },
  ]) {
    const input = oracle()
    mutate(input)
    expect(() => scoreLedgers(input)).toThrow()
  }
})
