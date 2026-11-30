import { attachScatterplot } from "@semiotic-experiment/scatter-host/framework"
import request from "./request.json" with { type: "json" }

export function mount(element, { onChange, onError } = {}) {
  const live = element.querySelector("[data-live]"),
    fallback = element.querySelector("[data-fallback]")
  let detach
  function update(input) {
    detach?.()
    fallback.hidden = input !== request
    detach = attachScatterplot(
      live,
      { request: input },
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
    dispose() {
      detach()
      fallback.hidden = false
    }
  }
}
