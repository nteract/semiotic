import { keyedTable, type TableSource } from "./keyed-table.js"

type Cell = string | number | null | undefined
/** The part of a scatter scene its data table reads. A live scene and a sealed snapshot both have it. */
export interface TableScene {
  rows: readonly { id: number, x: number | null, y: number | null, category?: string,
    vertices?: [number, number][], size?: number | null, radius?: number | null, coincident?: number | null }[]
  sourceMap: readonly (readonly [number, string | number])[]
  presentation: {
    title: string
    accessibility: { table: { columns: readonly { field: "id" | "x" | "y" | "category" | "size" | "coincident", label: string }[], rowIds: readonly number[] } }
  }
}
/** Rows and source names a staged update adds before it is published. */
export interface StagedRows {
  rows: TableScene["rows"]
  sourceMap: TableScene["sourceMap"]
}

export function indexScene<T extends TableScene>(scene: T) {
  return { scene, rows: new Map(scene.rows.map(row => [row.id, row])), sources: new Map(scene.sourceMap.map(([id, name]) => [id, name])) }
}

type IndexedScene = { scene: TableScene, rows: Map<number, TableScene["rows"][number]>, sources: Map<number, string | number> }

/** The rows a scene shows, read a page at a time. Rows a staged update carries take precedence. */
function source(next: IndexedScene, staged?: StagedRows): TableSource<number> {
  const { title, accessibility } = next.scene.presentation
  const { columns, rowIds } = accessibility.table
  const newRows = staged && new Map(staged.rows.map(row => [row.id, row]))
  const newSources = staged && new Map(staged.sourceMap.map(([id, name]) => [id, name]))
  return {
    caption: title + " data",
    columns: columns.map(column => column.label),
    total: rowIds.length,
    rows(offset, limit) {
      return rowIds.slice(offset, offset + limit).map(id => {
        const row = newRows?.get(id) ?? next.rows.get(id)
        const name = newSources?.get(id) ?? next.sources.get(id)
        if (!row || name === undefined) throw new Error("Missing accessible record " + id)
        return { id, selectable: row.x != null && row.y != null && row.size !== null, cells: columns.map(column => String(((column.field === "id" ? name : row[column.field]) as Cell) ?? "Missing")) }
      })
    }
  }
}

/** Keep the same HTML rows and cells for records that survive a transition. */
export function scatterTable(doc: Document, onActivate?: (id: number) => void,
  sourceKey?: (id: number) => string | number | undefined) {
  const table = keyedTable<number>(doc, { rowAttribute: "data-record-id", onActivate, sourceKey })
  return {
    element: table.element,
    /** Build the next page of rows. The returned function publishes them. */
    prepare(next: IndexedScene, staged?: StagedRows) { return table.prepare(source(next, staged)) },
    focus: table.focus, track: table.track, highlightRows: table.highlightRows,
    dispose: table.dispose
  }
}
