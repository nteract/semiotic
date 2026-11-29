import { lazyEngine } from "./lazyEngine"
import type { networkIntroEngine } from "./networkIntro"

export type NetworkIntroEngine = typeof networkIntroEngine

/**
 * Network intros (center-origin, Sankey thickness, scale, fade) only run when
 * a chart sets `animate`, so they live in a split chunk. `StreamNetworkFrame`
 * skips the data paint until it arrives, then starts the intro. Relayout
 * transitions do not need it. Tests install it up front with
 * `src/test-utils/provideNetworkIntroEngine`.
 */
export const networkIntros = /* @__PURE__ */ lazyEngine<NetworkIntroEngine>(() =>
  import("./networkIntro").then((mod) => mod.networkIntroEngine)
)

/** The engine once it has loaded, otherwise `null`. */
export function getNetworkIntroEngine(): NetworkIntroEngine | null {
  return networkIntros.get()
}
