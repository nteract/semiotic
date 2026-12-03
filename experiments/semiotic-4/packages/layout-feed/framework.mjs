import { mountHistogram, mountHeatmap, mountWaterfall } from "./charts.mjs"
import { bindMount } from "./attachment.mjs"

const attachments = {
  histogram: bindMount(mountHistogram),
  heatmap: bindMount(mountHeatmap),
  waterfall: bindMount(mountWaterfall),
}
export function attachFeedChart(element, kind, inputs, changed, failed) {
  return attachments[kind](element, inputs, changed, failed)
}
