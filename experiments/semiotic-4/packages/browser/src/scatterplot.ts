import { mountScatter, type MountedScatter, type ScatterMountOptions } from "./host.js"
import { loadScatterRuntime, type InputRow, type ScatterRequest, type SourceId } from "./runtime.js"
import type { ScatterSetting } from "./types.js"
import type { AnimationSpec } from "./animation.js"

export interface ScatterplotRow {
  id?: SourceId
  x?: number | Date | null
  y?: number | null
  time?: number | Date | null
  value?: number | null
  category?: string | null
  [field: string]: unknown
}
export interface ScatterplotRequest extends Partial<Pick<ScatterRequest, "plot" | "capacity" | "idType" | "labels" | "points" | "theme" | "axes" | "legend">>, ScatterSetting {
  /** Require a stable source ID on every row for linked readings. */
  idField?: string
  xField?: string
  yField?: string
  categoryField?: string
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
  const { data, idField, xField, yField, categoryField = "category", sizeField = "size", ...spec } = request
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
    return { id, ...(x !== undefined && { x: x instanceof Date ? x.getTime() : x }),
      ...(y !== undefined && { y }), ...(size !== undefined && { size }), ...(category !== undefined && { category }) } as InputRow
  }
  const owner = mountScatter(container, runtime, {
    version: 2, idType: "string", capacity: 50000,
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
  return Object.assign(owner, {
    ...(idField !== undefined && { contributorFrame() {
      const { rows } = owner.highlightSurface().readMarks!()
      return { sourceRevision: owner.presentedRevision,
        marks: Array.from(rows, ({ id }) => ({ id, members: [id] })) }
    } }),
    push(input: ScatterplotRow | ScatterplotRow[]) {
      const rows = Array.isArray(input) ? input : [input]
      const receipt = push(rows.map((row, i) => project(row, sequence + i)))
      if ("revision" in receipt) sequence += rows.length
      return receipt
    },
    setData(rows: ScatterplotRow[]) {
      const receipt = setData(rows.map(project))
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
