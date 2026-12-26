import { createElement } from "react"
import { createRoot } from "react-dom/client"
import * as feeds from "@semiotic-experiment/scatter-react/charts"
import { Line, ConnectedScatterplot } from "@semiotic-experiment/scatter-react/line"
import { Scatterplot } from "@semiotic-experiment/scatter-react/scatterplot"
import { StaticChart } from "@semiotic-experiment/scatter-react/static"

const charts = { ...feeds, Line, ConnectedScatterplot, Scatterplot, StaticChart }

export function attach(node, { component }, props) {
  const root = createRoot(node)
  root.render(createElement(charts[component], props))
  return () => queueMicrotask(() => root.unmount())
}
