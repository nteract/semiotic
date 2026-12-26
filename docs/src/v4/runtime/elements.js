import { defineChartElement } from "@semiotic-experiment/dom-adapters/web-components"
import { chartMount } from "./hosts.js"

export function attach(node, spec, { request, onChartChange, onChartError }) {
  const name = "semiotic-" + spec.kind
  if (!customElements.get(name)) defineChartElement(name, chartMount(spec))
  const element = document.createElement(name)
  element.addEventListener("chart-change", event => onChartChange(event.detail))
  element.addEventListener("chart-error", event => onChartError(event.detail))
  element.config = { request }
  node.append(element)
  return () => element.remove()
}
