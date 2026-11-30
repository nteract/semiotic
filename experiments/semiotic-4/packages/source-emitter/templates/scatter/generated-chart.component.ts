import { Component, computed, input, signal } from "@angular/core"
import { Scatterplot } from "@semiotic-experiment/scatter-angular"
import type { ScatterRequest } from "@semiotic-experiment/scatter-host"
import chart from "./request.json"
import snapshot from "./fallback.json"
import type { ScatterFallback } from "./fallback"

@Component({
  standalone: true, selector: "semiotic-generated-scatter", imports: [Scatterplot],
  templateUrl: "./generated-chart.component.html"
})
export class GeneratedChartComponent {
  readonly request = input<ScatterRequest>()
  readonly fallback = input<ScatterFallback>()
  protected readonly initial = chart as ScatterRequest
  protected readonly ready = signal(false)
  protected readonly image = computed(() => this.fallback() ?? (this.request() ? undefined : snapshot))
}
