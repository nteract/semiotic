import { attachStaticChart } from "@semiotic-experiment/static-host"
import request from "./request.json" with { type: "json" }

export function mount(element) {
  const live = element.querySelector("[data-live]"),
    fallback = element.querySelector("[data-fallback]")
  let detach
  function update(input) {
    detach?.()
    fallback.hidden = input !== request
    detach = attachStaticChart(live, input, { fallbackElement: fallback })
  }
  update(request)
  return {
    update,
    dispose() {
      detach()
    }
  }
}
