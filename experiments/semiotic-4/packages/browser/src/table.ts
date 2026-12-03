import type { ScatterDelta, ScatterScene } from "./types.js"

type TableScene = Pick<ScatterScene, "rows" | "sourceMap"> & {
  presentation: { title: string, accessibility: Pick<ScatterScene["presentation"]["accessibility"], "table"> }
}

export function indexScene<T extends TableScene>(scene: T) {
  return { scene, rows: new Map(scene.rows.map(row => [row.id, row])), sources: new Map(scene.sourceMap) }
}

type IndexedScene = ReturnType<typeof indexScene>

function setCells(row: HTMLTableRowElement, values: string[], header = false) {
  while (row.cells.length > values.length) row.deleteCell(-1)
  for (const [i, text] of values.entries()) {
    let cell = row.cells[i]
    if (!cell) {
      cell = row.ownerDocument.createElement(header ? "th" : "td")
      if (header) cell.scope = "col"
      row.append(cell)
    }
    if (cell.textContent !== text) cell.textContent = text
  }
}

/** Keep the same HTML rows and cells for records that survive a transition. */
export function scatterTable(doc: Document) {
  const table = doc.createElement("table")
  const caption = table.createCaption()
  const header = table.createTHead().insertRow()
  const body = table.createTBody()
  const live = new Map<number, HTMLTableRowElement>()

  function prepare(next: IndexedScene, previous?: IndexedScene) {
    const p = next.scene.presentation
    const { columns, rowIds } = p.accessibility.table
    const old = previous?.scene.presentation.accessibility.table
    const sameFields = old?.columns.length === columns.length && columns.every((col, i) => col.field === old.columns[i].field)
    const sameHeader = sameFields && columns.every((col, i) => col.label === old.columns[i].label)
    const sameOrder = old?.rowIds.length === rowIds.length && rowIds.every((id, i) => old.rowIds[i] === id)
    const created = new Map<number, HTMLTableRowElement>()
    const updates: [HTMLTableRowElement, string[]][] = []
    // Validate and prepare all new content before touching the displayed table.
    for (const id of rowIds) {
      const row = next.rows.get(id)
      if (!row || !next.sources.has(id)) throw new Error("Missing accessible record " + id)
      const prior = previous?.rows.get(id)
      if (sameFields && prior && prior.x === row.x && prior.y === row.y && prior.category === row.category && previous!.sources.get(id) === next.sources.get(id)) continue
      const cells = columns.map(col => String((col.field === "id" ? next.sources.get(id) : row[col.field]) ?? "Missing"))
      const existing = live.get(id)
      if (existing) updates.push([existing, cells])
      else {
        const tr = doc.createElement("tr")
        tr.dataset.recordId = String(id)
        setCells(tr, cells)
        created.set(id, tr)
      }
    }
    return () => {
      if (!previous || previous.scene.presentation.title !== p.title) caption.textContent = p.title + " data"
      if (!sameHeader) setCells(header, columns.map(col => col.label), true)
      for (const [tr, cells] of updates) setCells(tr, cells)
      if (sameOrder) return
      const remaining = new Set(rowIds)
      for (const [id, tr] of live) {
        if (!remaining.has(id)) {
          tr.remove()
          live.delete(id)
        }
      }
      for (const [id, tr] of created) live.set(id, tr)
      const focused = doc.activeElement
      let cursor = body.firstElementChild
      const tail = doc.createDocumentFragment()
      for (const id of rowIds) {
        const tr = live.get(id)!
        if (tr === cursor) cursor = cursor.nextElementSibling
        else if (!cursor && !tr.parentNode) tail.append(tr)
        else if (tr.parentNode === body && body.isConnected && typeof body.moveBefore === "function") body.moveBefore(tr, cursor)
        else body.insertBefore(tr, cursor)
      }
      if (tail.firstChild) body.append(tail)
      if (focused instanceof doc.defaultView!.HTMLElement && body.contains(focused) && doc.activeElement !== focused) {
        focused.focus({ preventScroll: true })
      }
    }
  }
  function prepareDelta(previous: IndexedScene, delta: ScatterDelta) {
    const columns = previous.scene.presentation.accessibility.table.columns
    const fragment = doc.createDocumentFragment()
    const created: [number, HTMLTableRowElement][] = []
    for (const [i, row] of delta.rows.entries()) {
      const source = delta.sourceMap[i]
      if (!source || source[0] !== row.id) throw new Error("Missing accessible record " + row.id)
      const tr = doc.createElement("tr")
      tr.dataset.recordId = String(row.id)
      setCells(tr, columns.map(col => String((col.field === "id" ? source[1] : row[col.field]) ?? "Missing")))
      fragment.append(tr)
      created.push([row.id, tr])
    }
    return () => {
      for (let i = 0; i < delta.dropRows; i++) {
        const id = previous.scene.rows[i].id
        live.get(id)?.remove()
        live.delete(id)
      }
      for (const [id, tr] of created) live.set(id, tr)
      if (fragment.firstChild) body.append(fragment)
    }
  }
  return {
    element: table, prepare, prepareDelta,
    dispose() {
      live.clear()
      body.replaceChildren()
      table.replaceChildren()
    }
  }
}
