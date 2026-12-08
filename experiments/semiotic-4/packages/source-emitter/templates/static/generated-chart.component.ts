import { Component, input, output } from "@angular/core"
import { StaticChartComponent } from "@semiotic-experiment/scatter-angular/static"
import type { MountedChart } from "@semiotic-experiment/static-host"
import type { StaticFrame, ChartRequest } from "@semiotic-experiment/static-host"
import type { AnimationSpec } from "@semiotic-experiment/static-host"
import motion from "./animation.json"
import chart from "./request.json"
import frame from "./fallback.json"

@Component({
  standalone: true, selector: "semiotic-generated-GENERATED_CHART_KIND", imports: [StaticChartComponent],
  templateUrl: "./generated-chart.component.html"
})
export class GeneratedChartComponent {
  readonly renderer = input<"canvas" | "svg">()
  readonly animation = input<AnimationSpec>()
  protected readonly defaultAnimation = motion as AnimationSpec
  readonly chartChange = output<MountedChart | null>()
  readonly request = input<ChartRequest>()
  readonly fallback = input<StaticFrame>()
  protected readonly initial = chart as ChartRequest
  protected readonly rendered = frame as unknown as StaticFrame
}
