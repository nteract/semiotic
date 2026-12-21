import { prepareV3Bars } from "../../../experiments/semiotic-4/packages/react/src/v3-profile.ts"
import { explainTotalChange } from "../../../experiments/semiotic-4/packages/communication/total-change.mjs"
import { suggestChartViews } from "../../../experiments/semiotic-4/packages/communication/interop.mjs"

// Two identical crates can be reassigned without changing the totals.
// Different opening stocks can change the winner with the very same slips.
export function deliveryCase(moved, grove) {
  const slips = [
    { id: "B12", branch: "Grove", books: 8 },
    { id: "B18", branch: "Grove", books: 8 },
    { id: "B23", branch: "Lake", books: 6 },
  ].map(row => ({ ...row, corrected: row.id === moved ? "Lake" : row.branch }))
  function stock(corrected) {
    const data = [
      { id: "opening-grove", branch: "Grove", books: grove },
      { id: "opening-lake", branch: "Lake", books: 26 },
      ...slips.map(row => ({ ...row, branch: corrected ? row.corrected : row.branch })),
    ]
    return prepareV3Bars("BarChart", { data, categoryAccessor: "branch", valueAccessor: "books" },
      { plot: { width: 260, height: 140 }, aggregate: "sum", trace: { revision: corrected ? 2 : 1, unit: "books" } }).trace
  }
  const change = explainTotalChange({ before: stock(false), after: stock(true), left: "Grove", right: "Lake" })
  return { slips, change }
}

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
