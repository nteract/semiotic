import type { ChartFields, ChartState, MountInputs } from "./framework-types.js"
import { bindRenderedMount, liveOptions, optionShape, replaceData, valueKey } from "./framework-data.js"

export type Disposable = { dispose(): void }
export type Mount<R, O, H> = (node: HTMLElement, request: R, options?: O) => H | Promise<H>
export type ChartConfig<R, O> = MountInputs<R & { data?: unknown }, O> & {
  request: NonNullable<R>
  data?: R extends { data?: infer D } ? D : never
}
export type ChartOptions<R, O, H> = ChartConfig<R, O> & {
  onChartChange?(chart: H | null): void
  onChartError?(error: unknown): void
  onChartState?(state: ChartState): void
}

/** Pass the result to Svelte's use: directive. Each node owns one attachment. */
export function chartAction<R extends object | undefined, O extends ChartFields, H extends Disposable>(mount: Mount<R, O, H>) {
  const attach = bindRenderedMount<R & { data?: unknown }, O, H>((element, request, options) => {
    if (!request) throw new TypeError("Expected a chart request")
    return mount(element, request, options)
  })
  return (node: HTMLElement, initial: ChartOptions<R, O, H>) => {
    let options = initial
    let stop: (() => void) | undefined
    let current: H | null = null
    let key: unknown[] = []
    let closed = false
    function detach() {
      const release = stop
      stop = undefined
      release?.()
    }
    function update(next: ChartOptions<R, O, H>) {
      if (closed) return
      const previous = options
      const fields: ChartFields = next
      const shape = [valueKey(fields.request), fields.source, fields.viewSource, fields.renderer,
        valueKey(fields.animation), fields.animationSource, fields.annotations, optionShape(fields)]
      options = next
      if (stop && shape.every((value, i) => value === key[i])) {
        if (previous.data === next.data) return
        const owner = current
        if (owner && next.data !== undefined && replaceData(owner, next.data, error => {
          if (!closed && current === owner) options.onChartError?.(error)
        })) return
      }
      // Detach also cancels a pending mount when fresher data arrives before readiness.
      detach()
      if (closed || options !== next) return
      key = shape
      const release = attach(node, {
        ...next,
        ...liveOptions(() => options, state => {
          if (!closed && key === shape) options.onChartState?.(state)
        })
      }, chart => {
        current = chart
        options.onChartChange?.(chart)
      }, error => {
        if (closed || key !== shape) return
        key = []
        options.onChartError?.(error)
      })
      if (closed || stop) release()
      else stop = release
    }
    update(initial)
    return { update, destroy() { closed = true; detach() } }
  }
}
