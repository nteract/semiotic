import { lazyEngine } from "./lazyEngine"
import type { xyTransitionEngine } from "./pipelineTransitions"

export type XYTransitionEngine = typeof xyTransitionEngine
/** Static sequences have no initial reveal or live axis layer. */
export type XYStoreEngine = Omit<XYTransitionEngine, "tickMotion" | "synthesizeIntro">
  & Partial<Pick<XYTransitionEngine, "synthesizeIntro">>

/**
 * The XY transition engine (snapshot → start → advance interpolation) is only
 * needed when a chart sets `animate` or `transition`, so it lives in a split
 * chunk. `StreamXYFrame` holds transition-dependent scene updates until it
 * arrives, preserving the previous scene (or a blank intro). Synchronous
 * renderers that animate, such as the server GIF renderer, provide it up front.
 */
export const xyTransitions = /* @__PURE__ */ lazyEngine<XYTransitionEngine>(() =>
  import("./pipelineTransitions").then(mod => mod.xyTransitionEngine)
)

export const { get: getXYTransitionEngine, provide: provideXYTransitionEngine, load: loadXYTransitionEngine } = xyTransitions
