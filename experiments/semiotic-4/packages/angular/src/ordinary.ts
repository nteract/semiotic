import { Directive, ElementRef, afterRenderEffect, input, output, untracked, viewChild, type InputSignal, type OnDestroy } from "@angular/core"
import type { ChartAttachment, ChartFields } from "./framework-types.js"

@Directive()
export abstract class OrdinaryChart<I extends ChartFields, H> implements OnDestroy {
  protected abstract readonly attach: ChartAttachment<I, H>
  readonly request: InputSignal<I["request"]> = input<I["request"]>()
  readonly data: InputSignal<I["data"]> = input<I["data"]>()
  readonly source = input<I["source"]>()
  readonly animation = input<I["animation"]>()
  readonly animationSource: InputSignal<I["animationSource"]> = input<I["animationSource"]>()
  readonly chartChange = output<H | null>()
  readonly chartError = output<unknown>()
  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>("host")

  private detach?: () => void

  constructor() {
    afterRenderEffect(() => {
      const element = this.host().nativeElement
      const inputs = { request: this.request(), data: this.data(), source: this.source(),
        animation: this.animation(), animationSource: this.animationSource() } as I
      untracked(() => {
        this.detach?.()
        this.detach = this.attach(element, inputs,
          chart => this.chartChange.emit(chart), error => this.chartError.emit(error))
      })
    })
  }

  ngOnDestroy() {
    this.detach?.()
  }
}
