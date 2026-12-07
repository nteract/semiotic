import { Directive, ElementRef, afterRenderEffect, computed, input, output, signal, untracked, viewChild, type InputSignal, type OnDestroy } from "@angular/core"
import { replaceData, valueKey } from "./framework-data.js"
import type { ChartAttachment, ChartFields } from "./framework-types.js"

/**
 * A chart is mounted once per request. A request that says the same thing in
 * a new object keeps the chart, and changed `data` is handed to the mounted
 * chart, so its table, focus and tooltip survive a re-render.
 */
@Directive()
export abstract class OrdinaryChart<I extends ChartFields, H> implements OnDestroy {
  protected readonly renderer?: () => ChartFields["renderer"]
  protected abstract readonly attach: ChartAttachment<I, H>
  readonly request: InputSignal<I["request"]> = input<I["request"]>()
  readonly data: InputSignal<I["data"]> = input<I["data"]>()
  readonly source = input<I["source"]>()
  readonly viewSource = input<I["viewSource"]>()
  readonly animation = input<I["animation"]>()
  readonly animationSource: InputSignal<I["animationSource"]> = input<I["animationSource"]>()
  readonly chartChange = output<H | null>()
  readonly chartError = output<unknown>()
  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>("host")

  private detach?: () => void
  private chart: H | null = null
  // The data the mounted chart holds, and whether its mount failed.
  private held: unknown
  private broken = false
  private readonly mount = signal(0)
  private readonly requestKey = computed(() => valueKey(this.request()))
  private readonly animationKey = computed(() => valueKey(this.animation()))
  private readonly failed = (error: unknown) => this.chartError.emit(error)

  private replace(published: H, data: unknown) {
    this.held = data
    if (data === undefined || !replaceData(published, data, this.failed)) this.mount.update(count => count + 1)
  }

  constructor() {
    afterRenderEffect(() => {
      const element = this.host().nativeElement
      // Only a different request, source or animation mounts again.
      this.requestKey()
      this.animationKey()
      this.mount()
      const renderer = this.renderer?.()
      const source = this.source()
      const viewSource = this.viewSource()
      const animationSource = this.animationSource()
      untracked(() => {
        const inputs = { request: this.request(), data: this.data(), renderer, source, viewSource,
          animation: this.animation(), animationSource } as I
        this.detach?.()
        this.chart = null
        this.held = inputs.data
        this.broken = false
        this.detach = this.attach(element, inputs, published => {
          this.chart = published
          // Data can change while the chart loads.
          const data = untracked(() => this.data())
          if (published && data !== this.held) this.replace(published, data)
          this.chartChange.emit(published)
        }, error => {
          this.broken = true
          this.failed(error)
        })
      })
    })
    afterRenderEffect(() => {
      const data = this.data()
      untracked(() => {
        if (data === this.held) return
        if (this.chart) this.replace(this.chart, data)
        // A chart that could not be mounted is tried again with the new data.
        else if (this.broken) this.mount.update(count => count + 1)
      })
    })
  }

  ngOnDestroy() {
    this.detach?.()
  }
}
