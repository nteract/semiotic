import { mountHistogram, mountHeatmap, mountWaterfall } from "./charts.mjs"

const mounts = { histogram: mountHistogram, heatmap: mountHeatmap, waterfall: mountWaterfall }

// Each pending mount owns a separate element. A late result from an earlier
// request can then dispose its DOM without disturbing the current chart.
export function attachFeedChart(element, kind, inputs, changed, failed) {
  const surface = element.ownerDocument.createElement("div")
  element.appendChild(surface)
  const { request, data, source, animation, animationSource } = inputs
  const configuration = data === undefined ? request : { ...request, data }
  let active = true
  let chart
  mounts[kind](surface, configuration, { source, animation: animation ?? request?.animation, animationSource }).then(owner => {
    if (!active) {
      owner.dispose()
      return
    }
    chart = owner
    changed?.(chart)
  }, error => {
    if (!active) return
    surface.setAttribute("role", "alert")
    surface.textContent = error instanceof Error ? error.message : String(error)
    failed?.(error)
  })
  return () => {
    if (!active) return
    active = false
    surface.remove()
    if (chart) {
      chart.dispose()
      changed?.(null)
    }
  }
}
