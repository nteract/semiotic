import { chartMount } from "./hosts.js"
import { attachFeedChart } from "@semiotic-experiment/chart-feeds/framework"

export function attach(node, spec, { request, onChartChange, onChartError }) {
  return attachFeedChart(node, chartMount(spec), { request }, onChartChange, onChartError)
}
