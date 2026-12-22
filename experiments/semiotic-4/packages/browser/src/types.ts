import type { ResolvedTheme, Theme } from "./core/theme.js"
export type { PresetName, ResolvedTheme, Semiotic3Theme, Theme, ThemeDiagnostic, ThemeLayer, ThemeV1 } from "./core/theme.js"
export type * from "./core/intent.js"
import type { Intent, IntentReceipt } from "./core/intent.js"

export type SourceId = string | number
export type Axis = "x" | "y"
export interface Plot { width: number, height: number }
export type ScatterSymbol = "circle" | "triangle" | "diamond" | "star" | "square" | "chevron" | "cross" | "wye" | { custom: [number, number][] }
export interface InputRow { id: SourceId, symbol?: ScatterSymbol | null, x?: number | null, y?: number | null, size?: number | null, category?: string | null }
export type ScatterCommand = { expectedRevision: number } & (
  | { op: "append" | "update", row: InputRow }
  | { op: "appendBatch" | "replace", rows: InputRow[] }
  | { op: "remove", id: SourceId }
  | { op: "select", id: SourceId | null }
  | { op: "setCapacity", capacity: number }
  | { op: "resizeViewport", plot: Plot }
  | { op: "clear" | "retainSelected" }
)
export interface PointSizeScale {
  /** Inclusive, nonnegative bounds. A constant domain uses the midpoint. */
  domain: [number, number]
  /** Increasing radii in CSS pixels between 0.5 and 32. */
  range: [number, number]
  label: string
  /** Interpolate circle area by default. Use radius for the v3 sizeBy profile. */
  scale?: "area" | "radius"
}
export interface ScatterRequest {
  version: 2
  capacity: number
  plot: Plot
  idType?: "u32" | "string"
  labels?: Partial<Record<"title" | "xLabel" | "yLabel" | "seriesLabel", string>>
  /** With a theme, a color may also be any theme color: a token (`"{name}"`),
   * a role (`"var(--semiotic-category-2)"`) or a CSS color. */
  points?: { opacity?: number, fill?: string, colors?: Record<string, string> } & (
    | { radius?: number, size?: never }
    | { size: PointSizeScale, radius?: never }
  )
  /** A preset name, a version 1 theme or a Semiotic 3 theme object. The
   * engine resolves it and reports the result as `presentation.theme`. */
  theme?: Theme
  /** What the chart is for and which readings matter most. A scatterplot has
   * no setting an aim chooses; the engine validates the intent and reports
   * how each aim stands as `scene.intent`. */
  intent?: Intent
  /** `false` draws neither axis, and `{ x, y }` chooses each. Both are drawn unless the request says not. */
  axes?: boolean | { x?: boolean, y?: boolean }
  /** `false` draws no legend. */
  legend?: boolean
  /** `false` draws no title above the plot; the title still names the chart. An `inline` chart's is not drawn. */
  drawTitle?: boolean
  commands: ScatterCommand[]
}

/** What a mount does with a request besides drawing it. */
export interface ScatterSetting {
  /**
   * `"sparkline"` is a shorthand for a chart the size of a word. Unless the
   * request states them itself, the plot is 120 × 24, neither axis nor the
   * legend is drawn, and the chart is `inline`. Another mode is refused.
   */
  mode?: "sparkline"
  /**
   * The chart sits in a line of text. It is one image named by its title and
   * its one-line summary; the title is not drawn, and there is no data table.
   * It answers no pointer or keyboard, and is no tab stop, unless the mount
   * is given a `tooltip` function.
   */
  inline?: boolean
}

/** What a scatterplot draws its points at, fitted to its plot. */
export interface ScatterFit {
  /** The plot's width and height. */
  box: [number, number]
  /** The maximum configured radius (or constant radius) and the width of the selection ring. Each is above zero and at most a quarter of the plot's short side, unless the request states the radius or a size scale. */
  used: { point: number, selection: number }
  /** The sizes the plot was too small to give their floor. */
  crowded: ("point" | "selection")[]
  /** What the request or its mode left out: `"axes"`, `"legend"`, `"title"`, `"table"` and `"reading"`. */
  leftOut: ("axes" | "legend" | "title" | "table" | "reading")[]
}
/** Initial data and later pushes share the same bounded owner and row schema. */
export interface ScatterDiagnostic {
  error: string
  id?: SourceId
  field?: string
  /** Why and where a theme was refused (`error: "invalidTheme"`). */
  code?: string
  path?: string
  detail?: string
}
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
  omissions: [number, (Axis | "size")[]][]
  /** `fill` is a color. `paint` is present when the SVG attribute differs,
   * as it does under a theme that paints through the cascade. */
  rows: { id: number, x: number | null, y: number | null, category?: string, fill?: string, paint?: string,
    vertices?: [number, number][], size?: number | null, radius?: number | null, coincident?: number | null }[]
  sourceMap: [number, SourceId][]
  /** What the chart did with the request's intent. Absent without one. It
   * rests on the request alone, so it is the same at every revision. */
  intent?: IntentReceipt
  presentation: {
    title: string
    viewport: Plot
    plotRect: Plot & { x: number, y: number }
    markClip: "plotRect"
    /** How far the mark clip extends beyond `plotRect` on every side, so a
     * point on a domain extreme is drawn and hit whole. */
    markBleed: number
    size?: Required<PointSizeScale>
    axes: Record<Axis, AxisPresentation>
    legend: { label: string, measure?: string, fill: string, radius: number, opacity?: number }
    selected: number | null
    layers: string[]
    accessibility: {
      navigation: number[]
      table: { columns: { field: "id" | "category" | "size" | "coincident" | Axis, label: string }[], rowIds: number[] }
    }
    diagnostics: string[]
    evidence: { retained: number, drawn: number, omitted: number }
    /** Present when the request named a theme. */
    theme?: ResolvedTheme
    /** What is drawn around the plot, present when the request left part of it out. */
    chrome?: { x: boolean, y: boolean, legend: boolean, title: boolean }
    /** The maximum configured or fixed radius and selection ring, present when the plot was
     * too small for the theme's own or `chrome` is present. */
    sizes?: { pointRadius: number, selectionWidth: number, crowded: ("point" | "selection")[] }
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
export type * from "./core/semantic.js"
import type { SemanticScene } from "./core/semantic.js"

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
