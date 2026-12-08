import { mountHistogram, mountHeatmap, mountWaterfall } from "./charts.mjs"
import { bindMount } from "./attachment.mjs"

const mounts = { histogram: mountHistogram, heatmap: mountHeatmap, waterfall: mountWaterfall }

export function attachFeedChart(element, kind, inputs, changed, failed) {
  // The attachment hands a mount its owner's source. The drawing module's source travels beside it.
  const mount = (surface, request, options) => mounts[kind](surface, request, { ...options, renderer: inputs.renderer, viewSource: inputs.viewSource })
  return bindMount(mount)(element, inputs, changed, failed)
}
