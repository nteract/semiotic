import { connectSnapshot } from "@semiotic-experiment/snapshot/framework"
import delivery from "./delivery.json" with { type: "json" }

export function mount(element, { artifactUrl = delivery.asset, renderer, onChange, onError } = {}) {
  const chart = connectSnapshot(
    element.querySelector("[data-live]"),
    element.querySelector("[data-fallback]"),
    { onChange, onError }
  )
  const ready = chart.update(artifactUrl, renderer)
  return { ready, update: (url, nextRenderer = renderer) => chart.update(url, nextRenderer), dispose: chart.dispose }
}
