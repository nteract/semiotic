import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest } from "./chart-frame.mjs"
import type { SemanticScene } from "./dist/semantic.js"
import type { Accessor, AxisValue, Channels, Key, Plot, Position, Scale } from "./dist/author-data.js"
import type { Drawing, Glyph, Bounds } from "./dist/author-geometry.js"

export type { Accessor, AxisValue, Scale } from "./dist/author-data.js"
export type { Drawing, Glyph, Paint, Vertex } from "./dist/author-geometry.js"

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
  title?: string
  description?: string
  legendInteraction?: "highlight"
  animation?: false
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
  xExtent?: readonly [number, number]
  yExtent?: readonly [number, number]
  /** Optionally adjust scaled positions before drawing. */
  layout?(context: PlotContext<D>): Placement
  mark?(datum: D, context: PlotContext<D> & PlotRow<D> & { base: Point }): Drawing
}

export interface NetworkData<N, E> { nodes?: readonly N[]; edges?: readonly E[] }
export type NetworkNode<N> = Observation<N> & Position
export type NetworkEdge<N, E> = Observation<E> & { source: NetworkNode<N>; target: NetworkNode<N>; value: number }
export interface NetworkContext<N, E> {
  plot: Readonly<Plot>
  nodes: readonly NetworkNode<N>[]
  edges: readonly NetworkEdge<N, E>[]
}
export type NetworkLayout<N, E> = (context: {
  plot: Readonly<Plot>
  nodes: readonly Observation<N>[]
  edges: readonly (Observation<E> & { source: string; target: string; value: number })[]
}) => Placement

export interface NetworkRequest<N extends object = Row, E extends object = Row>
  extends View<N>, NetworkData<N, E>, Layer<NetworkContext<N, E>> {
  data?: NetworkData<N, E>
  source?: Accessor<E, Key>
  target?: Accessor<E, Key>
  value?: Accessor<E, number>
  edgeId?: Accessor<E, Key>
  edgeWidth?: number | Accessor<E, number>
  edgeLabel?: Accessor<E, Key>
  edgeMembers?: Accessor<E, readonly Key[]>
  layout?: "force" | "arc" | "radial" | "positioned" | NetworkLayout<N, E>
  /** Coordinates in plot pixels for an already positioned graph. */
  x?: Accessor<N, number>
  y?: Accessor<N, number>
  goals?: Partial<Record<"avoidCrossings" | "keepGroupsTogether" | "shortenLinks" | "leaveRoom" | "keepOrder", boolean | number>>
  zoomable?: boolean
  nodeMark?(datum: N, context: NetworkContext<N, E> & NetworkNode<N> & {
    base: Point
    incident: readonly NetworkEdge<N, E>[]
  }): Drawing
  edgeMark?(datum: E, context: NetworkContext<N, E> & NetworkEdge<N, E> & { base: Route }): Drawing
}

export interface DrawingSnapshot<Data> {
  chart: "network" | "plot"
  sourceRevision: number
  data: Data
  plot: Plot
  marks: { id: string; box: Bounds; cells: (AxisValue | null)[] }[]
}
export interface DrawingHandle<Data> extends ChartFrameHandle<Data> {
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: Key[] }[] }
  snapshot(): DrawingSnapshot<Data>
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  resize(plot: Plot): DrawingSnapshot<Data>
  /** Run layout and marks again with the same data, camera and source revision. */
  relayout(): DrawingSnapshot<Data>
  push(input: Data): DrawingSnapshot<Data>
  reset(input: Data): DrawingSnapshot<Data>
  toSVG(): string
  dispose(): void
}
interface StaticDrawing<Data> {
  svg: string
  scene: SemanticScene<string>
  snapshot: DrawingSnapshot<Data>
}
interface DrawingOptions extends ChartFrameOptions {
  renderer?: "canvas" | "svg"
}
interface NetworkOptions extends DrawingOptions {
  /** Network layout WASM. Custom callbacks and positioned data do not load it. */
  source?: WebAssembly.Module | BufferSource | string | URL
}

export interface NetworkNavigation {
  readonly view: { zoom: number; x: number; y: number }
  pan(dx: number, dy: number): void
  zoomBy(delta: number, anchor?: readonly [number, number]): void
  fit(): void
}
export function mountNetwork<N extends object = Row, E extends object = Row>(container: HTMLElement,
  request?: NetworkRequest<N, E>, options?: NetworkOptions): Promise<DrawingHandle<NetworkData<N, E>> & NetworkNavigation>
export function renderNetwork<N extends object = Row, E extends object = Row>(request?: NetworkRequest<N, E>,
  options?: NetworkOptions): Promise<StaticDrawing<NetworkData<N, E>>>
export function mountPlot<D extends object = Row>(container: HTMLElement, request?: PlotRequest<D>,
  options?: DrawingOptions): Promise<DrawingHandle<readonly D[]>>
export function renderPlot<D extends object = Row>(request?: PlotRequest<D>,
  options?: ChartFrameOptions): Promise<StaticDrawing<readonly D[]>>
