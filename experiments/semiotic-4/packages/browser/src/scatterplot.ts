import { mountScatter, type MountedScatter, type ScatterMountOptions } from "./host.js"
import { loadScatterRuntime, type InputRow, type ScatterRequest, type SourceId } from "./runtime.js"
import type { ScatterSetting, ScatterSymbol } from "./types.js"
import type { ScatterFurniture } from "./input.js"
import type { AnimationSpec } from "@semiotic-experiment/host-core/animation.js"

export interface ScatterplotRow {
  id?: SourceId
  x?: number | Date | null
  y?: number | null
  time?: number | Date | null
  value?: number | null
  category?: string | null
  symbol?: ScatterSymbol | null
  [field: string]: unknown
}
export interface ScatterplotRequest extends Partial<Pick<ScatterRequest, "plot" | "capacity" | "idType" | "points" | "theme">>, ScatterFurniture, ScatterSetting {
  /** Require a stable source ID on every row for linked readings. */
  idField?: string
  xField?: string
  yField?: string
  categoryField?: string
  symbolBy?: string
  symbolMap?: Record<string, ScatterSymbol>
  /** Resolve geometry before transport. The host validates the resulting shape with each row. */
  customMark?: (row: ScatterplotRow) => ScatterSymbol
  /** Name of the numeric measure to project when points.size is configured. Defaults to "size". */
  sizeField?: string
  data?: ScatterplotRow[]
  animation?: AnimationSpec
}
export interface MountedScatterplot extends Omit<MountedScatter, "push" | "setData"> {
  contributorFrame?(): { sourceRevision: number; marks: { id: SourceId; members: SourceId[] }[] }
  push(rows: ScatterplotRow | ScatterplotRow[]): ReturnType<MountedScatter["push"]>
  setData(rows: ScatterplotRow[]): ReturnType<MountedScatter["setData"]>
}

/** The same point geometry supports numeric coordinates and timestamped observations. */
export async function mountScatterplot(container: HTMLElement, request: ScatterplotRequest = {},
    options: ScatterMountOptions & {source?: string | URL | WebAssembly.Module} = {}): Promise<MountedScatterplot> {
  const { data, idField, xField, yField, categoryField = "category", sizeField = "size", symbolBy, symbolMap, customMark, ...spec } = request
  if (symbolBy !== undefined && (typeof symbolBy !== "string" || !symbolBy.trim())) throw TypeError("Expected a nonempty symbolBy")
  if (symbolMap !== undefined && (!symbolBy || !symbolMap || typeof symbolMap !== "object" || Array.isArray(symbolMap)))
    throw TypeError("Use a category map with symbolBy")
  if (customMark !== undefined && (typeof customMark !== "function" || symbolBy))
    throw TypeError("Use a customMark function or symbolBy")
  const sequenceOfSymbols = ["circle", "triangle", "diamond", "star", "square", "chevron", "cross", "wye"] as const
  const assigned = new Map<string, ScatterSymbol>()
  function resolveSymbol(row: ScatterplotRow) {
    if (customMark) return customMark(row)
    if (!symbolBy) return row.symbol
    const key = String(row[symbolBy])
    if (symbolMap && Object.hasOwn(symbolMap, key)) return symbolMap[key]
    if (!assigned.has(key)) {
      if (assigned.size >= 50000) throw RangeError("Use an explicit symbolMap beyond 50000 categories")
      assigned.set(key, sequenceOfSymbols[assigned.size % sequenceOfSymbols.length])
    }
    return assigned.get(key)
  }
  if (idField !== undefined && (typeof idField !== "string" || !idField.trim()))
    throw TypeError("Expected a nonempty idField")
  if (request.sizeField !== undefined && (!spec.points?.size || typeof sizeField !== "string" || !sizeField.length))
    throw TypeError("Use a nonempty sizeField with an explicit points.size scale")
  const runtime = await loadScatterRuntime(options.source)
  function project(row: ScatterplotRow, position: number): InputRow {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw TypeError("Expected a scatterplot row")
    const x = xField === undefined ? (Object.hasOwn(row, "x") ? row.x : row.time) : row[xField]
    const y = yField === undefined ? (Object.hasOwn(row, "y") ? row.y : row.value) : row[yField]
    const category = row[categoryField]
    const size = spec.points?.size ? row[sizeField] : undefined
    if (idField !== undefined && (!Object.hasOwn(row, idField) || row[idField] == null))
      throw TypeError("Expected a record ID at " + idField)
    const id = idField !== undefined ? row[idField] :
      row.id === undefined ? (spec.idType === "u32" ? position : "point-" + (position + 1)) : row.id
    // The Rust input decoder validates field types, finite coordinates and IDs.
    const symbol = resolveSymbol(row)
    return { id, ...(symbol !== undefined && { symbol }), ...(x !== undefined && { x: x instanceof Date ? x.getTime() : x }),
      ...(y !== undefined && { y }), ...(size !== undefined && { size }), ...(category !== undefined && { category }) } as InputRow
  }
  const owner = mountScatter(container, runtime, {
    version: 3, idType: "string", capacity: 50000,
    // A sparkline brings its own plot unless the request states one.
    ...(spec.mode === "sparkline" ? {} : { plot: {width: 540, height: 240} }), ...spec,
    ...(data !== undefined && { data: data.map(project) })
  }, { ...options, animation: options.animation ?? request.animation ?? { transition: true, changes: true } })
  try {
    await owner.animation?.ready
  } catch (error) {
    owner.dispose()
    throw error
  }
  let sequence = data?.length ?? 0
  const { push, setData, dispatch } = owner
  function withAssignments(write: () => ReturnType<typeof push>) {
    const before = assigned.size
    let accepted = false
    try {
      const receipt = write()
      accepted = "revision" in receipt
      return receipt
    } finally {
      if (!accepted && before !== assigned.size) {
        for (const key of Array.from(assigned.keys()).slice(before)) assigned.delete(key)
      }
    }
  }
  return Object.assign(owner, {
    ...(idField !== undefined && { contributorFrame() {
      const { rows } = owner.highlightSurface().readMarks!()
      return { sourceRevision: owner.presentedRevision,
        marks: Array.from(rows, ({ id }) => ({ id, members: [id] })) }
    } }),
    push(input: ScatterplotRow | ScatterplotRow[]) {
      const rows = Array.isArray(input) ? input : [input]
      const receipt = withAssignments(() => push(rows.map((row, i) => project(row, sequence + i))))
      if ("revision" in receipt) sequence += rows.length
      return receipt
    },
    setData(rows: ScatterplotRow[]) {
      const receipt = withAssignments(() => setData(rows.map(project)))
      if ("revision" in receipt) sequence = rows.length
      return receipt
    },
    dispatch(command: Parameters<typeof dispatch>[0]) {
      const receipt = dispatch(command)
      if ("revision" in receipt) {
        if (command.op === "clear") sequence = 0
        if (command.op === "replace") sequence = command.rows.length
        if (command.op === "append") sequence++
        if (command.op === "appendBatch") sequence += command.rows.length
      }
      return receipt
    }
  })
}
