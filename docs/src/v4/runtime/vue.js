import { createApp, h } from "vue"
import * as feeds from "@semiotic-experiment/scatter-vue/charts"
import { Line, ConnectedScatterplot } from "@semiotic-experiment/scatter-vue/line"
import { Scatterplot } from "@semiotic-experiment/scatter-vue/scatterplot"
import { StaticChart } from "@semiotic-experiment/scatter-vue/static"

const charts = { ...feeds, Line, ConnectedScatterplot, Scatterplot, StaticChart }

export function attach(node, { component }, props) {
  const app = createApp({ render: () => h(charts[component], props) })
  app.mount(node)
  return () => app.unmount()
}
