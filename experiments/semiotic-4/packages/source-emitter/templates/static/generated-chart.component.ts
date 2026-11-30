import { Component, input } from "@angular/core"
import { StaticChartComponent } from "@semiotic-experiment/scatter-angular/static"
import type { StaticFrame, StaticRequest } from "@semiotic-experiment/static-host"
import chart from "./request.json"
import frame from "./fallback.json"

@Component({
  standalone: true, selector: "semiotic-generated-GENERATED_CHART_KIND", imports: [StaticChartComponent],
  templateUrl: "./generated-chart.component.html"
})
export class GeneratedChartComponent {
  readonly request = input<StaticRequest>()
  readonly fallback = input<StaticFrame>()
  protected readonly initial = chart as StaticRequest
  protected readonly rendered = frame as unknown as StaticFrame
}
