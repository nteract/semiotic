import { bindMount } from "./attachment.mjs"

export { frameworkCharts } from "./framework-charts.mjs"
// The mounts an adapter attaches. Each component names its own, so a page carries only the charts it shows.
export * from "./charts.mjs"

// The attachment hands a mount its owner's source and its animation. What
// else a mount is told travels beside them.
const beside = ["renderer", "viewSource", "tooltip", "format", "nodeLabel", "onChange", "annotations"]

export function attachFeedChart(element, mount, inputs, changed, failed) {
  const told = {}
  for (const name of beside) if (inputs[name] !== undefined) told[name] = inputs[name]
  // Thrown here, something that is not a mount is reported the way a refused mount is.
  const open = (surface, request, options) => {
    if (typeof mount !== "function") throw new TypeError("Expected a chart mount")
    return mount(surface, request, { ...options, ...told })
  }
  return bindMount(open)(element, inputs, changed, failed)
}
