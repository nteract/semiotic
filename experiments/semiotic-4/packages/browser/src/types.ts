export type SourceId = string | number
export type Axis = "x" | "y"
export interface Plot { width: number, height: number }
export interface InputRow { id: SourceId, x?: number | null, y?: number | null, category?: string | null }
export type ScatterCommand = { expectedRevision: number } & (
  | { op: "append" | "update", row: InputRow }
  | { op: "appendBatch" | "replace", rows: InputRow[] }
  | { op: "remove", id: SourceId }
  | { op: "select", id: SourceId | null }
  | { op: "setCapacity", capacity: number }
  | { op: "resizeViewport", plot: Plot }
  | { op: "clear" | "retainSelected" }
)
export interface ScatterRequest {
  version: 2
  capacity: number
  plot: Plot
  idType?: "u32" | "string"
  labels?: Partial<Record<"title" | "xLabel" | "yLabel" | "seriesLabel", string>>
  points?: { radius?: number, opacity?: number, fill?: string, colors?: Record<string, string> }
  commands: ScatterCommand[]
}
/** Initial data and later pushes share the same bounded owner and row schema. */
export interface ScatterDiagnostic { error: string, id?: SourceId, field?: string }
export type ScatterReceipt = { revision: number } | ScatterDiagnostic

interface AxisPresentation {
  field: Axis
  label: string
  ticks: { value: number, pixel: number, label: string }[]
}
export interface ScatterScene {
  version: 2
  sourceRevision: number
  sceneRevision: number
  plot: Plot
  capacity: number
  selected: number | null
  xDomain: [number, number] | null
  yDomain: [number, number] | null
  marks: [number, number, number][]
  omissions: [number, Axis[]][]
  rows: { id: number, x: number | null, y: number | null, category?: string, fill?: string }[]
  sourceMap: [number, SourceId][]
  presentation: {
    title: string
    viewport: Plot
    plotRect: Plot & { x: number, y: number }
    markClip: "plotRect"
    axes: Record<Axis, AxisPresentation>
    legend: { label: string, fill: string, radius: number, opacity?: number }
    selected: number | null
    layers: string[]
    accessibility: {
      navigation: number[]
      table: { columns: { field: "id" | "category" | Axis, label: string }[], rowIds: number[] }
    }
    diagnostics: string[]
    evidence: { retained: number, drawn: number, omitted: number }
  }
}
export interface ScatterFrame { scene: ScatterScene, svg: string }
export interface ScatterDelta {
  baseRevision: number
  revision: number
  dropRows: number
  dropMarks: number
  dropOmissions: number
  rows: ScatterScene["rows"]
  sourceMap: ScatterScene["sourceMap"]
  marks: ScatterScene["marks"]
  omissions: ScatterScene["omissions"]
  selected: number | null
  geometry?: Pick<ScatterScene, "xDomain" | "yDomain"> &
    Pick<ScatterScene["presentation"], "viewport" | "plotRect" | "axes">
}

export type ScatterProject = (value: number, from: number, to: number, pixels: number) => number
export type ScatterHit = (revision: number, x: number, y: number) => number | null | undefined
export type * from "./semantic.js"
import type { SemanticScene } from "./semantic.js"

export interface ScatterOwner {
  semanticScene?(offset?: number, limit?: number): SemanticScene
  hit?: ScatterHit
  project?: ScatterProject
  delta?(baseRevision: number): ScatterDelta | null
  chrome?(): string
  dispatch(command: ScatterCommand): ScatterReceipt
  scene?(): ScatterScene
  frame(): ScatterFrame
  dispose(): void
}
export interface ScatterRuntime {
  createOwner(request: ScatterRequest): ScatterOwner
}
