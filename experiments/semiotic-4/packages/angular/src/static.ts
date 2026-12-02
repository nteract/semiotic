import { Component, ElementRef, afterRenderEffect, computed, input, output, untracked, viewChild, type InputSignal, type OnDestroy } from "@angular/core"
import { attachStaticChart, staticFallback, type MountedChart, type StaticChartInputs } from "@semiotic-experiment/static-host"

@Component({
  selector: "semiotic-static-chart",
  standalone: true,
  template: `
    <div data-static-chart>
      <div #server data-static-fallback>
        @if (data(); as view) {
          <img [src]="view.image" [attr.width]="view.width" [attr.height]="view.height" [alt]="view.title" style="max-width:100%;height:auto">
          <table>
            <caption>{{ view.caption }}</caption>
            <thead><tr>@for (column of view.columns; track $index) { <th scope="col">{{ column }}</th> }</tr></thead>
            <tbody>@for (row of view.rows; track row.id) {
              <tr>@for (cell of row.cells; track $index) { <td>{{ cell }}</td> }</tr>
            }</tbody>
          </table>
        }
      </div>
      <div #live data-static-live></div>
    </div>`
})
export class StaticChartComponent implements OnDestroy {
  readonly request: InputSignal<StaticChartInputs["request"]> = input.required<StaticChartInputs["request"]>()
  readonly fallback: InputSignal<StaticChartInputs["fallback"]> = input<StaticChartInputs["fallback"]>()
  readonly animation: InputSignal<StaticChartInputs["animation"]> = input<StaticChartInputs["animation"]>()
  readonly animationSource: InputSignal<StaticChartInputs["animationSource"]> = input<StaticChartInputs["animationSource"]>()
  readonly source = input<StaticChartInputs["source"]>()
  readonly chartChange = output<MountedChart | null>()
  protected readonly data = computed(() => staticFallback(this.fallback()))
  private readonly live = viewChild.required<ElementRef<HTMLDivElement>>("live")
  private readonly server = viewChild.required<ElementRef<HTMLDivElement>>("server")
  private detach?: MountedChart

  constructor() {
    afterRenderEffect(() => {
      const request = this.request()
      const source = this.source()
      const live = this.live().nativeElement
      const fallbackElement = this.server().nativeElement
      untracked(() => {
        this.detach?.()
        this.detach = attachStaticChart(live, request, { source, animation: this.animation(), animationSource: this.animationSource(), fallbackElement, onChartChange: chart => this.chartChange.emit(chart) })
      })
    })
    afterRenderEffect(() => { this.detach?.setAnimation(this.animation(), this.animationSource()) })
  }

  ngOnDestroy() {
    this.detach?.()
  }
}
