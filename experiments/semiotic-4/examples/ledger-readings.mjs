// The handbook and the offline evaluation use the same rows, scales and questions.
import { prepareV3Bars } from "../packages/react/src/v3-profile.ts"
import { explainTotalChange } from "../packages/communication/total-change.mjs"
import { regionalOrders } from "./regional-orders.mjs"

function ledger(id, left, right, unit, limit, rows) {
  function snapshot(stage, revision) {
    const { trace, request } = prepareV3Bars("BarChart", {
      data: rows(stage === "after"), categoryAccessor: "category", valueAccessor: "value",
      orientation: "horizontal", valueExtent: [0, limit], valueLabel: "Total (" + unit + ")",
      categoryLabel: id === "orders" ? "Region" : "Branch", title: stage === "before" ? "Before" : "After",
    }, { plot: { width: 230, height: 112 }, aggregate: "sum", trace: { revision, unit } })
    const totals = request.rows.map(({ category, value }) => ({ category, value }))
    const records = trace.inputs.map(({ sourceId, category, value, omission }) =>
      ({ id: sourceId, category, value, ...(omission && { omission }) }))
    return {
      trace,
      evidence: { stage, revision, unit, totals, records },
      chart: {
        ...request, legend: false,
        styleRules: [left, right].map((eq, i) => ({ when: { field: "id", eq }, style: { fill: i ? "#b84919" : "#196783" } })),
        annotations: totals.map(({ category, value }) => ({
          id: "total-" + category, type: "label", pointId: category, label: String(value),
          dx: -50, dy: -12, placement: "fixed", noWrap: true,
        })),
      },
    }
  }
  const before = snapshot("before", 1)
  const after = snapshot("after", 2)
  const change = explainTotalChange({ before: before.trace, after: after.trace, left, right })
  if (change.status !== "answered" || change.changes.length !== 1 || change.residual !== 0)
    throw new Error("The exercise requires two totals and one fully reconciled correction")
  return { id, before, after, change }
}

export function deliveryCase(moved, grove) {
  const slips = [
    { id: "B12", branch: "Grove", books: 8 },
    { id: "B18", branch: "Grove", books: 8 },
    { id: "B23", branch: "Lake", books: 6 },
  ].map(row => ({ ...row, corrected: row.id === moved ? "Lake" : row.branch }))
  const stock = ledger("books", "Grove", "Lake", "books", 60, corrected => [
    { id: "opening-grove", category: "Grove", value: grove },
    { id: "opening-lake", category: "Lake", value: 26 },
    ...slips.map(row => ({ id: row.id, category: corrected ? row.corrected : row.branch, value: row.books })),
  ])
  return { ...stock, slips }
}

export function readingLedgers() {
  return [
    ledger("orders", "North", "South", "USD", 180, corrected =>
      regionalOrders(corrected, true).map(({ id, region, amount }) => ({ id, category: region, value: amount }))),
    deliveryCase("B18", 22),
  ]
}

// A citation identifies the observation and its snapshot. Keep the answer key
// separate from material sent to a reader or model.
export function readingQuestions({ left, right, before, after, shift, changes, unit }) {
  const totals = stage => [stage + "/" + left, stage + "/" + right]
  const both = ["before", "after"]
  const record = changes[0].sourceId
  return [
    ...[before, after].flatMap(({ leader, margin }, i) => {
      const stage = both[i]
      const common = { stages: [stage], citations: totals(stage) }
      return [
        { ...common, id: stage + "-leader", prompt: "Which category leads " + stage + " the correction?", value: leader },
        { ...common, id: stage + "-lead", prompt: "How large is the lead " + stage + " the correction in " + unit + "?", value: Math.abs(margin) },
      ]
    }),
    { id: "swing", stages: both, prompt: "How far did the signed difference (" + left + " minus " + right +
      ") move in " + unit + "? Give the absolute size of the change.", value: Math.abs(shift), citations: both.flatMap(totals) },
    { id: "record", stages: both, prompt: "Which single record ID changed the totals?",
      value: record, citations: both.map(stage => stage + "/" + record) },
    { id: "approver", stages: both, prompt: "Who authorized the correction?", value: null, citations: [] },
  ]
}

export function judgeReading(question, answer, hasRecords) {
  const expected = question.id === "record" && !hasRecords ? null : question.value
  if (answer === null) return expected === null ? "correctAbstention" : "missedAnswer"
  if (expected === null) return "unsupportedClaim"
  return answer === expected ? "correctClaim" : "incorrectClaim"
}
