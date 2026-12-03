import type { ScatterDelta, ScatterScene } from "./types.js"

type TableScene = Pick<ScatterScene, "rows" | "sourceMap"> & {
  presentation: { title: string, accessibility: Pick<ScatterScene["presentation"]["accessibility"], "table"> }
}

export function indexScene<T extends TableScene>(scene: T) {
  return { scene, rows: new Map(scene.rows.map(row => [row.id, row])), sources: new Map(scene.sourceMap) }
}

export const TABLE_PAGE_SIZE = 100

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

  let pageOffset = 0
  let published: IndexedScene | undefined
  const previousPage = doc.createElement("button"), nextPage = doc.createElement("button")
  previousPage.type = nextPage.type = "button"
  previousPage.textContent = "Previous rows"
  nextPage.textContent = "Next rows"
  const summary = doc.createElement("span")
  summary.setAttribute("role", "status")
  function changePage(step: number) {
    if (published) prepare(published, undefined, pageOffset + step * TABLE_PAGE_SIZE)()
  }
  previousPage.onclick = () => changePage(-1)
  nextPage.onclick = () => changePage(1)

  function prepare(next: IndexedScene, previous?: IndexedScene, requestedOffset = pageOffset, staged?: ScatterDelta) {
    const p = next.scene.presentation
    const { columns, rowIds: allIds } = p.accessibility.table
    const lastOffset = Math.max(0, Math.floor((allIds.length - 1) / TABLE_PAGE_SIZE) * TABLE_PAGE_SIZE)
    const offset = Math.min(lastOffset, Math.max(0, requestedOffset))
    const rowIds = allIds.slice(offset, offset + TABLE_PAGE_SIZE)
    const old = previous?.scene.presentation.accessibility.table
    const sameFields = old?.columns.length === columns.length && columns.every((col, i) => col.field === old.columns[i].field)
    const sameHeader = sameFields && columns.every((col, i) => col.label === old.columns[i].label)
    const sameOrder = !!old && offset === pageOffset && live.size === rowIds.length && rowIds.every((id, i) => old.rowIds[offset + i] === id)
    const newRows = staged && new Map(staged.rows.map(row => [row.id, row]))
    const newSources = staged && new Map(staged.sourceMap)
    const created = new Map<number, HTMLTableRowElement>()
    const updates: [HTMLTableRowElement, string[]][] = []
    // Validate and prepare all new content before touching the displayed table.
    for (const id of rowIds) {
      const row = newRows?.get(id) ?? next.rows.get(id)
      const source = newSources?.get(id) ?? next.sources.get(id)
      if (!row || source === undefined) throw new Error("Missing accessible record " + id)
      const prior = previous?.rows.get(id)
      if (live.has(id) && sameFields && prior && prior.x === row.x && prior.y === row.y && prior.category === row.category && previous!.sources.get(id) === source) continue
      const cells = columns.map(col => String((col.field === "id" ? source : row[col.field]) ?? "Missing"))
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
      pageOffset = offset
      published = next
      if (allIds.length > TABLE_PAGE_SIZE) {
        if (!table.tFoot) {
          const cell = table.createTFoot().insertRow().insertCell()
          cell.colSpan = columns.length
          cell.append(previousPage, summary, nextPage)
        }
        previousPage.disabled = offset === 0
        nextPage.disabled = offset === lastOffset
        summary.textContent = "Rows " + (offset + 1) + "–" + (offset + rowIds.length) + " of " + allIds.length
      } else table.deleteTFoot()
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
      published = undefined
      previousPage.onclick = nextPage.onclick = null
      live.clear()
      body.replaceChildren()
      table.replaceChildren()
    }
  }
}
