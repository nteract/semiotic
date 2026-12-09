import * as charts from "./charts.mjs"
import { bindMount } from "./attachment.mjs"
import { frameworkCharts } from "./framework-charts.mjs"

export { frameworkCharts }

const mounts = Object.fromEntries(frameworkCharts.map(([kind, mount]) => [kind, charts[mount]]))

// The attachment hands a mount its owner's source and its animation. What
// else a mount is told travels beside them.
const beside = ["renderer", "viewSource", "tooltip", "format", "onChange", "annotations"]

export function attachFeedChart(element, kind, inputs, changed, failed) {
  const told = {}
  for (const name of beside) if (inputs[name] !== undefined) told[name] = inputs[name]
  const mount = (surface, request, options) => {
    // Thrown here, an unknown kind is reported the way a refused mount is.
    if (!Object.hasOwn(mounts, kind)) throw new TypeError("Unknown chart kind " + kind)
    return mounts[kind](surface, request, { ...options, ...told })
  }
  return bindMount(mount)(element, inputs, changed, failed)
}
