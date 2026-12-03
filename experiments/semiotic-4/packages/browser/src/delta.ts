import type { ScatterDelta, ScatterProject, ScatterScene } from "./types.js"
import { followsFrame } from "./frame-policy.js"

type Mark = ScatterScene["marks"][number]
type Row = ScatterScene["rows"][number]
function suffix<T>(source: T[], dropped: number, added: T[]): T[] {
  if (!Number.isInteger(dropped) || dropped < 0 || dropped > source.length) throw new Error("Invalid scatter delta prefix")
  if (!dropped) return added.length ? source.concat(added) : source
  const next = source.slice(dropped)
  for (const value of added) next.push(value)
  return next
}

export function sceneFromDelta(prior: ScatterScene, rowsById: Map<number, Row>, delta: ScatterDelta, project?: ScatterProject): ScatterScene {
  if (!followsFrame(prior.sceneRevision, delta.baseRevision, delta.revision)) {
    throw new Error("Scatter delta must follow the displayed revision")
  }
  const rows = suffix(prior.rows, delta.dropRows, delta.rows)
  const omissions = suffix(prior.omissions, delta.dropOmissions, delta.omissions)
  const marks = suffix(prior.marks, delta.dropMarks, delta.marks)
  const { geometry, selected, revision } = delta
  const xDomain = geometry ? geometry.xDomain : prior.xDomain
  const yDomain = geometry ? geometry.yDomain : prior.yDomain
  const xMoved = geometry && (xDomain?.[0] !== prior.xDomain?.[0] || xDomain?.[1] !== prior.xDomain?.[1])
  const yMoved = geometry && (yDomain?.[0] !== prior.yDomain?.[0] || yDomain?.[1] !== prior.yDomain?.[1])
  // On a delta that only appends omissions the previous marks array may be shared.
  const positions = geometry && marks === prior.marks ? marks.slice() : marks
  if (xMoved || yMoved) {
    if (!project) throw new Error("Rust scatter projection required for a domain change")
    for (let i = 0; i < positions.length - delta.marks.length; i++) {
      const [id, x, y] = positions[i]
      const row = rowsById.get(id)!
      const next: Mark = [id, xMoved ? project(row.x!, xDomain![0], xDomain![1], prior.plot.width) : x,
        yMoved ? project(row.y!, yDomain![1], yDomain![0], prior.plot.height) : y]
      positions[i] = next
    }
  }
  const a11y = prior.presentation.accessibility
  const diagnostics = []
  if (!positions.length) diagnostics.push("emptyScene")
  if (omissions.length) diagnostics.push("missingCoordinates")
  return { ...prior, sourceRevision: revision, sceneRevision: revision, selected, xDomain, yDomain,
    sourceMap: suffix(prior.sourceMap, delta.dropRows, delta.sourceMap), rows, marks: positions, omissions,
    presentation: { ...prior.presentation, ...(geometry && { axes: geometry.axes, viewport: geometry.viewport, plotRect: geometry.plotRect }),
      selected, diagnostics, evidence: { retained: rows.length, drawn: positions.length, omitted: omissions.length },
      accessibility: { navigation: suffix(a11y.navigation, delta.dropMarks, delta.marks.map(mark => mark[0])),
        table: { ...a11y.table, rowIds: suffix(a11y.table.rowIds, delta.dropRows, delta.rows.map(row => row.id)) } } } }
}
