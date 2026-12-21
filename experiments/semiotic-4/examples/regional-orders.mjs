// Shared by the linked dashboard and its released and packed consumer checks.
const orders = [
  { id: "Sale", region: "North", day: 1, items: 3, amount: 25 },
  { id: "Gift", region: "North", day: 1, items: 3, amount: 0 },
  { id: "Refund", region: "North", day: 2, items: 1, amount: -5 },
  { id: "Pending", region: "North", day: 3, items: 4, amount: null },
  { id: "Wholesale", region: "South", day: 4, items: 6, amount: 80 },
  { id: "Retail", region: "South", day: 3, items: 2, amount: 20 },
]
// The longer ledger has enough observations to distinguish an outlier from a whisker.
const ledger = [
  ...orders,
  { id: "Return", region: "North", day: 1, items: 1, amount: -10 },
  { id: "Pickup", region: "North", day: 2, items: 4, amount: 35 },
  { id: "Delivery", region: "North", day: 3, items: 5, amount: 40 },
  { id: "Bulk", region: "North", day: 4, items: 6, amount: 65 },
  { id: "Web", region: "South", day: 1, items: 2, amount: 26 },
  { id: "Store", region: "South", day: 2, items: 3, amount: 28 },
]

export function regionalOrders(corrected, distributions) {
  return (distributions ? ledger : orders).map(row => corrected && row.id === "Refund"
    ? { ...row, region: "South", day: 3, amount: -7 } : row)
}

// A single region or tie has no winner. Attach to the stable category,
// even when the correction moves it into the top row.
export function regionalLead(rows) {
  if (rows.length !== 2 || rows[0].value === rows[1].value) return []
  const [a, b] = rows
  const winner = a.value > b.value ? a : b
  return [{ type: "label", id: "lead", pointId: winner.id, label: "Lead $" + Math.abs(a.value - b.value), dx: -86, dy: -12 }]
}
