import { Component } from "@angular/core"
import { GeneratedChartComponent } from "./empty/generated-chart.component"
import { populatedScatter } from "./updated"
import populated from "./scatter/fallback.json"

@Component({
  standalone: true, imports: [GeneratedChartComponent],
  template: '<semiotic-generated-scatter [request]="populatedScatter" [fallback]="populated" />'
})
export class PopulatedAfterEmpty {
  protected readonly populatedScatter = populatedScatter
  protected readonly populated = populated
}
