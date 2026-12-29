// What a request says of the things around a plot: its title, each axis and
// its legend. Every mount reads them here, so the same words mean the same
// thing on every chart. A mount refuses what its chart cannot do.

import type { BrushDimension, BrushGround, BrushPlan, Brushed, ChartBrushes } from "./brush.js"
import { readBrush, type BrushSetting } from "./brush-setting.js"

/** Display a three-letter uppercase currency code and pad short amounts. */
export interface CurrencyUnit {
  currency: string
  /** 0–6, default 2. Extra decimal places are preserved. */
  minimumFractionDigits?: number
}

export type TimeUnit = { time: "utc" } | {
  time: "local"
  start: number
  end: number
  offsetMinutes: number
  transitions: [epoch: number, offsetMinutes: number][]
}

/** A title, as its text or as an object that can name the chart without being drawn. */
export type TitleRequest = string | {
  text?: string
  /** `false` names the chart to assistive technology and its table and draws no title. */
  draw?: boolean
}

/**
 * How a reader brushes an axis: `step` and `largeStep` for the keyboard,
 * `snap`, the narrowest span as `minSpan`, and what is brushed to begin with
 * as `extent`. Its label, the words for its ends and its color come from the
 * axis, the mount's `format` and the theme.
 */
export type BrushRequest = BrushSetting

/** One axis: what names it, what it shows, how far it runs and whether a reader can brush it. */
export interface AxisRequest {
  /** The title of the axis. It also heads the axis's column of the data table. */
  label?: string
  /**
   * The ticks of a numeric axis in place of its two ends and its middle.
   * A list names the values: they are drawn in the order of the scale, one
   * outside the domain is not drawn, and where they cannot all fit the most
   * are kept, the ends of the domain first. A whole number from 1 asks for
   * about that many round values, and a coarser step where they do not fit.
   * At most 256 either way. A band axis lists its own categories and ignores
   * it; a histogram, heatmap or waterfall refuses it.
   */
  ticks?: number | readonly number[]
  /**
   * What the axis covers in place of what its data gives. A numeric axis
   * takes its two ends. A band axis takes every category in the order to draw
   * them, and one with no reading keeps its band. A chart that sets the
   * limits of its own axes refuses it.
   */
  extent?: readonly [number, number] | readonly string[]
  /**
   * Lets a reader brush the axis by dragging over the plot or with the
   * keyboard. Brushes on `x` and `y` make one rectangle. What is brushed is
   * `state().brushed`, and `brush()` sets it. An axis that is not numeric
   * refuses it.
   */
  brush?: boolean | BrushRequest
  /** `false` keeps the label and leaves the axis undrawn. */
  draw?: boolean
}

/** The axes of a request: all of them at once, or each by its key. `y2` is the right-hand axis of a chart with two. */
export type AxesRequest = boolean | { x?: boolean | AxisRequest; y?: boolean | AxisRequest; y2?: boolean | AxisRequest }

/** A legend: whether choosing an entry highlights its marks or takes them out of the drawing. */
export interface LegendRequest {
  /**
   * `"highlight"` dims every other series while an entry is under the
   * pointer or focused. `"filter"` makes each entry a button that takes its
   * series out of the drawing and puts it back; `state().hidden` names the
   * ones out. A chart whose legend cannot do what is asked refuses it.
   */
  interaction?: "highlight" | "filter"
  /**
   * `false` keeps the interaction and draws no legend. A chart that filters
   * still answers `hide(names)`, for a page that draws its own key.
   */
  draw?: boolean
}

export type AxisKey = "x" | "y" | "y2"
export const axisKeys: readonly AxisKey[] = ["x", "y", "y2"]
const axisMembers = ["label", "ticks", "extent", "brush", "draw"]

/** The most tick values a request names for one axis, and the highest count it asks for. The engine holds the same cap. */
const MAX_TICKS = 256

function checkTicks(key: string, ticks: unknown) {
  const name = "axes." + key + ".ticks"
  const count = Array.isArray(ticks) ? ticks.length : ticks
  if (Number.isInteger(count) && (count as number) > MAX_TICKS) throw RangeError("Expected " + name + " to ask for at most " + MAX_TICKS)
  if (Array.isArray(ticks)) {
    if (!ticks.length) throw TypeError("Expected " + name + " to list finite numbers")
    for (const tick of ticks) if (!Number.isFinite(tick)) throw TypeError("Expected " + name + " to list finite numbers")
  } else if (!Number.isInteger(ticks) || (ticks as number) < 1) throw TypeError("Expected " + name + " to be a count from 1 or a list of numbers")
}

/** What a request's `axes` came to: which are drawn, and what each one that said more asked for. */
export interface ReadAxes {
  x: boolean
  y: boolean
  y2: boolean
  labels: Partial<Record<AxisKey, string>>
  ticks: Partial<Record<AxisKey, number | number[]>>
  extents: Partial<Record<AxisKey, readonly [number, number] | readonly string[]>>
  brushes: Partial<Record<AxisKey, BrushSetting>>
}

/**
 * Read a request's `axes`. Every axis is drawn unless the request says not.
 * An axis given as an object is drawn unless its `draw` is false.
 */
export function readAxes(axes: unknown): ReadAxes {
  const read: ReadAxes = { x: true, y: true, y2: true, labels: {}, ticks: {}, extents: {}, brushes: {} }
  if (axes === undefined || axes === true) return read
  if (axes === false) return { ...read, x: false, y: false, y2: false }
  if (axes === null || typeof axes !== "object" || Array.isArray(axes)) throw TypeError("Expected axes to be a boolean or { x, y, y2 }")
  for (const [name, axis] of Object.entries(axes as Record<string, unknown>)) {
    if (!(axisKeys as readonly string[]).includes(name)) throw TypeError("Unknown axes option " + name)
    const key = name as AxisKey
    if (axis === undefined) continue
    if (typeof axis === "boolean") {
      read[key] = axis
      continue
    }
    if (axis === null || typeof axis !== "object" || Array.isArray(axis))
      throw TypeError("Expected axes." + key + " to be a boolean or { label, ticks, extent, brush, draw }")
    const stated = axis as Record<string, unknown>
    for (const option of Object.keys(stated)) if (!axisMembers.includes(option)) throw TypeError("Unknown axes." + key + " option " + option)
    // An axis can be named and left undrawn: its label still heads its column of the data table.
    if (stated.draw !== undefined) {
      if (typeof stated.draw !== "boolean") throw TypeError("Expected axes." + key + ".draw to be a boolean")
      read[key] = stated.draw
    }
    if (stated.label !== undefined) {
      if (typeof stated.label !== "string") throw TypeError("Expected axes." + key + ".label to be a string")
      read.labels[key] = stated.label
    }
    if (stated.ticks !== undefined) {
      checkTicks(key, stated.ticks)
      read.ticks[key] = Array.isArray(stated.ticks) ? [...stated.ticks] : stated.ticks as number
    }
    if (stated.extent !== undefined) {
      if (!Array.isArray(stated.extent)) throw TypeError("Expected axes." + key + ".extent to be a list")
      read.extents[key] = stated.extent as ReadAxes["extents"][AxisKey]
    }
    const brush = readBrush(stated.brush, "axes." + key + ".brush")
    if (brush) read.brushes[key] = brush
  }
  // The right-hand axis is drawn beside the left one, never without it.
  read.y2 &&= read.y
  return read
}

/** The two ends of a numeric axis a request stated, or nothing. A list of categories is refused. */
export function numericExtent(extent: ReadAxes["extents"][AxisKey], key: string): [number, number] | undefined {
  if (extent === undefined) return undefined
  if (extent.length !== 2 || !extent.every(end => typeof end === "number" && Number.isFinite(end)))
    throw TypeError("Expected axes." + key + ".extent to be two finite numbers")
  return [extent[0] as number, extent[1] as number]
}

/**
 * What a request says of its legend: whether it is drawn, and what a reader
 * can do with its entries. `{ interaction }` draws the legend unless it
 * says `draw: false`.
 */
export function readLegend(legend: unknown): { shown: boolean | undefined; interaction?: "highlight" | "filter" } {
  if (legend === undefined || typeof legend === "boolean") return { shown: legend }
  if (legend === null || typeof legend !== "object" || Array.isArray(legend)) throw TypeError("Expected legend to be a boolean or { interaction, draw }")
  for (const key of Object.keys(legend)) if (key !== "interaction" && key !== "draw") throw TypeError("Unknown legend option " + key)
  const { interaction, draw } = legend as LegendRequest
  if (interaction !== undefined && interaction !== "highlight" && interaction !== "filter")
    throw TypeError("Expected legend.interaction as highlight or filter")
  if (draw !== undefined && typeof draw !== "boolean") throw TypeError("Expected legend.draw to be a boolean")
  return { shown: draw ?? true, interaction }
}

/** A request's title: its text, and whether a host that draws titles draws this one. */
export function readTitle(title: unknown, usual?: string): { text: string | undefined; draw: boolean } {
  if (title === undefined) return { text: usual, draw: true }
  if (typeof title === "string") return { text: title, draw: true }
  if (title === null || typeof title !== "object" || Array.isArray(title)) throw TypeError("Expected title to be text or { text, draw }")
  const stated = title as Record<string, unknown>
  for (const key of Object.keys(stated)) if (key !== "text" && key !== "draw") throw TypeError("Unknown title option " + key)
  if (stated.text !== undefined && typeof stated.text !== "string") throw TypeError("Expected title.text to be text")
  if (stated.draw !== undefined && typeof stated.draw !== "boolean") throw TypeError("Expected title.draw to be a boolean")
  return { text: stated.text as string | undefined ?? usual, draw: stated.draw as boolean | undefined ?? true }
}

type Words = Record<string, ((value: number) => string) | undefined>
/** A ground whose axes can say which of the mount's formatters words them. */
type WordedGround = BrushGround & Partial<Record<BrushDimension, { format?: string }>>

// The code that draws a brush is fetched the first time a request asks for one.
let engine: typeof import("./brush.js") | undefined

/**
 * Fetch the code that draws a brush, when these axes ask for one. A mount
 * awaits this after it has read its request and before `requestBrushes`.
 */
export async function loadBrushes(asked: ReadAxes["brushes"]) {
  if (Object.keys(asked).length) engine ??= await import("./brush.js")
}

/** Hand over the code that draws a brush, for a host that mounts in one step and cannot wait for it. */
export function withBrushes(loaded: typeof import("./brush.js")) {
  engine = loaded
}

/** What a chart with no brush answers with: nothing is brushed, and no key can be. */
const unbrushed: ChartBrushes = {
  size: 0,
  brushed: () => null,
  regions: () => [],
  set(next) {
    if (next !== null && (typeof next !== "object" || Array.isArray(next))) throw TypeError("Expected what to brush as an object, or null")
    const [key] = Object.keys(next ?? {})
    if (key !== undefined) throw TypeError("This chart has no brush on " + key)
  },
  dispose() {}
}

/**
 * Open the brushes a request's axes asked for. `ground(second)` gives what a
 * brush is drawn on: the plot and its numeric axes, or with `second` the
 * right-hand axis of a chart that has two. `publish` hears what is brushed.
 * A chart with no numeric axis along a brushed one refuses. The mount has
 * awaited `loadBrushes` with the same axes.
 */
export function requestBrushes(asked: ReadAxes["brushes"], labels: ReadAxes["labels"], format: Words,
    ground: (second: boolean) => BrushGround | undefined, publish: (brushed: Brushed | null, brushing: boolean) => void): ChartBrushes {
  if (!Object.keys(asked).length) return unbrushed
  if (!engine) throw Error("Await loadBrushes before opening a request's brushes")
  const worded = (on: WordedGround, dim: BrushDimension, key: AxisKey) => (value: number) => {
    const word = format[on[dim]?.format ?? ""] ?? format[key === "y2" ? "y" : key]
    return String(word ? word(value) : +value.toFixed(2))
  }
  const named = (key: AxisKey) => labels[key] ? labels[key] + " brush" : key === "y2" ? "Right axis brush" : "Brush"
  const plans: BrushPlan[] = []
  const first = (["x", "y"] as const).filter(key => asked[key])
  if (first.length) {
    const on = ground(false)
    if (!on) throw TypeError("This chart has no numeric axis to brush")
    plans.push({ ground: on, keys: Object.fromEntries(first.map(key => [key, key])), label: first.length === 1 ? named(first[0]) : "Brush",
      settings: Object.fromEntries(first.map(key => [key, asked[key]])),
      format: Object.fromEntries(first.map(key => [key, worded(on, key, key)])) })
  }
  if (asked.y2) {
    const on = ground(true)
    if (!on) throw TypeError("This chart has no right-hand axis to brush")
    plans.push({ ground: on, keys: { y: "y2" }, label: named("y2"), settings: { y: asked.y2 }, format: { y: worded(on, "y", "y2") } })
  }
  return engine.chartBrushes(plans, publish)
}
