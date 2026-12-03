import { checkPage, type SemanticScene, type SemanticRow } from "../../browser/src/semantic.js"
import type { SnapshotArtifact, SnapshotVariant } from "./artifact.js"

/** Expand only the requested page of a sealed columnar scene. The compiler has
 * already resolved marks, omissions and both axis orders for this viewport. */
export function snapshotReader(artifact: SnapshotArtifact, variant: SnapshotVariant) {
  const order = variant.axisOrder
  if (!order) throw new Error("Compile the snapshot with spatialNavigation to inspect its semantic scene")
  const s = artifact.semantics, p = variant.presentation
  const rowById = new Map(s.rows.map((row, i) => [row.id, i]))
  const markById = new Map(variant.marks.map(([id], i) => [id, i]))
  const missing = new Map(s.omissions)
  const inverse = order.map(sequence => {
    const result = new Uint32Array(sequence.length)
    for (const [position, index] of sequence.entries()) result[index] = position
    return result
  })
  function rowAtMark(index: number | undefined) {
    const point = index === undefined ? undefined : variant.marks[index]
    return point ? rowById.get(point[0])! : null
  }
  function read(offset = 0, limit = 100): SemanticScene<number> {
    checkPage(offset, limit)
    const totalRows = s.rows.length, count = variant.marks.length
    offset = Math.min(offset, totalRows)
    const statistics = [0, 1].map(() => ({ count: 0, min: null as number | null, max: null as number | null }))
    const rows = s.rows.slice(offset, offset + limit).map((row, i): SemanticRow<number> => {
      const cells: [number | null, number | null] = [row.x, row.y]
      for (const [axis, value] of cells.entries()) if (value !== null) {
        const stats = statistics[axis]
        stats.count++
        stats.min = Math.min(stats.min ?? value, value)
        stats.max = Math.max(stats.max ?? value, value)
      }
      const result = { id: row.id, rowIndex: offset + i, cells, missing: [...(missing.get(row.id) ?? [])] }
      const mark = markById.get(row.id)
      if (mark === undefined) return { ...result, shape: null, navigation: null }
      const [, x, y] = variant.marks[mark]
      const [horizontal, vertical] = inverse.map(axis => axis[mark])
      return { ...result, shape: { kind: "point", x, y, radius: p.legend.radius },
        navigation: { previous: rowAtMark(mark - 1), next: rowAtMark(mark + 1),
          left: rowAtMark(order![0][horizontal - 1]), right: rowAtMark(order![0][horizontal + 1]),
          up: rowAtMark(order![1][vertical - 1]), down: rowAtMark(order![1][vertical + 1]) } }
    })
    const end = offset + rows.length
    return { version: 1, sourceRevision: s.sourceRevision, firstMarkRow: rowAtMark(0), lastMarkRow: rowAtMark(count - 1),
      table: { offset, nextOffset: end < totalRows ? end : null, totalRows, columns: [s.labels.xLabel, s.labels.yLabel], rows, statistics },
      evidence: { component: "Scatterplot", frameType: "xy", status: count ? "ok" : "empty", empty: !count, markCount: count,
        markCountByType: count ? { point: count } : {}, sourceRowCount: totalRows, drawnRowCount: count, omittedRowCount: totalRows - count,
        ...p.viewport, plot: { ...p.plotRect }, ...(s.xDomain && { xDomain: [...s.xDomain] as [number, number] }),
        ...(s.yDomain && { yDomain: [...s.yDomain] as [number, number] }), annotationCount: 0, ariaLabel: p.title,
        warnings: count ? [] : ["EMPTY_SCENE"] } }
  }
  return { read, rowById }
}
