// A horizontal or vertical path has a one-dimensional centerline but visible
// ink. Keep its reading inside the plot even when the stroke crosses an edge.
export function strokeBox({ left, top, width, height }, stroke, plot) {
  const half = stroke / 2
  const x = Math.max(0, left - half), y = Math.max(0, top - half)
  const right = Math.min(plot.width, left + width + half)
  const bottom = Math.min(plot.height, top + height + half)
  return { left: x, top: y, width: right - x, height: bottom - y }
}

// The feed views own the presented rectangles and selected layouts. Read them on
// demand so pushes do not rebuild navigation or copy a second observation table.
export function readingPage({ component, frameType, title, basis, scope, columns, width, height,
  origin = [0, 0], outer = [width, height], revision, observations, presentation }, rows, offset = 0, limit = 100) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 0xffffffff ||
      !Number.isInteger(limit) || limit < 1 || limit > 512) throw RangeError("Invalid semantic page")
  offset = Math.min(offset, rows.length)
  const end = Math.min(rows.length, offset + limit)
  const page = rows.slice(offset, end).map((row, i) => ({
    ...row, rowIndex: offset + i, missing: row.missing ?? [], navigation: row.shape ? {} : null
  }))
  const plotted = []
  const markCountByType = {}
  rows.forEach((row, index) => {
    if (row.shape) {
      plotted.push(index)
      markCountByType[row.shape.kind] = (markCountByType[row.shape.kind] ?? 0) + 1
    }
  })
  const [firstMarkRow, lastMarkRow] = [plotted[0] ?? null, plotted.at(-1) ?? null]
  function link(before, after) {
    plotted.forEach((index, position) => {
      const nav = page[index - offset]?.navigation
      if (nav) {
        nav[before] = plotted[position - 1] ?? null
        nav[after] = plotted[position + 1] ?? null
      }
    })
  }
  link("previous", "next")
  function center(index, axis) {
    const shape = rows[index].shape
    return shape[axis] + (shape.kind === "rect" ? shape[axis === "x" ? "width" : "height"] / 2 : 0)
  }
  for (const [axis, before, after] of [["x", "left", "right"], ["y", "up", "down"]]) {
    plotted.sort((a, b) => center(a, axis) - center(b, axis) || a - b)
    link(before, after)
  }
  const statistics = columns.map((_, c) => {
    let count = 0, min = null, max = null
    for (const { cells } of page) {
      const n = cells[c]
      if (!Number.isFinite(n)) continue
      count++
      min = min === null ? n : Math.min(min, n)
      max = max === null ? n : Math.max(max, n)
    }
    return { count, min, max }
  })
  return { version: 1, sourceRevision: revision, firstMarkRow, lastMarkRow,
    table: { offset, nextOffset: end < rows.length ? end : null, totalRows: rows.length, columns: [...columns], rows: page, statistics },
    evidence: { component, frameType, basis, scope, ariaLabel: title, status: plotted.length ? "ok" : "empty",
      empty: !plotted.length, markCount: plotted.length, markCountByType, sourceRowCount: rows.length,
      drawnRowCount: plotted.length, omittedRowCount: rows.length - plotted.length, annotationCount: 0,
      width: outer[0], height: outer[1], plot: { x: origin[0], y: origin[1], width, height },
      warnings: plotted.length ? [] : ["EMPTY_SCENE"], ...(observations && { observations }),
      ...(presentation && { presentation }) } }
}

/** The headless and mounted waterfall share the same native record/rectangle join. */
export function waterfallReading(scene, x, presentation, offset, limit) {
  const marks = new Map(scene.marks.map(mark => [mark.id, mark]))
  const rows = scene.rows.map(row => {
    const mark = marks.get(row.id)
    return { id: row.id, cells: [x === "time" ? row.time : row.category ?? row.id, row.value ?? null],
      missing: row.value == null ? ["value"] : [],
      shape: mark ? { kind: "rect", x: mark.x, y: mark.y, width: mark.width, height: mark.height } : null,
      ...(mark && { details: { change: { before: mark.baseline, after: mark.cumEnd } } }) }
  })
  return readingPage({ component: "WaterfallChart", frameType: "xy", scope: "retained changes",
    columns: [x === "time" ? "Time" : "Step", "Change"], revision: scene.revision, ...presentation }, rows, offset, limit)
}

export function layoutReading(report, request, bodyIds, revision, offset, limit) {
  const physics = request.recipe?.chart ?? (!request.kind ? "PhysicsFrame" : null)
  const scene = selectedNetworkScene(report)
  const config = physics ? report?.projection?.request ?? request : scene
  const component = physics ?? request.kind
  const positions = report?.report?.optimized?.positions
  if (report && (physics ? !Array.isArray(positions) : !Array.isArray(scene?.nodes)))
    throw Error("This layout report has no node geometry; request a layout with a scene")
  const nodes = physics ? (positions ?? []).map((point, i) => ({
    id: report.projection?.request.bodies[i]?.id ?? bodyIds?.[i], ...point
  })) : scene?.nodes ?? []
  const rows = nodes.map(n => {
    if (typeof n.id !== "string" || !Number.isFinite(n.x) || !Number.isFinite(n.y))
      throw Error("Layout has no identifiable node anchor")
    return { id: n.id, cells: [n.x, n.y], shape: { kind: "point", x: n.x, y: n.y, radius: 0 } }
  })
  return readingPage({ component, frameType: physics ? "physics" : "network", title: component,
    basis: "layout", scope: physics ? "body positions" : "node anchors", columns: ["Layout X", "Layout Y"],
    width: config?.width ?? 0, height: config?.height ?? 0, revision }, rows, offset, limit)
}

export function selectedNetworkScene(report) {
  return report?.candidates?.[report.ranking?.selected]?.scene ?? report?.scene
}

export function readRelations(report, id, revision) {
  if (report == null) return { sourceRevision: revision, id, status: "not-found", relations: [] }
  const scene = selectedNetworkScene(report)
  if (!scene || !Array.isArray(scene.edges) || !Array.isArray(scene.nodes)) throw Error("Layout has no edge scene")
  if (!scene.nodes.some(n => n.id === id)) return { sourceRevision: revision, id, status: "not-found", relations: [] }
  const seen = new Map()
  for (const edge of scene.edges) {
    for (const link of edge.records ?? [edge]) {
      if (link.source !== id && link.target !== id) continue
      if (!seen.has(link.id)) seen.set(link.id, { id: link.id, source: link.source, target: link.target,
        ...(Number.isFinite(link.value) && { value: link.value }) })
    }
  }
  return { sourceRevision: revision, id, status: "answered", relations: [...seen.values()] }
}
