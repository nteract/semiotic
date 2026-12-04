import type { AnimationSpec, AnimationSource, AnimationController } from "./animation.js"
import type { ChartAnnotation } from "./annotation-spec.js"

export type * from "./semantic.js"
import type { AnswerCallout, PlacedAnnotationScene, SemanticScene } from "./semantic.js"

export interface StaticLabels {
  title: string
  xLabel: string
  yLabel: string
  seriesLabel: string
}

interface Size { width: number; height: number }
interface LineRow { id: string; x: number | null; y: number | null; lowerBounds?: number | null; upperBounds?: number | null
  window?: { start: number; end: number; count: number; partial: boolean } }
interface BarRow { id: string; category: string; value: number | null }

interface StaticOptions {
  version: 3
  capacity?: number
  plot: Size
  yExtent?: [number, number]
  labels?: Partial<StaticLabels>
}

export type StaticRequest = StaticOptions & (
  | (LineIngestionOptions & { chart: "line"; forecastSteps?: number; rows: Array<{ id: string; x?: number | null; y?: number | null; lowerBounds?: number | null; upperBounds?: number | null }> })
  | { chart: "bar"; rows: Array<{ id: string; category: string; value?: number | null }> }
)

export interface LineIngestionOptions<Duration = number> {
  eventTime?: { lateness: Duration; latePolicy?: "drop" | "keep" }
  aggregate?: { size: Duration; stat?: "mean" | "sum" | "min" | "max" | "count"; retain?: number } & (
    { window?: "tumbling"; hop?: never } | { window: "hopping"; hop?: Duration }
  )
}

export type StaticRow = StaticRequest["rows"][number]
type DataInput<T> = T extends { rows: infer R } ? Omit<T, "rows"> & { data?: R; rows?: never } : never
export type ChartRequest = (StaticRequest | DataInput<StaticRequest>) & {
  animation?: AnimationSpec
  annotations?: readonly ChartAnnotation[]
}

/** Semantic evidence for the committed line or bar data, including the layers
 * on which each frame applies. IDs use the v4 frame vocabulary. */
export interface SemanticFrameReport {
  version: 1
  origin: "static"
  layers: Array<{ id: string; facts: string[] }>
  matches: Array<{ frame: string; layers: string[] }>
}

export interface MountedChart {
  readonly animation?: AnimationController
  setAnimation(spec?: AnimationSpec, source?: AnimationSource): void
  (): void
  readonly ready: Promise<void>
  push(rows: StaticRow | StaticRow[]): Promise<StaticFrame>
  semanticScene(offset?: number, limit?: number): Promise<SemanticScene<string>>
  setAnswerAnnotations(notes: readonly AnswerCallout[], expectedRevision: number): Promise<boolean>
  annotationScene(): Promise<PlacedAnnotationScene>
  semanticFrames(): Promise<SemanticFrameReport>
  dispose(): void
}

interface Tick { label: string; pixel: number }

export interface StaticScene {
  ingestion?: { latestEventTime: number | null; releasedThrough: number | null; held: number; lateCount: number }
  version: 3
  chart: "line" | "bar"
  plot: Size
  viewport: Size
  plotRect: Size & { x: number; y: number }
  labels: StaticLabels
  xDomain: [number, number] | null
  yDomain: [number, number] | null
  categories: string[]
  baseline: number | null
  ticks: { x: Tick[]; y: Tick[] }
  segments: Array<Array<{ id: string; x: number; y: number }>>
  bars: Array<Size & { id: string; category: string; value: number; x: number; y: number }>
  rows: Array<LineRow | BarRow>
  omissions: Array<{ id: string; fields: string[] }>
  navigation: string[]
}

export interface StaticFrame { scene: StaticScene; svg: string }
export type StaticWasmSource = string | URL | WebAssembly.Module
export interface StaticChartInputs {
  request: ChartRequest
  fallback?: StaticFrame
  source?: StaticWasmSource
  animation?: AnimationSpec
  animationSource?: AnimationSource
  onChartChange?: (chart: MountedChart | null) => void
}
