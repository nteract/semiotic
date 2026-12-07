import { afterRenderEffect, Component, ElementRef, input, output, untracked, viewChild, type OnDestroy } from "@angular/core"
import { connectSnapshot } from "@semiotic-experiment/snapshot/framework"
import type { SnapshotRenderer, SnapshotState } from "@semiotic-experiment/snapshot"
import { NativeFallback } from "./native-fallback"
import delivery from "./delivery.json"

@Component({
  standalone: true, selector: "semiotic-generated-snapshot", imports: [NativeFallback],
  templateUrl: "./generated-chart.component.html"
})
export class GeneratedChartComponent implements OnDestroy {
  readonly renderer = input<SnapshotRenderer>()
  readonly artifactUrl = input(delivery.asset)
  readonly chartChange = output<SnapshotState>()
  readonly chartError = output<unknown>()
  protected readonly snapshotId = delivery.snapshotId
  private readonly live = viewChild.required<ElementRef<HTMLElement>>("live")
  private readonly fallback = viewChild.required<ElementRef<HTMLElement>>("fallback")
  private chart?: ReturnType<typeof connectSnapshot>
  constructor() {
    afterRenderEffect(() => {
      const url = this.artifactUrl(), renderer = this.renderer()
      const live = this.live().nativeElement, fallback = this.fallback().nativeElement
      untracked(() => {
        this.chart ??= connectSnapshot(live, fallback, {
          onChange: state => this.chartChange.emit(state), onError: error => this.chartError.emit(error)
        })
        void this.chart.update(url, renderer)
      })
    })
  }
  ngOnDestroy() { this.chart?.dispose() }
}
