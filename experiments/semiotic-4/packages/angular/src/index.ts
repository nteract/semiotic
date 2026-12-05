import { Component, ElementRef, afterRenderEffect, computed, input, output, untracked, viewChild, type InputSignal, type OnDestroy } from "@angular/core"
import { attachScatterplot, type FrameworkScatter, type ScatterplotAttachment, type ScatterplotInputs } from "@semiotic-experiment/scatter-host/framework"
import { valueKey } from "./framework-data.js"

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
  readonly chartChange = output<FrameworkScatter | null>()
  readonly chartError = output<unknown>()
  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>("container")
  private detach?: ScatterplotAttachment
  // A request that says the same thing in a new object keeps the chart.
  private readonly requestKey = computed(() => valueKey(this.request()))

  constructor() {
    afterRenderEffect(() => {
      const element = this.container().nativeElement
      this.requestKey()
      const inputs = { runtime: this.runtime(), source: this.source(),
        execution: this.execution(), renderer: this.renderer(), annotations: this.annotations(), autoResize: this.autoResize() }
      untracked(() => {
        this.detach?.()
        this.detach = attachScatterplot(element, { ...inputs, request: this.request(), data: this.data(), animation: this.animation(), animationSource: this.animationSource() }, chart => this.chartChange.emit(chart),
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
