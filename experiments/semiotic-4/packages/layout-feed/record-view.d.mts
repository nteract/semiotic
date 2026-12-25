import type { BrushRequest, ChartAnswerLayer, ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, ChartState, TitleRequest } from "./chart-frame.mjs"
import type { ReadingFact } from "@semiotic-experiment/host-core/core/marks.js"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"

export type RecordView = "intersections" | "parallel-coordinates" | "trajectories" | "weighted-matrix" | "weighted-network"
export interface RecordRow {
  id: string | number
  sets?: readonly string[]
  weight?: number
  values?: readonly number[]
  path?: readonly string[]
}
export interface RecordSchema {
  sets?: readonly string[]
  dimensions?: readonly { name: string; domain: readonly [number, number] }[]
  stages?: readonly { name: string; categories: readonly string[] }[]
}
export interface RecordInputs extends RecordSchema {
  capacity?: number
  data?: readonly RecordRow[]
}
export interface RecordGroup {
  readonly id: string
  readonly members: readonly (string | number)[]
}
export interface RecordMark extends RecordGroup {
  readonly key: readonly string[] | readonly number[]
  readonly label: string
  readonly value: number
}
export interface RecordState {
  generation: number
  sourceRevision: number
  size: number
  selection: (RecordGroup & { readonly generation: number; readonly sourceRevision: number }) | null
}
interface RecordFeed {
  push(data: RecordRow | readonly RecordRow[]): RecordState
  reset(data?: readonly RecordRow[]): RecordState
}
export interface RecordFrame extends RecordFeed {
  readonly schema: Readonly<Required<RecordSchema>>
  rows(): Readonly<Required<RecordRow>>[]
  state(): RecordState
  marks(kind: RecordView): readonly RecordMark[]
  select(kind: RecordView, id: string | null): RecordState
  subscribe(listener: (state: RecordState) => void): () => void
}
/** Sharp bounds given only a total weight and three co-membership weights. */
export function tripleWeightRange(total: number, ab: number, ac: number, bc: number): { low: number; high: number }
export function createRecordFrame(inputs: RecordInputs): RecordFrame
export type RecordRequest = ({ frame: RecordFrame } | RecordInputs) &
  Pick<ChartFrameRequest, "theme" | "styleRules" | "intent"> & {
    title?: TitleRequest
    description?: string
    showIds?: boolean
    /**
     * A record view draws its axes from its records, so its request says only
     * which of them a reader can brush. Parallel coordinates take
     * `axes.y.brush`: every measure gets a brush of its own, and
     * `state().brushed` is keyed by the measures' names. Intersections take
     * `axes.x.brush`, along their counts. The other record views have no
     * numeric axis and refuse a brush.
     */
    axes?: { x?: { brush?: boolean | BrushRequest }; y?: { brush?: boolean | BrushRequest } }
  }
export type RecordOptions = Pick<ChartFrameOptions, "onChange" | "tooltip" | "viewSource"> & {
  annotations?: ChartAnswerLayer<SVGSVGElement>
  renderer?: "svg"
  animation?: false
}
export interface RecordHandle extends RecordFeed, Pick<ChartFrameHandle<never>,
  "geometryRevision" | "brush" | "update" | "intent" | "setAnswerAnnotations" | "annotationScene"> {
  readonly frame: RecordFrame
  select(id: string | null): boolean
  highlightSurface(): import("@semiotic-experiment/host-core/core/keyed-table.js").HighlightSurface
  state(): ChartState
  subscribe(listener: (state: ChartState) => void): () => void
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  semanticFrames(): { version: 1; origin: "declared"; layers: { id: string; facts: ReadingFact[] }[]
    matches: { frame: string; layers: string[] }[] }
  contributorFrame(): { sourceRevision: number; marks: RecordGroup[] }
  dispose(): void
}
type RecordMount = (container: HTMLElement, request: RecordRequest, options?: RecordOptions) => Promise<RecordHandle>
export const mountIntersections: RecordMount
export const mountParallelCoordinates: RecordMount
export const mountTrajectories: RecordMount
export const mountWeightedMatrix: RecordMount
export const mountWeightedNetwork: RecordMount
