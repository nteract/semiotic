import { Component, input } from "@angular/core"
import { attachFeedChart, type ChartHandles, type ChartKind, type FeedChartInputs } from "@semiotic-experiment/chart-feeds/framework"
import { OrdinaryChart } from "./ordinary.js"
import type { ChartAttachment } from "./framework-types.js"

type FeedAttachment<K extends ChartKind> = ChartAttachment<FeedChartInputs<K>, ChartHandles[K]>

function feed<K extends ChartKind>(kind: K): FeedAttachment<K> {
  return (element, inputs, changed, failed) => attachFeedChart(element, kind, inputs, changed, failed)
}

@Component({ selector: "semiotic-histogram", standalone: true, template: '<div #host data-semiotic-chart="histogram"></div>' })
export class Histogram extends OrdinaryChart<FeedChartInputs<"histogram">, ChartHandles["histogram"]> {
  override readonly renderer = input<"canvas" | "svg">()
  protected readonly attach: FeedAttachment<"histogram"> = feed("histogram")
}

@Component({ selector: "semiotic-heatmap", standalone: true, template: '<div #host data-semiotic-chart="heatmap"></div>' })
export class Heatmap extends OrdinaryChart<FeedChartInputs<"heatmap">, ChartHandles["heatmap"]> {
  override readonly renderer = input<"canvas" | "svg">()
  protected readonly attach: FeedAttachment<"heatmap"> = feed("heatmap")
}

@Component({ selector: "semiotic-waterfall", standalone: true, template: '<div #host data-semiotic-chart="waterfall"></div>' })
export class Waterfall extends OrdinaryChart<FeedChartInputs<"waterfall">, ChartHandles["waterfall"]> {
  override readonly renderer = input<"canvas" | "svg">()
  protected readonly attach: FeedAttachment<"waterfall"> = feed("waterfall")
}
