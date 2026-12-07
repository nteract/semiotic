import { Component, computed, input, output, signal } from "@angular/core"
import { Scatterplot } from "@semiotic-experiment/scatter-angular"
import type { FrameworkScatter } from "@semiotic-experiment/scatter-host/framework"
import type { ScatterInput } from "@semiotic-experiment/scatter-host"
import type { AnimationSpec } from "@semiotic-experiment/scatter-host"
import motion from "./animation.json"
import chart from "./request.json"
import snapshot from "./fallback.json"
import type { ScatterFallback } from "./fallback"

@Component({
  standalone: true, selector: "semiotic-generated-scatter", imports: [Scatterplot],
  templateUrl: "./generated-chart.component.html"
})
export class GeneratedChartComponent {
  readonly renderer = input<"canvas" | "svg">()
  readonly animation = input<AnimationSpec>()
  protected readonly defaultAnimation = motion as AnimationSpec
  readonly chartChange = output<FrameworkScatter | null>()
  readonly request = input<ScatterInput>()
  readonly fallback = input<ScatterFallback>()
  protected readonly initial = chart as ScatterInput
  protected changed(chart: FrameworkScatter | null) {
    this.ready.set(!!chart)
    this.chartChange.emit(chart)
  }
  protected readonly ready = signal(false)
  protected readonly image = computed(() => this.fallback() ?? (this.request() ? undefined : snapshot))
}
