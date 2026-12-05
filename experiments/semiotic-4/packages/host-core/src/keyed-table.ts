/** Rows of the accessible table are shown one page at a time. */
export const TABLE_PAGE_SIZE = 100

export interface TableRow<Id extends string | number> { id: Id, cells: string[] }

/** What a table shows. `rows` is asked only for the page on screen, so a million-row chart builds a hundred. */
export interface TableSource<Id extends string | number> {
  caption: string
  columns: string[]
  total: number
  /** The rows of one page. Throwing here refuses the whole update before the table changes. */
  rows(offset: number, limit: number): TableRow<Id>[]
}

export interface KeyedTableOptions {
  pageSize?: number
  /** A data attribute that carries each row's id, such as `data-record-id`. */
  rowAttribute?: string
  /** Paging controls sit in the table's footer, or in an element the host places after it. */
  controls?: "footer" | "after"
  /** The text between the paging buttons. */
  summary?(offset: number, shown: number, total: number): string
  /** The reader asked for another page. Without this the table shows it from its last source. */
  onPage?(offset: number): void
}

function setCells(row: HTMLTableRowElement, values: string[], header = false) {
  while (row.cells.length > values.length) row.deleteCell(-1)
  for (const [i, text] of values.entries()) {
    let cell = row.cells[i]
    if (!cell) {
      cell = row.ownerDocument.createElement(header ? "th" : "td")
      if (header) (cell as HTMLTableCellElement).scope = "col"
      row.append(cell)
    }
    if (cell.textContent !== text) cell.textContent = text
  }
}

/**
 * The data table behind every chart. A record keeps its row and cell
 * elements for as long as it stays on the page, so a screen reader's place
 * and keyboard focus survive an update. More than a page of records gains
 * previous and next controls; every record stays reachable.
 *
 * An update has two steps. `prepare` builds everything new and may throw;
 * the function it returns changes the document and cannot fail.
 */
export function keyedTable<Id extends string | number>(doc: Document, options: KeyedTableOptions = {}) {
  const pageSize = options.pageSize ?? TABLE_PAGE_SIZE
  const table = doc.createElement("table")
  const caption = table.createCaption()
  const header = table.createTHead().insertRow()
  const body = table.createTBody()
  const live = new Map<Id, HTMLTableRowElement>()

  let pageOffset = 0
  let published: TableSource<Id> | undefined
  const previous = doc.createElement("button"), next = doc.createElement("button")
  previous.type = next.type = "button"
  previous.textContent = "Previous rows"
  next.textContent = "Next rows"
  const summary = doc.createElement("span")
  summary.setAttribute("role", "status")
  const after = options.controls === "after" ? doc.createElement("div") : undefined
  if (after) {
    after.hidden = true
    after.append(previous, summary, next)
  }
  function turn(step: number) {
    const offset = Math.max(0, pageOffset + step * pageSize)
    if (options.onPage) options.onPage(offset)
    else if (published) prepare(published, offset)()
  }
  previous.onclick = () => turn(-1)
  next.onclick = () => turn(1)

  function prepare(source: TableSource<Id>, requestedOffset = pageOffset) {
    const lastOffset = Math.max(0, Math.floor((source.total - 1) / pageSize) * pageSize)
    const offset = Math.min(lastOffset, Math.max(0, requestedOffset))
    // Validate and prepare all new content before touching the displayed table.
    const rows = source.rows(offset, pageSize)
    const created = new Map<Id, HTMLTableRowElement>()
    const updates: [HTMLTableRowElement, string[]][] = []
    for (const { id, cells } of rows) {
      const existing = live.get(id)
      if (existing) updates.push([existing, cells])
      else {
        const tr = doc.createElement("tr")
        if (options.rowAttribute) tr.setAttribute(options.rowAttribute, String(id))
        setCells(tr, cells)
        created.set(id, tr)
      }
    }
    return () => {
      pageOffset = offset
      published = source
      const paged = source.total > pageSize
      if (after) after.hidden = !paged
      else if (paged) {
        if (!table.tFoot) table.createTFoot().insertRow().insertCell().append(previous, summary, next)
        table.tFoot!.rows[0].cells[0].colSpan = source.columns.length
      } else table.deleteTFoot()
      if (paged) {
        previous.disabled = offset === 0
        next.disabled = offset === lastOffset
        const text = options.summary?.(offset, rows.length, source.total) ??
          "Rows " + (rows.length ? offset + 1 : 0) + "–" + (offset + rows.length) + " of " + source.total
        if (summary.textContent !== text) summary.textContent = text
      }
      if (caption.textContent !== source.caption) caption.textContent = source.caption
      setCells(header, source.columns, true)
      for (const [tr, cells] of updates) setCells(tr, cells)
      const order = rows.map(row => row.id)
      if (!created.size && live.size === order.length && order.every((id, i) => body.rows[i] === live.get(id))) return
      const remaining = new Set(order)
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
      for (const id of order) {
        const tr = live.get(id)!
        if (tr === cursor) cursor = cursor.nextElementSibling
        else if (!cursor && !tr.parentNode) tail.append(tr)
        else if (tr.parentNode === body && body.isConnected && typeof (body as { moveBefore?: unknown }).moveBefore === "function") {
          (body as unknown as { moveBefore(node: Node, child: Node | null): void }).moveBefore(tr, cursor)
        } else body.insertBefore(tr, cursor)
      }
      if (tail.firstChild) body.append(tail)
      if (focused instanceof doc.defaultView!.HTMLElement && body.contains(focused) && doc.activeElement !== focused) {
        focused.focus({ preventScroll: true })
      }
    }
  }
  return {
    element: table,
    /** Present when `controls` is `"after"`: place it after the table and add to it freely. */
    controls: after,
    previous, next, summary,
    get offset() { return pageOffset },
    get pageSize() { return pageSize },
    prepare,
    dispose() {
      published = undefined
      previous.onclick = next.onclick = null
      live.clear()
      body.replaceChildren()
      table.replaceChildren()
      after?.remove()
    }
  }
}

export type KeyedTable<Id extends string | number> = ReturnType<typeof keyedTable<Id>>
