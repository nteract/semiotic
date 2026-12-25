import type { ResolvedTheme, Theme } from "@semiotic-experiment/host-core/core/theme.js"
export type { PresetName, ResolvedTheme, Theme, ThemeDiagnostic, ThemeLayer, ThemeV1 } from "@semiotic-experiment/host-core/core/theme.js"
export type * from "@semiotic-experiment/host-core/core/intent.js"
import type { Intent, IntentReceipt } from "@semiotic-experiment/host-core/core/intent.js"
import type { AxisRequest, TitleRequest } from "@semiotic-experiment/host-core/core/furniture-request.js"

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
/** One axis of a scatterplot: whether it is drawn, its label and whether a reader can brush it. The engine sets its limits and its ticks. */
export type ScatterAxis = boolean | Pick<AxisRequest, "label" | "brush" | "draw">

/** What a request says of the things around its plot. */
export interface ScatterFurniture {
  /**
   * The chart's title, drawn above the plot. `{ text, draw: false }` names the
   * chart to assistive technology and its table without drawing it. An
   * `inline` chart's is not drawn.
   */
  title?: TitleRequest
  /**
   * `false` draws neither axis, and `{ x, y }` says of each whether it is
   * drawn, its `label` and whether a reader can `brush` it. Brushes on both
   * make one rectangle. Both axes are drawn unless the request says not.
   */
  axes?: boolean | { x?: ScatterAxis, y?: ScatterAxis }
  /** `false` draws no legend. */
  legend?: boolean
  /** What the points are, as the legend and the data table head them. */
  seriesLabel?: string
}

export interface ScatterRequest extends ScatterFurniture {
  version: 3
  capacity: number
  plot: Plot
  idType?: "u32" | "string"
  /** With a theme, a color may also be any theme color: a token (`"{name}"`),
   * a role (`"var(--semiotic-category-2)"`) or a CSS color. */
  points?: { opacity?: number, fill?: string, colors?: Record<string, string> } & (
    | { radius?: number, size?: never }
    | { size: PointSizeScale, radius?: never }
  )
  /** A preset name or a version 1 theme. The
   * engine resolves it and reports the result as `presentation.theme`. */
  theme?: Theme
  /** What the chart is for and which readings matter most. A scatterplot has
   * no setting an aim chooses; the engine validates the intent and reports
   * how each aim stands as `scene.intent`. */
  intent?: Intent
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
export type * from "@semiotic-experiment/host-core/core/semantic.js"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"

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
