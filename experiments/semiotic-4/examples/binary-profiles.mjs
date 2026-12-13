// In a binary table every marginal cell can be written by inclusion–
// exclusion from the counts "all attributes in this subset are true".
// The empty subset counts everyone. These are distinct readings on the
// same records as a categorical profile table, journey or set diagram.
export function compareProfiles(reader, composeMarks, n, order, adjacent = false) {
  if (!Number.isInteger(n) || n < 2 || n > 4 || !Number.isInteger(order) || order < 1 || order >= n ||
      (adjacent && (n !== 3 || order !== 2))) throw RangeError("Expected two to four binary dimensions and a proper margin order")
  const ids = Array.from({ length: 2 ** n }, (_, i) => i.toString(2).padStart(n,"0"))
  const shown = [], annotations = []
  const rows = ids.map(id => ({ id, label: id, kind: "reading", record: id, value: 1 }))
  for (const [mask, bits] of ids.entries()) {
    const id = "all-" + bits
    const subjects = ids.filter((_, j) => (j & mask) === mask)
    const exposed = bits.split("1").length - 1 <= order && !(adjacent && bits === "101")
    if (exposed) {
      shown.push(id)
      rows.push({ id, label: id, kind: "sum", subjects })
    } else if (subjects.length === 1 || bits.split("0").length === 2) {
      // Offer only exact cells, never another aggregated panel.
      annotations.push(bits)
    }
  }
  const marks = composeMarks(rows)
  const result = reader.compareViews({ marks, shown, questions: ids, annotations })
  // Test revealing just the all-ones cell, separately from the menu.
  const anchor = ids.at(-1)
  const pinned = reader.compareViews({ marks, shown: [...shown, anchor], questions: ids })
  return { n, order, adjacent, shown, annotations, result, pinned }
}
