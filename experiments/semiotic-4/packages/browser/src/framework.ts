import { mountScatter, type MountedScatter } from "./host.js"
import { loadScatterRuntime, type ScatterRequest, type ScatterRuntime } from "./runtime.js"
import { mountWorkerScatter, type WorkerScatter } from "./worker.js"

/** Props shared by the framework adapters. Replacing an input starts a new chart owner. */
export interface ScatterplotInputs {
  request: ScatterRequest
  runtime?: ScatterRuntime
  source?: string | URL | WebAssembly.Module
  execution?: "main" | "worker"
  renderer?: "svg" | "canvas"
  autoResize?: boolean
}

export type FrameworkScatter = MountedScatter | WorkerScatter

/** Called from a framework's client-side mount/update hook. Cleanup can precede WASM loading. */
export function attachScatterplot(
  element: HTMLElement,
  inputs: ScatterplotInputs,
  changed: (owner: FrameworkScatter | null) => void,
  failed: (error: unknown) => void
): () => void {
  let active = true
  let published = false
  let chart: FrameworkScatter | undefined
  const options = { renderer: inputs.renderer, autoResize: inputs.autoResize }
  const status = element.ownerDocument.createElement("p")
  status.setAttribute("role", "status")
  status.textContent = "Loading scatterplot…"
  element.append(status)

  async function start() {
    try {
      if (inputs.execution === "worker") {
        const worker = mountWorkerScatter(element, inputs.request, { ...options, source: inputs.source })
        chart = worker
        await worker.ready
      } else {
        const runtime = inputs.runtime ?? await loadScatterRuntime(inputs.source)
        if (!active) return
        chart = mountScatter(element, runtime, inputs.request, options)
      }
    } catch (error) {
      chart?.dispose()
      chart = undefined
      if (active) {
        status.setAttribute("role", "alert")
        status.textContent = error instanceof Error ? error.message : String(error)
        failed(error)
      }
      return
    }
    if (active) {
      status.remove()
      published = true
      changed(chart)
    }
  }
  void start()
  return () => {
    active = false
    status.remove()
    chart?.dispose()
    chart = undefined
    if (published) changed(null)
    published = false
  }
}
