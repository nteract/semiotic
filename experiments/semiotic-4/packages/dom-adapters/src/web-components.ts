import type { ChartFields } from "./framework-types.js"
import { chartAction, type Mount, type ChartConfig, type Disposable } from "./svelte.js"

export interface ChartElement<R, O, H> extends HTMLElement {
  config: ChartConfig<R, O> | null
  readonly chart: H | null
}

/** Register once, on the client. Configuration travels as a property, including any callbacks. */
export function defineChartElement<R extends object | undefined, O extends ChartFields, H extends Disposable>(name: string, mount: Mount<R, O, H>): new () => ChartElement<R, O, H> {
  const attach = chartAction(mount)
  class Element extends HTMLElement implements ChartElement<R, O, H> {
    #config: ChartConfig<R, O> | null = null
    #handle: H | null = null
    #owner?: ReturnType<typeof attach>
    get chart() { return this.#handle }
    get config() { return this.#config }
    set config(value: ChartConfig<R, O> | null) {
      this.#config = value
      this.#sync()
    }
    connectedCallback() {
      // Recover a property assigned before the browser upgraded this element.
      if (Object.hasOwn(this, "config")) {
        const value = this.config
        Reflect.deleteProperty(this, "config")
        this.config = value
      } else this.#sync()
    }
    disconnectedCallback() {
      const owner = this.#owner
      this.#owner = undefined
      owner?.destroy()
    }
    #emit(type: string, detail: unknown) {
      this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }))
    }
    #sync() {
      if (!this.isConnected || !this.#config) return this.disconnectedCallback()
      const options = {
        ...this.#config,
        onChartChange: (chart: H | null) => {
          this.#handle = chart
          this.#emit("chart-change", chart)
        },
        onChartError: (error: unknown) => this.#emit("chart-error", error),
        onChartState: (state: unknown) => this.#emit("chart-state", state)
      }
      if (this.#owner) return this.#owner.update(options)
      // A synchronous error or state listener can remove or reconfigure the
      // element before attach returns. Keep only the surviving attachment.
      const config = this.#config
      const owner = attach(this, options)
      if (!this.isConnected || this.#owner || this.#config !== config) owner.destroy()
      else this.#owner = owner
    }
  }
  customElements.define(name, Element)
  return Element
}
