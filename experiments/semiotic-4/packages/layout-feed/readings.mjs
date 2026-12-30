export const readingCount = count => count + (count === 1 ? " reading" : " readings")

// A horizontal or vertical path has a one-dimensional centerline but visible
// ink. Keep its reading inside the plot even when the stroke crosses an edge.
export function strokeBox({ left, top, width, height }, stroke, plot) {
  const half = stroke / 2
  const x = Math.max(0, left - half), y = Math.max(0, top - half)
  const right = Math.min(plot.width, left + width + half)
  const bottom = Math.min(plot.height, top + height + half)
  return { left: x, top: y, width: right - x, height: bottom - y }
}

// Rows in a solved layout are immutable until the next solve. Build their
// six directional links lazily, once per geometry. One-shot pages can still
// populate just the requested slice without retaining an index.
function scanReadings(rows, visit) {
  const plotted = []
  const markCountByType = {}
  rows.forEach((row, index) => {
    if (row.shape) {
      plotted.push(index)
      markCountByType[row.shape.kind] = (markCountByType[row.shape.kind] ?? 0) + 1
    }
  })
  const [firstMarkRow, lastMarkRow] = [plotted[0] ?? null, plotted.at(-1) ?? null]
  visit(plotted, 0)
  function center(index, axis) {
    const shape = rows[index].shape
    return shape[axis] + (shape.kind === "rect" ? shape[axis === "x" ? "width" : "height"] / 2 : 0)
  }
  for (const axis of ["x", "y"]) {
    plotted.sort((a, b) => center(a, axis) - center(b, axis) || a - b)
    visit(plotted, axis === "x" ? 2 : 4)
  }
  return { firstMarkRow, lastMarkRow, markCount: plotted.length, markCountByType }
}

const directions = ["previous", "next", "left", "right", "up", "down"]
export function indexedReadings(rows) {
  let index
  return (meta, offset, limit) => {
    if (!index) {
      // Zero is the sentinel, so the first row is stored as one.
      const links = new Uint32Array(rows.length * 6)
      const facts = scanReadings(rows, (order, pair) => {
        for (let i = 1; i < order.length; i++) {
          const a = order[i - 1], b = order[i]
          links[a * 6 + pair + 1] = b + 1
          links[b * 6 + pair] = a + 1
        }
      })
      index = { facts, links }
    }
    return readingPage(meta, rows, offset, limit, index)
  }
}

// The feed views own the presented rectangles and selected layouts. Read them on
// demand so pushes do not rebuild navigation or copy a second observation table.
export function readingPage({ component, frameType, title, basis, scope, columns, width, height,
  origin = [0, 0], outer = [width, height], revision, observations, presentation, relationships }, rows, offset = 0, limit = 100, index) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 0xffffffff ||
      !Number.isInteger(limit) || limit < 1 || limit > 512) throw RangeError("Invalid semantic page")
  offset = Math.min(offset, rows.length)
  const end = Math.min(rows.length, offset + limit)
  const page = rows.slice(offset, end).map((row, i) => {
    const relation = relationships && relationships(row.id)
    return { ...row, ...(relation && { details: { ...row.details, relationships: relation } }), rowIndex: offset + i,
      missing: row.missing ?? [], navigation: row.shape ? {} : null }
  })
  const { firstMarkRow, lastMarkRow, markCount, markCountByType } = index?.facts ?? scanReadings(rows, (order, pair) => {
    order.forEach((row, i) => {
      const nav = page[row - offset]?.navigation
      if (nav) {
        nav[directions[pair]] = order[i - 1] ?? null
        nav[directions[pair + 1]] = order[i + 1] ?? null
      }
    })
  })
  if (index) for (const { rowIndex, navigation } of page) {
    if (!navigation) continue
    for (let k = 0; k < 6; k++) {
      const link = index.links[rowIndex * 6 + k]
      navigation[directions[k]] = link ? link - 1 : null
    }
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
    evidence: { component, frameType, basis, scope, ariaLabel: title, status: markCount ? "ok" : "empty",
      empty: !markCount, markCount, markCountByType: { ...markCountByType }, sourceRowCount: rows.length,
      drawnRowCount: markCount, omittedRowCount: rows.length - markCount, annotationCount: 0,
      width: outer[0], height: outer[1], plot: { x: origin[0], y: origin[1], width, height },
      warnings: markCount ? [] : ["EMPTY_SCENE"], ...(observations && { observations }),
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
  const rows = nodes.map((n, i) => {
    const stock = scene?.inventory?.lanes[i]
    if (stock) {
      return { id: n.id, ...inventoryAnchor(scene, stock), details: { inventory: inventoryReading(stock) } }
    }
    if (typeof n.id !== "string" || !Number.isFinite(n.x) || !Number.isFinite(n.y))
      throw Error("Layout has no identifiable node anchor")
    return { id: n.id, cells: [n.x, n.y], shape: { kind: "point", x: n.x, y: n.y, radius: 0 } }
  })
  return readingPage({ component, frameType: physics ? "physics" : "network", title: component,
    basis: "layout", scope: physics ? "body positions" : "node anchors", columns: ["Layout X", "Layout Y"],
    width: config?.width ?? 0, height: config?.height ?? 0, revision,
    relationships: !physics && !request.suppliedCandidates && relationshipReader(scene, component) }, rows, offset, limit)
}

export function selectedNetworkScene(report) {
  return report?.candidates?.[report.ranking?.selected]?.scene ?? report?.scene
}

export function inventoryReading({ opening, peak, closing, levels }) {
  return { opening, peak, closing, levels: levels.map(row => [...row]) }
}

export function inventoryAnchor(scene, stock) {
  const x = stock.anchor[0] * scene.width, y = stock.anchor[1] * scene.height
  return { cells: [x, y], shape: stock.peak ? { kind: "point", x, y, radius: 0 } : null }
}

// Index a committed layout once. Return fresh records for every reader, even
// when the same edge occurs in both endpoints' citations or in a bundled path.
export function relationshipReader(scene, kind, mounted = false) {
  if (!scene) return
  if (["tree", "cluster", "circlepack", "orbit", "treemap"].includes(kind)) {
    const parents = new Map(), children = new Map()
    for (const { id, parent } of scene.nodes) if (parent != null) {
      parents.set(id, parent)
      if (!children.has(parent)) children.set(parent, [])
      children.get(parent).push(id)
    }
    return id => {
      const ancestors = []
      for (let at = id; parents.has(at); at = parents.get(at)) ancestors.push(parents.get(at))
      return { kind: "hierarchy", ancestors: ancestors.reverse(), children: [...children.get(id) ?? []] }
    }
  }
  if (!["force", "arc", "radial", "chord", "sankey", "circular", "process", "network"].includes(kind)) return
  const records = new Map(), incident = new Map()
  for (const edge of scene.edges) for (const record of edge.records ?? [edge]) {
    const { id, source, target, value, startTime, endTime } = record
    if (records.has(id)) continue
    const link = { id, source, target, value, ...(startTime != null && { startTime, endTime }) }
    records.set(id, link)
    for (const key of new Set([source, target])) {
      if (!incident.has(key)) incident.set(key, [])
      incident.get(key).push(link)
    }
  }
  return key => {
    const prefixed = mounted && (kind === "sankey" || kind === "circular" || kind === "process" || kind === "network")
    if (prefixed && key.startsWith("link:")) return { kind: "link", link: { ...records.get(key.slice(5)) } }
    const id = prefixed ? key.slice(5) : key
    return { kind: "node", id, links: (incident.get(id) ?? []).map(link => ({ ...link })) }
  }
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

/** Name a link by its ID and ends. An ID that only repeats the ends adds nothing to read. */
export const linkLabel = ({ id, source, target }, name = id => id) =>
  (id === JSON.stringify([source, target]) ? "" : id + " · ") + name(source) + " → " + name(target)
