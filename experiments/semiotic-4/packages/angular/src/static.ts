import { Component, ElementRef, afterRenderEffect, computed, input, output, signal, untracked, viewChild, type InputSignal, type OnDestroy } from "@angular/core"
import { mountChart, staticFallback, type MountedChart, type StaticChartInputs } from "@semiotic-experiment/static-host"
import { liveOptions, optionShape, replacing, valueKey, wasDisposed } from "./framework-data.js"
import type { ChartState } from "./framework-types.js"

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
  readonly renderer = input<StaticChartInputs["renderer"]>()
  readonly source = input<StaticChartInputs["source"]>()
  readonly tooltip: InputSignal<StaticChartInputs["tooltip"]> = input<StaticChartInputs["tooltip"]>()
  readonly chartChange = output<MountedChart | null>()
  readonly chartError = output<unknown>()
  /** The chart's `state()` after the hovered, focused or selected mark, or the data, changed. */
  readonly chartState = output<ChartState>()
  protected readonly data = computed(() => staticFallback(this.fallback()))
  private readonly live = viewChild.required<ElementRef<HTMLDivElement>>("live")
  private readonly server = viewChild.required<ElementRef<HTMLDivElement>>("server")
  private detach?: MountedChart
  private keys = new Set<string>()
  // The request the mounted chart was last given, and the one a failed mount was given.
  private given?: StaticChartInputs["request"]
  private failedWith: unknown
  // The chart answers an equal request with the promise it gave before, which is reported once.
  private answered?: Promise<unknown>
  private readonly mount = signal(0)
  private readonly kind = computed(() => this.request().chart)
  private readonly optionKey = computed(() => optionShape({ tooltip: this.tooltip() }))
  // Read when the chart asks, so it words a reading with the function now given.
  private readonly words = () => untracked(() => ({ tooltip: this.tooltip() }))

  constructor() {
    // One mount per engine source and chart type. A new request object of the same type keeps the chart.
    afterRenderEffect(() => {
      const source = this.source()
      const renderer = this.renderer()
      this.kind()
      this.optionKey()
      this.mount()
      const live = this.live().nativeElement
      const fallbackElement = this.server().nativeElement
      untracked(() => {
        const request = this.request()
        this.detach?.()
        this.given = request
        this.keys = new Set(Object.keys(request))
        this.failedWith = undefined
        this.detach = mountChart(live, request, { source, renderer, animation: this.animation(), animationSource: this.animationSource(), fallbackElement,
          ...this.words(), ...liveOptions(this.words, state => this.chartState.emit(state)),
          onChartChange: chart => this.chartChange.emit(chart),
          onChartError: error => {
            this.failedWith = valueKey(request)
            this.chartError.emit(error)
          } })
        // A change of nothing gives the promise the chart answers an equal request with.
        this.answered = this.detach.update({})
      })
    })
    // A changed request is shown in the mounted chart. One that says the same thing changes nothing.
    afterRenderEffect(() => {
      const request = this.request()
      untracked(() => {
        const chart = this.detach
        const before = this.given
        if (!chart || before === request) return
        this.given = request
        if (this.failedWith !== undefined) {
          // A chart that could not be mounted is tried again once its request says something else.
          if (valueKey(request) !== this.failedWith) this.mount.update(count => count + 1)
          return
        }
        const answer = chart.update(replacing(this.keys, request))
        if (answer === this.answered) return
        this.answered = answer
        answer.catch(error => {
          if (this.detach === chart && !wasDisposed(error)) this.chartError.emit(error)
        })
      })
    })
    afterRenderEffect(() => { this.detach?.setAnimation(this.animation(), this.animationSource()) })
  }

  ngOnDestroy() {
    this.detach?.()
  }
}
