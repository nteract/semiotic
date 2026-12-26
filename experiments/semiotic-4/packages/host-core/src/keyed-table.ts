import { columnChart, columnSeries, type SummaryKind } from "./column-chart.js"
import { cursorIndex, focusControl, navigationIntent } from "./keyboard.js"
import type { SemanticEvidence, SemanticRow } from "./semantic.js"

/** Membership uses the displayed reading, independent of keyboard navigation. */
export type LinkRow = Pick<SemanticRow, "id" | "rowIndex" | "cells" | "shape" | "details">
export interface LinkSnapshot {
  evidence: Pick<SemanticEvidence, "width" | "height" | "plot">
  rows: Iterable<LinkRow>
}

/** Rows of the accessible table are shown one page at a time. */
export const TABLE_PAGE_SIZE = 100

export interface RowHighlight {
  relation: string
  description: string
  stroke: string
  dash: readonly number[]
}
export type RowHighlights = ReadonlyMap<string | number, RowHighlight>

/** Use typed keys rather than DOM attributes or the position of a button. */
export interface ButtonFocus {
  read(active: Element): string | number | undefined
  restore(id: string | number, preview?: boolean): void
}

export function buttonFocus<Id extends string | number>(buttons: ReadonlyMap<Id, HTMLButtonElement>,
  key: (id: Id) => string | number | undefined = id => id): ButtonFocus {
  return {
    read(active) {
      for (const [id, button] of buttons) if (active === button) return key(id)
    },
    restore(target, preview) {
      for (const [id, button] of buttons) {
        if (key(id) !== target) continue
        const details = button.closest("table")?.parentElement
        if (details?.tagName === "DETAILS") (details as HTMLDetailsElement).open = true
        focusControl(button, preview)
        return
      }
    }
  }
}

/** Plot and table share the same typed mark IDs, including when the table pages. */
export interface HighlightSurface {
  element: HTMLElement
  tableFocus?: ButtonFocus
  /** SVG marks can own DOM focus after Escape has cleared the preview. */
  markId?(active: Element): string | number | undefined
  focusMark?(id: string | number, preview?: boolean): void
  legend?: {
    controls: import("./series.js").LegendControls
    series(row: LinkRow): string | undefined
  }
  readMarks?(): LinkSnapshot
  markRevision?(): number
  highlightRows?(marks: RowHighlights, attachment: symbol): void
  subscribeSelection?(listener: (id: string | number | null) => void): () => void
  contributorFrame?(): {
    sourceRevision: number
    marks: readonly { id: string | number; members: readonly (string | number)[] }[]
  }
  subscribeGeometry?(listener: () => void): () => void
  /** The parts of the plot a reader has brushed, in the pixels the marks are measured in. Linked charts read the marks inside them. */
  brushRegions?(): readonly import("./brush.js").BrushRegion[]
  paths?(id: string | number): readonly Path2D[] | undefined
}

export interface TableRow<Id extends string | number> {
  id: Id
  cells: string[]
  /** Unformatted observations for column charts when display cells contain units. */
  values?: readonly (number | string | null)[]
  selectable?: boolean
  /** A linked view can contain just part of a pin, or include other records. */
  pressed?: boolean | "mixed"
  label?: string
}

/** What a table shows. `rows` is asked only for the page on screen, so a million-row chart builds a hundred. */
export interface TableSource<Id extends string | number> {
  caption: string
  columns: string[]
  summaries?: readonly (SummaryKind | false | undefined)[]
  total: number
  /** The rows of one page. Throwing here refuses the whole update before the table changes. */
  rows(offset: number, limit: number): TableRow<Id>[]
}

export interface KeyedTableOptions<Id extends string | number = string | number> {
  /** Let the chart owner toggle a drawn mark by its native ID. Read-only tables omit this. */
  onActivate?(id: Id): void
  sourceKey?(id: Id): string | number | undefined
  pageSize?: number
  /** Delay summary graphics until the reader asks to see a collapsed table. */
  disclosure?: HTMLDetailsElement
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
    if (header && !cell.firstElementChild) cell.append(row.ownerDocument.createElement("span"))
    const content = header ? cell.firstElementChild! : cell.firstElementChild?.tagName === "BUTTON" ? cell.firstElementChild : cell
    if (content.textContent !== text) content.textContent = text
  }
}

/** A legend entry and a table reading share the same relation and accessible description. */
export function buttonHighlights<Id extends string | number>(buttons: ReadonlyMap<Id, HTMLButtonElement>) {
  type SourceKey = (id: Id) => string | number | undefined
  const layers = new Map<symbol, { marks: RowHighlights; key?: SourceKey }>()
  function highlight(id: Id, button: HTMLButtonElement) {
    let reading: RowHighlight | undefined
    let description = ""
    for (const { marks, key } of layers.values()) {
      const source = key ? key(id) : id
      const match = source === undefined ? undefined : marks.get(source)
      if (match) {
        reading = match
        description += (description ? ". " : "") + match.description
      }
    }
    if (reading) {
      button.dataset.linkRelation = reading.relation
      button.setAttribute("aria-description", description)
      button.style.textDecorationColor = reading.stroke
      button.style.textDecorationThickness = "3px"
      button.style.textDecorationStyle = !reading.dash.length ? "solid" : reading.relation === "overlap" ? "dotted" : "dashed"
    } else if (button.hasAttribute("data-link-relation")) {
      button.removeAttribute("data-link-relation")
      button.removeAttribute("aria-description")
      button.style.textDecorationColor = ""
      button.style.textDecorationThickness = ""
      button.style.textDecorationStyle = button.getAttribute("aria-pressed") === "true" ? "double" : "solid"
    }
  }
  function highlightRows(marks: RowHighlights, attachment: symbol, key?: SourceKey) {
    if (marks.size) layers.set(attachment, { marks, key })
    else layers.delete(attachment)
    for (const [id, button] of buttons) highlight(id, button)
  }

  return { layers, highlight, highlightRows }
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
export function keyedTable<Id extends string | number>(doc: Document, options: KeyedTableOptions<Id> = {}) {
  const pageSize = options.pageSize ?? TABLE_PAGE_SIZE
  const table = doc.createElement("table")
  table.dataset.semioticTable = "readings"
  table.style.cssText = "color:var(--semiotic-table-text,inherit);background:var(--semiotic-table-background,transparent)"
  if (options.onActivate) table.setAttribute("aria-description",
    "Move between readings with Up and Down. Enter or Space toggles a selection.")
  const caption = table.createCaption()
  const header = table.createTHead().insertRow()
  const body = table.createTBody()
  const live = new Map<Id, HTMLTableRowElement>()

  // One Tab stop for the page, regardless of the number of readings.
  // Keep native keys (including numeric scatter IDs) out of DOM string conversions.
  let anchor: Id | undefined
  let selected: Id | null = null
  let current: Id | null = null
  const buttons = new Map<Id, HTMLButtonElement>()
  const matches = new Map<Id, boolean | "mixed">()
  const { layers, highlight, highlightRows } = buttonHighlights(buttons)

  function tabStop(id: Id) {
    if (anchor === id && buttons.get(id)?.tabIndex === 0) return
    const previous = anchor === undefined ? undefined : buttons.get(anchor)
    if (previous) previous.tabIndex = -1
    anchor = id
    buttons.get(id)!.tabIndex = 0
  }

  function addButton(id: Id, tr: HTMLTableRowElement) {
    const cell = tr.cells[0]
    const button = doc.createElement("button")
    button.type = "button"
    button.tabIndex = -1
    button.textContent = cell.textContent
    button.style.cssText = "font:inherit;color:inherit;background:transparent;border:0;padding:2px 4px;text-align:start;text-decoration:underline;cursor:pointer"
    cell.replaceChildren(button)
    buttons.set(id, button)
    button.onfocus = () => tabStop(id)
    button.onclick = () => {
      if (buttons.get(id) === button && button.getAttribute("aria-disabled") !== "true") options.onActivate?.(id)
    }
    button.onkeydown = event => {
      const intent = navigationIntent(event)
      if (!intent || event.shiftKey || event.key === "ArrowLeft" || event.key === "ArrowRight") return
      const at = cursorIndex(intent, tr.sectionRowIndex, body.rows.length)
      if (at === null) return
      event.preventDefault()
      body.rows[at]?.querySelector("button")?.focus()
    }
    return button
  }

  function forget(id: Id) {
    if (anchor === id) anchor = undefined
    const button = buttons.get(id)
    if (button) button.onclick = button.onfocus = button.onkeydown = null
    buttons.delete(id)
    matches.delete(id)
  }

  function reflect(id: Id | null) {
    if (id === null) return
    const button = buttons.get(id)
    if (!button) return
    const tr = live.get(id)!
    const pressed = matches.get(id) ?? (id === selected && !button.hasAttribute("aria-disabled"))
    const reading = id === current
    if (layers.size) highlight(id, button)
    if (button.getAttribute("aria-pressed") === String(pressed) && tr.hasAttribute("aria-current") === reading) return
    button.setAttribute("aria-pressed", String(pressed))
    if (!button.hasAttribute("data-link-relation")) button.style.textDecorationStyle = pressed ? "double" : "solid"
    if (reading) tr.setAttribute("aria-current", "true")
    else tr.removeAttribute("aria-current")
    tr.style.outline = id === current ? "2px dotted currentColor" : pressed === "mixed"
      ? "2px dashed currentColor" : pressed ? "2px solid currentColor" : ""
  }

  /** Mirror a chart without turning the page, moving focus or feeding an event back. */
  function track(chosen: Id | null, cursor: Id | null) {
    if (!options.onActivate || (selected === chosen && current === cursor)) return
    const changed = new Set([selected, current, chosen, cursor])
    selected = chosen
    current = cursor
    for (const id of changed) reflect(id)
  }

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
    if (options.onActivate) body.rows[0]?.querySelector("button")?.focus()
  }
  previous.onclick = () => turn(-1)
  next.onclick = () => turn(1)

  const disclosure = options.disclosure
  let pageRows: TableRow<Id>[] = []
  function drawSummaries() {
    if (!published) return
    const paged = published.total > pageSize
    for (const [i, label] of published.columns.entries()) {
      const kind = published.summaries?.[i]
      const skip = kind === false || (!kind && /^(id|record ids?|status)$/i.test(label))
      const series = skip || (disclosure && !disclosure.open) ? undefined :
        columnSeries(pageRows.map(row => (row.values ?? row.cells)[i]), kind)
      columnChart(header.cells[i], label + (paged ? " (this page)" : ""), series)
    }
  }
  if (disclosure) {
    disclosure.dataset.semioticDisclosure = ""
    disclosure.style.color = "var(--semiotic-table-text,inherit)"
    disclosure.style.background = "var(--semiotic-table-background,transparent)"
    disclosure.addEventListener("toggle", drawSummaries)
  }

  function prepare(source: TableSource<Id>, requestedOffset = pageOffset) {
    const lastOffset = Math.max(0, Math.floor((source.total - 1) / pageSize) * pageSize)
    const offset = Math.min(lastOffset, Math.max(0, requestedOffset))
    // Validate and prepare all new content before touching the displayed table.
    const rows = source.rows(offset, pageSize)
    if (options.onActivate && rows.some(row => !row.cells.length)) throw TypeError("Expected a label cell for each reading")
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
      const focused = doc.activeElement
      const hadFocus = body.contains(focused)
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
      pageRows = rows
      if (!disclosure || disclosure.open) drawSummaries()
      for (const [tr, cells] of updates) setCells(tr, cells)
      const order = rows.map(row => row.id)
      const ordered = !created.size && live.size === order.length && order.every((id, i) => body.rows[i] === live.get(id))
      if (ordered && !options.onActivate) return
      if (!ordered) {
        const remaining = new Set(order)
        for (const [id, tr] of live) {
          if (!remaining.has(id)) {
            forget(id)
            tr.remove()
            live.delete(id)
          }
        }
        for (const [id, tr] of created) live.set(id, tr)
      }
      if (options.onActivate) {
        for (const { id, cells, selectable, pressed, label: description } of rows) {
          if (pressed === undefined) matches.delete(id)
          else matches.set(id, pressed)
          const button = buttons.get(id) ?? addButton(id, live.get(id)!)
          const label = description ?? cells.map((cell, i) => [source.columns[i], cell].filter(Boolean).join(" ")).join(", ")
          const disabled = selectable === false
          const name = label + (disabled ? ", not drawn" : "")
          if (button.getAttribute("aria-label") !== name) button.setAttribute("aria-label", name)
          if (disabled !== button.hasAttribute("aria-disabled")) {
            if (disabled) button.setAttribute("aria-disabled", "true")
            else button.removeAttribute("aria-disabled")
            button.style.cursor = disabled ? "default" : "pointer"
            button.style.textDecorationLine = disabled ? "none" : "underline"
          }
          reflect(id)
        }
        if (rows.length && anchor === undefined) tabStop(rows[0].id)
      }
      if (ordered) return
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
      } else if (options.onActivate && hadFocus && !body.contains(focused)) {
        if (anchor !== undefined && buttons.has(anchor)) buttons.get(anchor)!.focus({ preventScroll: true })
        else { table.tabIndex = -1; table.focus({ preventScroll: true }) }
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
    prepare, track, highlightRows,
    focus: buttonFocus(buttons, options.sourceKey),
    dispose() {
      disclosure?.removeEventListener("toggle", drawSummaries)
      pageRows = []
      published = undefined
      previous.onclick = next.onclick = null
      for (const id of buttons.keys()) forget(id)
      layers.clear()
      live.clear()
      body.replaceChildren()
      table.replaceChildren()
      after?.remove()
    }
  }
}

export type KeyedTable<Id extends string | number> = ReturnType<typeof keyedTable<Id>>
