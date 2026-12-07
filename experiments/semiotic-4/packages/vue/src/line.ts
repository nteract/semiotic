import { mountLine, type LineRequest, type MountedLine } from "@semiotic-experiment/static-host"
import { bindRenderedMount } from "./framework-data.js"
import type { MountInputs } from "./framework-types.js"
import { ordinaryComponent } from "./ordinary.js"

export type LineInputs = MountInputs<LineRequest, NonNullable<Parameters<typeof mountLine>[2]>>
export const Line = ordinaryComponent<LineInputs, MountedLine>("line", "SemioticLine", bindRenderedMount(mountLine))
