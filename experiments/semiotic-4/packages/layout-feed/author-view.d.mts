import type { SolverAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, ObservedMark, TitleRequest } from "./chart-frame.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { Accessor, AxisValue, Channels, Extent, Key, Plot, Position, Scale } from "@semiotic-experiment/host-core/core/author-data.js"
import type { Drawing, Glyph, Bounds } from "@semiotic-experiment/host-core/core/author-geometry.js"

export type { Accessor, AxisValue, Extent, Scale } from "@semiotic-experiment/host-core/core/author-data.js"
export type { Drawing, Glyph, Paint, Vertex } from "@semiotic-experiment/host-core/core/author-geometry.js"

/** Separate the reading target from the drawing, or opt out of pointer picking. */
export type CustomMark = Drawing | { drawing: Drawing; hitArea: false } | { drawing?: Drawing; hitArea: Drawing }
type Row = Record<string, unknown>
interface Observation<D> {
  readonly datum: D
  readonly index: number
  readonly id: string
  readonly label: string
  readonly group?: string
  readonly members: readonly Key[]
}
type Point = Extract<Glyph, { shape: "point" }>
type Route = Extract<Glyph, { shape: "path" }>
interface Layer<C> {
  /** Decorative marks never take a pointer or add table rows. */
  background?(context: C): Drawing
  foreground?(context: C): Drawing
}
interface View<D> extends ChartFrameRequest, Channels<D> {
  plot?: Plot
  title?: TitleRequest
  description?: string
  /** `{ interaction: "highlight" }` turns the key of groups into controls that dim the others. */
  legend?: boolean | { interaction?: "highlight"; draw?: boolean }
  animation?: SolverAnimation
}

export type PlotRow<D> = Observation<D> & Position & { xValue: AxisValue; yValue: AxisValue }
export interface PlotContext<D> {
  plot: Readonly<Plot>
  rows: readonly PlotRow<D>[]
  scales: { x: Scale; y: Scale }
}
type Placement = readonly (Position & { id: Key })[]
export interface PlotRequest<D extends object = Row> extends View<D>, Layer<PlotContext<D>> {
  data?: readonly D[]
  x?: Accessor<D, AxisValue>
  y?: Accessor<D, AxisValue>
  /** Optionally adjust scaled positions before drawing. */
  layout?(context: PlotContext<D>): Placement
  mark?(datum: D, context: PlotContext<D> & PlotRow<D> & { base: Point }): CustomMark
}

export interface NetworkData<N, E> { nodes?: readonly N[]; edges?: readonly E[] }
export type NetworkNode<N> = Observation<N> & Position
export type NetworkEdge<N, E> = Observation<E> & { source: NetworkNode<N>; target: NetworkNode<N>; value: number }
export interface NetworkContext<N, E> {
  plot: Readonly<Plot>
  nodes: readonly NetworkNode<N>[]
  edges: readonly NetworkEdge<N, E>[]
}
export interface NetworkDrawing {
  /** In reading order. Reference a source node or edge to inherit its label, series and contributors. */
  marks: readonly ({
    id: Key
    label?: Key
    value?: number
    members?: readonly Key[]
    /** Enclosing reading. Enter visits its parts and Escape returns to it. */
    parent?: Key
    /** Higher numbers paint above lower ones. Equal levels keep reading order. */
    zIndex?: number
    mark: CustomMark
  } & ({ node?: Key; edge?: never } | { edge: Key; node?: never }))[]
  background?: Drawing
  foreground?: Drawing
}
export type NetworkLayout<N, E> = (context: {
  plot: Readonly<Plot>
  nodes: readonly Observation<N>[]
  edges: readonly (Observation<E> & { source: string; target: string; value: number })[]
}) => Placement | NetworkDrawing

/** A node placed by a reader or the application instead of the layout. */
export type NetworkPin = Position & { id: Key }

export type NetworkPerspectiveName = "flat" | "isometric" | "pixel" | "dimetric" | "military" | "cabinet"
/** A connected layout stays on one plane, preserving every junction. */
export type LayoutPerspective = NetworkPerspectiveName | (Pick<NetworkPerspective, "type" | "rotation" | "tilt" | "grid"> & {
  elevation?: number
  thickness?: number
})
/** The drawing laid on a tilted floor. Layout, pins, data and record IDs stay flat. */
export interface NetworkPerspective<N extends object = Row> {
  type?: NetworkPerspectiveName
  /** Degrees the floor is turned. Every view starts at 45. */
  rotation?: number
  /** Degrees between the floor and the line of sight, from 5 to 90. Not for military or cabinet. */
  tilt?: number
  /** How far a node floats above the floor, in plot pixels. */
  elevation?: number | Accessor<N, number>
  /** How tall a node stands, in plot pixels. The default is 6. */
  thickness?: number | Accessor<N, number>
  /** Stand a node's drawing up to face the reader, as for an icon or a figure. */
  upright?: boolean | Accessor<N, boolean>
  /** Draw a grid on the floor, with this many plot pixels between lines. */
  grid?: boolean | number
}

export interface NetworkRequest<N extends object = Row, E extends object = Row>
  extends View<N>, Layer<NetworkContext<N, E>> {
  data?: NetworkData<N, E>
  source?: Accessor<E, Key>
  target?: Accessor<E, Key>
  value?: Accessor<E, number>
  edgeId?: Accessor<E, Key>
  edgeWidth?: number | Accessor<E, number>
  edgeLabel?: Accessor<E, Key>
  edgeMembers?: Accessor<E, readonly Key[]>
  /** Label built-in force, arc and radial disks where the names fit. */
  nodeLabels?: boolean
  /** Weight, terminal arrows, split directions on arcs and circular self-links. */
  directed?: boolean
  layout?: "force" | "arc" | "radial" | "positioned" | NetworkLayout<N, E>
  /** Coordinates in plot pixels for an already positioned graph. */
  x?: Accessor<N, number>
  y?: Accessor<N, number>
  goals?: Partial<Record<"avoidCrossings" | "keepGroupsTogether" | "shortenLinks" | "leaveRoom" | "keepOrder", boolean | number>>
  zoomable?: boolean
  /** Let a reader drag a node, or press M on it and use the arrow keys. Needs a layout that returns positions. */
  draggable?: boolean
  /** Relax the positions returned by the layout. Mounted charts only. */
  simulation?: boolean | { paused?: boolean; iterations?: number; distance?: number; repulsion?: number; strength?: number }
  /** Nodes to place by hand, in plot pixels. An id that is not in the data waits for its node. */
  pins?: readonly NetworkPin[]
  /** Look at the network from above and to one side. The default is flat. */
  perspective?: NetworkPerspectiveName | NetworkPerspective<N>
  nodeMark?(datum: N, context: NetworkContext<N, E> & NetworkNode<N> & {
    base: Point
    incident: readonly NetworkEdge<N, E>[]
  }): CustomMark
  edgeMark?(datum: E, context: NetworkContext<N, E> & NetworkEdge<N, E> & { base: Route }): CustomMark
}

export interface DrawingSnapshot<Data> {
  chart: "network" | "plot"
  sourceRevision: number
  data: Data
  plot: Plot
  marks: { id: string; box: Bounds; cells: (AxisValue | null)[] }[]
}
export interface DrawingHandle<Data> extends ChartFrameHandle<Data>, TransitionHandle {
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: Key[] }[] }
  snapshot(): DrawingSnapshot<Data>
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  resize(plot: Plot): DrawingSnapshot<Data>
  /** Run layout and marks again with the same data, camera and source revision. */
  relayout(): DrawingSnapshot<Data>
  push(input: Data): DrawingSnapshot<Data>
  /** Present a new complete dataset in the current generation. */
  replace(input: Data): DrawingSnapshot<Data>
  reset(input: Data): DrawingSnapshot<Data>
  /** A retained, clipped DOM container in plot coordinates, removed on dispose. */
  layer(side?: "foreground" | "background"): HTMLDivElement
  toSVG(): string
  dispose(): void
}
interface StaticDrawing<Data> {
  svg: string
  scene: SemanticScene<string>
  snapshot: DrawingSnapshot<Data>
}
interface DrawingOptions extends ChartFrameOptions, TransitionOptionsForMount {
  /** The enclosing application supplies the summary and accessible table. Keyboard and live readings stay active. */
  embedded?: boolean
  /** The activated reading, or null on a blank click. Programmatic selection never activates. */
  onActivate?(reading: ObservedMark | null, input: "keyboard" | "pointer" | "touch" | "table"): void
  renderer?: "canvas" | "svg"
}
interface NetworkOptions extends DrawingOptions {
  /**
   * A reader finished moving a node. `pinned` is false when it went back to
   * the layout's own place. Calls to `pin` and `unpin` do not fire this.
   */
  onMove?(node: { id: string; x: number; y: number; pinned: boolean }, input: "keyboard" | "pointer" | "touch"): void
  /** Use all for an external camera that reveals each focused reading. */
  keyboardScope?: "visible" | "all"
  /** Network layout WASM. Custom callbacks and positioned data do not load it. */
  source?: WebAssembly.Module | BufferSource | string | URL
}

export interface NetworkPins {
  readonly simulation?: {
    readonly iteration: number
    readonly paused: boolean
    readonly error?: unknown
    step(count?: number): number
    restart(): void
    setPaused(value: boolean): void
  }
  /** The nodes placed by hand, in the pixels of the current plot. */
  readonly pins: { id: string; x: number; y: number }[]
  /** Place these nodes and route their links to them. The other pins stay. */
  pin(pins: readonly NetworkPin[]): void
  /** Return these nodes to the layout, or every node when called with nothing. */
  unpin(ids?: readonly Key[]): void
}

export interface NetworkView<N extends object = Row> {
  /** Draw the same layout from another side. Selection, camera and pins stay. */
  setPerspective(perspective?: NetworkPerspectiveName | NetworkPerspective<N>): void
  /** Where a layout point is drawn, in plot pixels, at a height above the floor. Use it to place DOM labels. */
  locate(point: readonly [number, number], height?: number): [number, number]
}

export interface NetworkNavigation {
  readonly view: { zoom: number; x: number; y: number }
  pan(dx: number, dy: number): void
  zoomBy(delta: number, anchor?: readonly [number, number]): void
  /** Zoom is the base-two logarithm of the scale, which ranges from 0.1 to 64. */
  setView(view: { zoom: number; x: number; y: number }): void
  fit(): void
}
export function mountNetwork<N extends object = Row, E extends object = Row>(container: HTMLElement,
  request?: NetworkRequest<N, E>, options?: NetworkOptions): Promise<DrawingHandle<NetworkData<N, E>> & NetworkNavigation & NetworkPins & NetworkView<N>>
export function renderNetwork<N extends object = Row, E extends object = Row>(request?: NetworkRequest<N, E>,
  options?: NetworkOptions): Promise<StaticDrawing<NetworkData<N, E>>>
export function mountPlot<D extends object = Row>(container: HTMLElement, request?: PlotRequest<D>,
  options?: DrawingOptions): Promise<DrawingHandle<readonly D[]>>
export function renderPlot<D extends object = Row>(request?: PlotRequest<D>,
  options?: ChartFrameOptions): Promise<StaticDrawing<readonly D[]>>
