import type { DrawingHandle, PlotRequest } from "./author-view.mjs"

/** One reading as both plots draw it. `broken` means no line reaches it: a reading before it had no value. */
export interface RangeRow { id: string; label: string; x: number; y: number; series?: string; broken?: true }
/** Two numbers in the units of x, the smaller first. */
export type Range = readonly [number, number]
export interface RangeOptions<T extends object> {
  data: readonly T[]
  /** The field a range is taken along, as a number. Give an instant in milliseconds. */
  x: keyof T & string
  /** The field that holds the reading. Null means it was not taken, and the line stops there. */
  y: keyof T & string
  /** The field that names a reading's line. Without it every reading is on one line. */
  series?: keyof T & string
  /** The field that identifies a row, so a reading has the same identity in both plots. */
  id?: keyof T & string
  /** The field that names a reading. The default is its series, or its place in the data. */
  label?: keyof T & string
  /** The range the detail starts with. The default is every reading. */
  range?: Range
  /** The narrowest range a reader can set, in the units of x. It is never under a pixel of the overview. */
  minSpan?: number
  /** How far an arrow key moves an end. The default is a twentieth of the overview. */
  step?: number
  /** How far Shift with an arrow, Page Up and Page Down move an end. The default is a fifth of the overview. */
  largeStep?: number
  /** Keep the ends a reader sets on multiples of `step`. */
  snap?: boolean
  /** Words for an end of the range, as the control reads it out. */
  format?(value: number): string
}
export interface RangeChange {
  source: "pointer" | "keyboard"
  /** The range covers every reading. It stays that way when readings are added. */
  whole: boolean
  atStart: boolean
  atEnd: boolean
}
export interface RangeControlOptions {
  /** The control's accessible name. The default is `Range shown`. */
  label?: string
  /** A CSS color for the range's outline and tint. */
  accent?: string
  /** A CSS color for what lies outside the range, and for the grips. Match the page behind the overview. */
  surface?: string
  /** Every change a reader makes, while it is being made. */
  onChange?(range: [number, number], change: RangeChange): void
  /** Once when a drag, a click or a key press ends with a different range. */
  onChangeEnd?(range: [number, number], change: RangeChange): void
}
export interface RangeControl {
  /** The range now, or null when the overview has nothing to cover. */
  readonly range: [number, number] | null
  /** Set the range from the application, or null for every reading. No callback answers. */
  set(range: Range | null): void
  /** Remove the control. The overview stays mounted. */
  dispose(): void
}
type Prepared = PlotRequest<RangeRow> & { data: readonly RangeRow[] }
export interface RangeView {
  mount: "mountPlot"
  kind: "plot"
  /** The overview: every reading, drawn small. */
  request: Prepared
  /** The detail: the readings in the starting range. Feed it `rows(range)` as the range changes. */
  detail: Prepared
  /** The first and last x with a reading, or null without one. */
  extent: [number, number] | null
  /** The starting range, brought inside the readings. */
  range: [number, number] | null
  /** The readings inside a range, both ends included. Without one, those in the starting range. */
  rows(range?: Range | null): RangeRow[]
  /** Put the range control on the mounted overview. One view has one control, on one chart. */
  control(overview: Pick<DrawingHandle<readonly RangeRow[]>, "layer">, options?: RangeControlOptions): RangeControl
}
/** An overview with a range control and a detail that follows it, for up to 5,000 readings. Build a new view when the data changes. */
export function rangeView<T extends object>(options: RangeOptions<T>): RangeView
