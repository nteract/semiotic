import {
  mountLine, type LineRequest, type MountedLine,
  mountConnectedScatterplot, type ConnectedScatterRequest, type MountedConnectedScatterplot
} from "@semiotic-experiment/static-host"
import { bindRenderedMount } from "./framework-data.js"
import type { MountInputs } from "./framework-types.js"
import { ordinaryComponent } from "./ordinary.js"

export type LineInputs = MountInputs<LineRequest, NonNullable<Parameters<typeof mountLine>[2]>>
export const Line = ordinaryComponent<LineInputs, MountedLine>("line", "SemioticLine", bindRenderedMount(mountLine))

export type ConnectedScatterInputs = MountInputs<ConnectedScatterRequest, NonNullable<Parameters<typeof mountConnectedScatterplot>[2]>>
export const ConnectedScatterplot = ordinaryComponent<ConnectedScatterInputs, MountedConnectedScatterplot>(
  "connected-scatterplot", "SemioticConnectedScatterplot", bindRenderedMount(mountConnectedScatterplot))
