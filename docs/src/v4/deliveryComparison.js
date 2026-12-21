import { suggestChartViews } from "../../../experiments/semiotic-4/packages/communication/interop.mjs"
import { deliveryCase } from "../../../experiments/semiotic-4/examples/ledger-readings.mjs"

export { deliveryCase }

// Two identical crates can be reassigned without changing the totals.
// Different opening stocks can change the winner with the very same slips.
export function deliveryComparison() {
  const cases = [deliveryCase("B18", 22), deliveryCase("B12", 22), deliveryCase("B18", 42)]
  const evidence = {
    caseIndex: 0, preferReusable: true,
    signals: {
      stock: cases.map(({ change: { before, after } }) => [before.left, before.right, after.left, after.right]),
      slips: cases.map(({ slips }) => slips.flatMap(row => [row.id, row.books, row.branch, row.corrected])),
      leader: cases.map(({ change }) => change.after.leader),
      delivery: cases.map(({ change }) => change.changes[0].sourceId),
    },
    questions: [{ id: "leader", required: true }, { id: "delivery", required: true }],
    views: [{ id: "Stock totals", shows: ["stock"], cost: 1 }, { id: "Delivery log", shows: ["slips"], cost: 1 }],
  }
  const { best } = suggestChartViews({ evidence })
  return { ...cases[0], plan: best, cases }
}
