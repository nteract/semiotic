import { lazyEngine } from "./lazyEngine"
import type { ordinalTransitionEngine } from "./ordinalTransitions"

export type OrdinalTransitionEngine = typeof ordinalTransitionEngine

/**
 * The ordinal transition engine (snapshot, start, advance, intro) is only
 * needed when a chart sets `animate` or `transition`, so it lives in a split
 * chunk. `StreamOrdinalFrame` holds scene updates until it arrives, keeping
 * the previous scene (or a blank intro). Tests install it up front with
 * `src/test-utils/provideOrdinalTransitionEngine`.
 */
export const ordinalTransitions = /* @__PURE__ */ lazyEngine<OrdinalTransitionEngine>(() =>
  import("./ordinalTransitions").then((mod) => mod.ordinalTransitionEngine)
)

/** The engine once it has loaded, otherwise `null`. */
export function getOrdinalTransitionEngine(): OrdinalTransitionEngine | null {
  return ordinalTransitions.get()
}
