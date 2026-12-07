import { attachScatterplot } from "@semiotic-experiment/scatter-host/framework"
import motion from "./animation.json" with { type: "json" }
import request from "./request.json" with { type: "json" }

export function mount(element, { onChange, onError, animation, renderer } = {}) {
  const live = element.querySelector("[data-live]"),
    fallback = element.querySelector("[data-fallback]")
  let detach, current
  function update(input) {
    current = input
    detach?.()
    fallback.hidden = input !== request
    detach = attachScatterplot(
      live,
      { request: input, renderer, animation: animation ?? input.animation ?? motion },
      (owner) => {
        fallback.hidden = !!owner || input !== request
        onChange?.(owner)
      },
      (error) => onError?.(error)
    )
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
      fallback.hidden = false
    }
  }
}
