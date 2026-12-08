import { attachStaticChart } from "@semiotic-experiment/static-host"
import motion from "./animation.json" with { type: "json" }
import request from "./request.json" with { type: "json" }

export function mount(element, { onChange, animation, renderer } = {}) {
  const live = element.querySelector("[data-live]"),
    fallback = element.querySelector("[data-fallback]")
  let detach, current
  function update(input) {
    current = input
    detach?.()
    fallback.hidden = input !== request
    detach = attachStaticChart(live, input, { renderer, animation: animation ?? input.animation ?? motion, fallbackElement: fallback, onChartChange: onChange })
  }
  update(request)
  return {
    update,
    setAnimation(value) {
      animation = value
      detach?.setAnimation(value ?? current.animation ?? motion)
    },
    dispose() {
      detach()
    }
  }
}
