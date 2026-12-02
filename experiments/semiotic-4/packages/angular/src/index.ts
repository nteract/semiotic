import { Component, ElementRef, afterRenderEffect, input, output, untracked, viewChild, type InputSignal, type OnDestroy } from "@angular/core"
import { attachScatterplot, type FrameworkScatter, type ScatterplotAttachment, type ScatterplotInputs } from "@semiotic-experiment/scatter-host/framework"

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
  readonly autoResize = input(false)
  readonly chartChange = output<FrameworkScatter | null>()
  readonly chartError = output<unknown>()
  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>("container")
  private detach?: ScatterplotAttachment

  constructor() {
    afterRenderEffect(() => {
      const element = this.container().nativeElement
      const inputs = { request: this.request(), runtime: this.runtime(), source: this.source(),
        execution: this.execution(), renderer: this.renderer(), autoResize: this.autoResize() }
      untracked(() => {
        this.detach?.()
        this.detach = attachScatterplot(element, { ...inputs, data: this.data() }, chart => this.chartChange.emit(chart),
          error => this.chartError.emit(error))
      })
    })
    afterRenderEffect(() => { this.detach?.setData(this.data()) })
  }

  ngOnDestroy() {
    // Angular tears down output subscriptions before render-effect cleanup.
    this.detach?.()
    this.detach = undefined
  }
}
