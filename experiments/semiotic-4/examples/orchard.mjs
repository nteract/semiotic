// One set of observations supplies both the native treemap and the readings
// shared by bars, arrows, annotations, tables and the nested view.
export function orchard(input, delivered = false) {
  const { width, height, families, delivery } = input
  const nodes = [{ id: "market" }]
  const definitions = []
  for (const { id, label, varieties, lastWeek } of families) {
    nodes.push({ id, parent: "market" })
    for (const v of varieties) {
      const value = v.crates + (delivered && delivery.id === v.id ? delivery.crates : 0)
      nodes.push({ id: v.id, parent: id, value })
      definitions.push({ kind: "reading", id: v.id, label: v.label, record: v.id, value })
    }
    definitions.push(
      { kind: "sum", id, label, subjects: varieties.map(v => v.id) },
      { kind: "reading", id: "last-" + id, label, record: "last-" + id, value: lastWeek },
      { kind: "change", id: "change-" + id, label, subjects: ["last-" + id, id] },
      { kind: "reference", id: "line-" + id, label, subjects: ["change-" + id] }
    )
  }
  definitions.push({ kind: "sum", id: "market", label: "Market", subjects: families.map(f => f.id) })
  return { definitions, request: { kind: "treemap-optimal", nodes, width, height, includeScene: true } }
}
