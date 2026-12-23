import { barSum } from "../packages/communication/bar-sum.mjs"

// The ledger keeps the full audit locally. Only the linked view publishes
// contributing observations with its marks, never pending or excluded ones.
export function ledgerTotals(rows, { revision, unit, includeIds, publishContributors = false }) {
  const included = includeIds && new Set(includeIds)
  const members = new Map()
  const inputs = rows.map(({ id: sourceId, category, value }) => {
    const row = { sourceId, category, value }
    if (included && !included.has(sourceId)) return { ...row, omission: "filtered" }
    if (value === null) return { ...row, omission: "missingValue" }
    if (!members.has(category)) members.set(category, [])
    members.get(category).push({ sourceId, value })
    return { ...row, markId: category }
  })
  const snapshot = { revision, unit, aggregate: "sum" }
  const groups = []
  const barRows = Array.from(members, ([category, contributions]) => {
    const value = barSum(contributions.map(row => row.value))
    groups.push({ markId: category, category, value, sourceIds: contributions.map(row => row.sourceId) })
    return { id: category, category, value,
      ...(publishContributors && { barTrace: { ...snapshot, inputs: contributions } }) }
  })
  return { trace: { ...snapshot, inputs, groups }, barRows }
}
