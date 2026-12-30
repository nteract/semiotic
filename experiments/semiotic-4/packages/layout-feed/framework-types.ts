/** A mark as a chart reports it: its source ID and its table cells. */
export interface ObservedMark { id: string; cells: string[] }

/** What a reader is doing with a mounted chart, as its `state()` reports it. */
export interface ChartState {
  generation: number
  sourceRevision: number
  presentationRevision: number
  hovered: ObservedMark | null
  /** `"first"` on the hover that started a run of hovers, `"continuing"` on each after it, null with nothing hovered. */
  hoverRun: "first" | "continuing" | null
  focused: ObservedMark | null
  selected: ObservedMark | null
  /** What the reader brushed along each axis that takes a brush, by the axis's key. Null with nothing brushed. */
  brushed: Readonly<Record<string, readonly [number, number]>> | null
  /** A drag on a brush is under way. A listener that wants settled extents skips these. */
  brushing: boolean
  /** The series a legend that filters holds out of the drawing, as the legend names them. */
  hidden: readonly string[]
}

export interface ChartFields {
  renderer?: "canvas" | "svg"
  request?: unknown
  data?: unknown
  source?: unknown
  /** The drawing module of a chart that has one, served beside `source`. */
  viewSource?: unknown
  animation?: unknown
  animationSource?: unknown
  /** `false` shows no tooltip. A function words it. */
  tooltip?: unknown
  /** The functions that word the numbers on an axis or a value ramp. */
  format?: unknown
  /** A name for each incoming node on a network mount. */
  nodeLabel?: unknown
  /** The layer answers are painted with. */
  annotations?: unknown
}

/** What an adapter adds to a chart's inputs when it attaches it. */
export interface ChartObserver { onChange?(state: ChartState): void }

/** The mount options an adapter takes as inputs. */
type Told = "source" | "animation" | "animationSource" | "renderer" | "viewSource" | "tooltip" | "format" | "nodeLabel" | "annotations"
export type MountInputs<Request extends {data?: unknown}, Options> =
  { request?: Request; data?: Request["data"] } & Pick<Options, Extract<keyof Options, Told>>

export type ChartAttachment<I extends ChartFields, H> = (
  element: HTMLElement, inputs: I & ChartObserver, changed: (chart: H | null) => void, failed: (error: unknown) => void,
) => () => void
