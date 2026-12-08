import type { AnimationSpec, AnimationSource, AnimationController } from "./animation.js"
import type { ChartAnnotation } from "./annotation-spec.js"

export type * from "./core/semantic.js"
export type * from "./core/theme.js"
export type * from "./core/intent.js"
import type { ResolvedTheme, StyleRule, Theme } from "./core/theme.js"
import type { Intent, IntentReceipt } from "./core/intent.js"
import type { AnswerCallout, PlacedAnnotationScene, SemanticScene } from "./core/semantic.js"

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
  /** A preset name, a version 1 theme, or a Semiotic 3 theme object. */
  theme?: Theme
  /** Per-record style, evaluated by the engine against each row. */
  styleRules?: StyleRule[]
  /** What the chart is for and which readings matter most. A line or a bar
   * chart has no setting an aim chooses; the engine validates the intent and
   * reports how each aim stands as `scene.intent`. */
  intent?: Intent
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
  /** Focus a displayed source mark and read its tooltip. Returns false if it is unavailable. */
  focusMark(id: string): boolean
  push(rows: StaticRow | StaticRow[]): Promise<StaticFrame>
  /** Replace the theme and style rules, keeping the chart's rows. Either
   * argument left out returns to the built-in default. Rejects with a
   * `ThemeError` naming the refused field, and leaves the chart unchanged. */
  setTheme(theme?: Theme, styleRules?: StyleRule[]): Promise<StaticFrame>
  /** Show another request of the same chart type in place: the plot, table,
   * focus and tooltip are kept, as across a push. A request equal to the last
   * one asked for does nothing. A refused request rejects and leaves the
   * chart as it was. */
  setRequest(request: ChartRequest): Promise<void>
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
  /** Present when style rules are in force: `[segment, first, last]` for
   * each drawn line path, in document order. */
  lineRuns?: Array<[segment: number, first: number, last: number]>
  /** Pending or projected drawable records, keyed by source ID. */
  dataStates?: Record<string, "pending" | "projected">
  /** The resolved theme, present when the request named a theme or rules. */
  theme?: ResolvedTheme
  /** What the chart did with the request's intent. Absent without one. */
  intent?: IntentReceipt
}

export interface StaticFrame { scene: StaticScene; svg: string }
export type StaticWasmSource = string | URL | WebAssembly.Module
export interface StaticChartInputs {
  renderer?: "canvas" | "svg"
  request: ChartRequest
  fallback?: StaticFrame
  source?: StaticWasmSource
  animation?: AnimationSpec
  animationSource?: AnimationSource
  onChartChange?: (chart: MountedChart | null) => void
  /** The chart could not be mounted, or refused a changed request. */
  onChartError?: (error: unknown) => void
}
