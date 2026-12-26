import { createComponent } from "@angular/core"
import { createApplication } from "@angular/platform-browser"
import * as feeds from "@semiotic-experiment/scatter-angular/charts"
import { Line, ConnectedScatterplot } from "@semiotic-experiment/scatter-angular/line"
import { Scatterplot } from "@semiotic-experiment/scatter-angular/scatterplot"
import { StaticChartComponent as StaticChart } from "@semiotic-experiment/scatter-angular/static"

const charts = { ...feeds, Line, ConnectedScatterplot, Scatterplot, StaticChart }

export async function open() {
  const app = await createApplication()
  return {
    attach(node, { component }, { request, onChartChange, onChartError }) {
      const ref = createComponent(charts[component], {
        hostElement: node,
        environmentInjector: app.injector
      })
      ref.instance.chartChange.subscribe(onChartChange)
      ref.instance.chartError.subscribe(onChartError)
      ref.setInput("request", request)
      app.attachView(ref.hostView)
      return () => ref.destroy()
    },
    dispose: () => app.destroy()
  }
}
