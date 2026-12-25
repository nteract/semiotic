import type { NetworkRequest, PlotRequest } from "./author-view.mjs"
import type { SankeyRequest } from "./sankey-view.mjs"
import type { MountedSolverRequest } from "./solver-mounts.mjs"

interface Measured { id: string }
/** What each physics recipe is given. These are the specs `createPhysicsChart` takes. */
export interface SettledSpecs {
  UnitPileChart: { data: (Measured & { category: string; value: number })[]; unitValue: number }
  GaltonBoardChart: { data: (Measured & { value: number })[]; extent: [number, number]; bins: number }
  EventDropChart: { data: (Measured & { time: number; watermarkAtArrival: number })[]; width: number }
  ProcessFlowChart: { data: (Measured & { stage: string; work: number })[]; stages: string[] }
  GauntletChart: { data: (Measured & { negatives: string[] })[]; remove: string[] }
  CollisionSwarmChart: { data: (Measured & { x: number; group: string })[]; extent: [number, number] }
  PacketFlowChart: { nodes: (Measured & { x: number; y: number })[]
    links: (Measured & { source: string; target: string; value: number })[]; unitsPerPacket?: number }
  CrucibleChart: { data: (Measured & { amount: number })[]; combines: { product: string; sources: string[]; loss: number }[] }
  ChainReactionChart: { data: (Measured & { lane: string; done: boolean; dependsOn: string[] })[] }
  /** `queued: null` is a queue that was not measured, which a view keeps apart from zero. */
  FlowCircuitChart: { modules: (Measured & { queued?: number | null })[]; pipes: (Measured & { source: string; target: string })[] }
}
export interface PlotView { mount: "mountPlot"; kind: "plot"; request: PlotRequest<Record<string, unknown>> }
export interface NetworkView { mount: "mountNetwork"; kind: "network"; request: NetworkRequest<Record<string, unknown>, Record<string, unknown>> }
export interface SettledViews {
  UnitPileChart: PlotView
  GaltonBoardChart: PlotView
  EventDropChart: PlotView
  ProcessFlowChart: PlotView
  GauntletChart: PlotView
  /** A packed swarm, or a dot plot when too many readings share a place to stand apart. */
  CollisionSwarmChart: { mount: "mountSwarm"; kind: "swarm"; request: MountedSolverRequest<"swarm"> } |
    { mount: "mountDot"; kind: "dot"; request: MountedSolverRequest<"dot"> }
  PacketFlowChart: NetworkView
  CrucibleChart: { mount: "mountSankey"; kind: "sankey"; request: SankeyRequest }
  ChainReactionChart: NetworkView
  FlowCircuitChart: NetworkView
}
type Recipe<K extends keyof SettledSpecs> = { chart: K; spec: SettledSpecs[K] }

/**
 * The still chart that answers what one physics recipe answers. Pass the
 * request `createPhysicsChart` takes, or its `recipe`. The result names the
 * mount, the kind a framework component takes, and the request for either.
 * At most 4,096 records and units. Build a new view when the data changes.
 */
export function settledView<K extends keyof SettledSpecs>(source: Recipe<K> | { recipe: Recipe<K> }): SettledViews[K]
