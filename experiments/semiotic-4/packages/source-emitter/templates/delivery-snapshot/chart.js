import { connectSnapshot } from "@semiotic-experiment/snapshot/framework"
import delivery from "./delivery.json" with { type: "json" }

export function mount(element, { artifactUrl = delivery.asset, onChange, onError } = {}) {
  const chart = connectSnapshot(
    element.querySelector("[data-live]"),
    element.querySelector("[data-fallback]"),
    { onChange, onError }
  )
  const ready = chart.update(artifactUrl)
  return { ready, update: chart.update, dispose: chart.dispose }
}
