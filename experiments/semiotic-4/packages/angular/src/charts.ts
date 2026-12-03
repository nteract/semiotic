import { Component } from "@angular/core"
import { attachFeedChart, type ChartHandles, type ChartKind, type FeedChartInputs } from "@semiotic-experiment/chart-feeds/framework"
import { OrdinaryChart } from "./ordinary.js"
import type { ChartAttachment } from "./framework-types.js"

function feed<K extends ChartKind>(kind: K): ChartAttachment<FeedChartInputs<K>, ChartHandles[K]> {
  return (element, inputs, changed, failed) => attachFeedChart(element, kind, inputs, changed, failed)
}

@Component({ selector: "semiotic-histogram", standalone: true, template: '<div #host data-semiotic-chart="histogram"></div>' })
export class Histogram extends OrdinaryChart<FeedChartInputs<"histogram">, ChartHandles["histogram"]> {
  protected readonly attach = feed("histogram")
}

@Component({ selector: "semiotic-heatmap", standalone: true, template: '<div #host data-semiotic-chart="heatmap"></div>' })
export class Heatmap extends OrdinaryChart<FeedChartInputs<"heatmap">, ChartHandles["heatmap"]> {
  protected readonly attach = feed("heatmap")
}

@Component({ selector: "semiotic-waterfall", standalone: true, template: '<div #host data-semiotic-chart="waterfall"></div>' })
export class Waterfall extends OrdinaryChart<FeedChartInputs<"waterfall">, ChartHandles["waterfall"]> {
  protected readonly attach = feed("waterfall")
}
