import { Component, ElementRef, afterRenderEffect, computed, input, output, untracked, viewChild, type InputSignal, type OnDestroy } from "@angular/core"
import { attachScatterplot, type FrameworkScatter, type ScatterplotAttachment, type ScatterplotInputs } from "@semiotic-experiment/scatter-host/framework"
import { liveOptions, optionShape, valueKey } from "./framework-data.js"
import type { ChartState } from "./framework-types.js"

@Component({
  selector: "semiotic-scatterplot",
  standalone: true,
  template: "<div #container></div>"
})
export class Scatterplot implements OnDestroy {
  readonly data: InputSignal<ScatterplotInputs["data"]> = input<ScatterplotInputs["data"]>()
  readonly request: InputSignal<ScatterplotInputs["request"]> = input.required<ScatterplotInputs["request"]>()
  readonly runtime: InputSignal<ScatterplotInputs["runtime"]> = input<ScatterplotInputs["runtime"]>()
  readonly source = input<ScatterplotInputs["source"]>()
  readonly execution = input<ScatterplotInputs["execution"]>()
  readonly renderer = input<ScatterplotInputs["renderer"]>()
  readonly animation: InputSignal<ScatterplotInputs["animation"]> = input<ScatterplotInputs["animation"]>()
  readonly animationSource: InputSignal<ScatterplotInputs["animationSource"]> = input<ScatterplotInputs["animationSource"]>()
  readonly annotations: InputSignal<ScatterplotInputs["annotations"]> = input<ScatterplotInputs["annotations"]>()
  readonly autoResize = input(false)
  readonly tooltip: InputSignal<ScatterplotInputs["tooltip"]> = input<ScatterplotInputs["tooltip"]>()
  readonly chartChange = output<FrameworkScatter | null>()
  readonly chartError = output<unknown>()
  /** The chart's `state()` after the hovered, focused or selected point, or the data, changed. */
  readonly chartState = output<ChartState>()
  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>("container")
  private detach?: ScatterplotAttachment
  // A request that says the same thing in a new object keeps the chart.
  private readonly requestKey = computed(() => valueKey(this.request()))
  private readonly optionKey = computed(() => optionShape({ tooltip: this.tooltip() }))
  // Read when the chart asks, so it words a reading with the function now given.
  private readonly words = () => untracked(() => ({ tooltip: this.tooltip() }))

  constructor() {
    afterRenderEffect(() => {
      const element = this.container().nativeElement
      this.requestKey()
      this.optionKey()
      const inputs = { runtime: this.runtime(), source: this.source(),
        execution: this.execution(), renderer: this.renderer(), annotations: this.annotations(), autoResize: this.autoResize() }
      untracked(() => {
        this.detach?.()
        this.detach = attachScatterplot(element, { ...inputs, request: this.request(), data: this.data(), animation: this.animation(), animationSource: this.animationSource(),
          ...this.words(), ...liveOptions(this.words, state => this.chartState.emit(state)) }, chart => this.chartChange.emit(chart),
          error => this.chartError.emit(error))
      })
    })
    afterRenderEffect(() => { this.detach?.setData(this.data()) })
    afterRenderEffect(() => { this.detach?.setAnimation(this.animation(), this.animationSource()) })
  }

  ngOnDestroy() {
    // Angular tears down output subscriptions before render-effect cleanup.
    this.detach?.()
    this.detach = undefined
  }
}
