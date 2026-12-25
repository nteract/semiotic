import { key } from "@semiotic-experiment/host-core/core/author-data.js"
import { coordinate } from "@semiotic-experiment/host-core/core/author-geometry.js"

// Preserve source order and identity, even if a layout sorts or clusters its input.
export function positions(result, rows) {
  if (!Array.isArray(result) || result.length !== rows.length)
    throw TypeError("layout must return one { id, x, y } per record")
  const placed = new Map()
  for (const p of result) {
    // A layout can spread an existing row. Only read back its ID and coordinates.
    if (!p || typeof p !== "object" || Array.isArray(p)) throw TypeError("Expected a position")
    const id = key(p.id, "position.id")
    if (placed.has(id)) throw RangeError("Duplicate position for " + id)
    placed.set(id, { x: coordinate(p.x, id), y: coordinate(p.y, id) })
  }
  return rows.map(row => {
    if (!placed.has(row.id)) throw RangeError("Missing position for " + row.id)
    return Object.freeze({ ...row, ...placed.get(row.id) })
  })
}
