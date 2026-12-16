/**
 * Where the perspective code comes from.
 *
 * - The **engine** (scene projection) is installed synchronously by every
 *   network chart component and by static rendering, so `perspective` works
 *   on first paint and in SSR. Bundles that only use `StreamNetworkFrame`
 *   (for example realtime charts) load it lazily on first use.
 * - The **extras** (ground grid/plate, regions, orthogonal routing,
 *   extrusion) load on demand the first time a chart asks for them; static
 *   rendering installs them eagerly.
 */
import type { NetworkPerspectiveConfig } from "./networkPerspective"
import type { NetworkPerspectiveExtras } from "./networkPerspectiveScene"
import { lazyEngine } from "./lazyEngine"

export type NetworkPerspectiveEngine = typeof import("./networkPerspectiveRuntime").default

export const networkPerspectiveEngine = /* @__PURE__ */ lazyEngine<NetworkPerspectiveEngine>(() =>
  import("./networkPerspectiveRuntime").then((mod) => mod.default)
)
export const networkPerspectiveExtrasEngine = /* @__PURE__ */ lazyEngine<NetworkPerspectiveExtras>(() =>
  import("./networkPerspectiveExtras").then((mod) => mod.networkPerspectiveExtras)
)

export const provideNetworkPerspectiveEngine = networkPerspectiveEngine.provide
export const getNetworkPerspectiveEngine = networkPerspectiveEngine.get

export async function loadNetworkPerspectiveEngine(): Promise<void> {
  await networkPerspectiveEngine.load()
}

export const provideNetworkPerspectiveExtras = networkPerspectiveExtrasEngine.provide
export const getNetworkPerspectiveExtras = networkPerspectiveExtrasEngine.get

/** Whether a config uses a feature implemented by the extras. */
export function wantsNetworkPerspectiveExtras(config: NetworkPerspectiveConfig): boolean {
  const route = config.edges?.route
  return Boolean(
    config.ground?.grid ||
      config.ground?.plate ||
      config.regions?.length ||
      (route && route !== "layout") ||
      config.marks === "extrude" ||
      typeof config.marks === "function"
  )
}

/**
 * Load the perspective extras chunk. Charts do this automatically; await it
 * before hydrating server-rendered charts that use grids, regions, routing
 * or extrusion so the first client render matches the server markup.
 */
export async function preloadNetworkPerspectiveExtras(): Promise<void> {
  await networkPerspectiveExtrasEngine.load()
}
