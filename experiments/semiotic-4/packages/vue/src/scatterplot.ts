import { mountScatterplot, type ScatterplotRequest, type MountedScatterplot } from "@semiotic-experiment/scatter-host"
import { bindRenderedMount } from "./framework-data.js"
import type { MountInputs } from "./framework-types.js"
import { ordinaryComponent } from "./ordinary.js"

export type ScatterplotInputs = MountInputs<ScatterplotRequest, NonNullable<Parameters<typeof mountScatterplot>[2]>>
export const Scatterplot = ordinaryComponent<ScatterplotInputs, MountedScatterplot>("scatterplot", "SemioticScatterplot", bindRenderedMount(mountScatterplot))
