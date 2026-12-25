import type { AnimationSource, AnimationSpec } from "@semiotic-experiment/host-core/animation.js"
import { mountScatter, type MountedScatter, type ScatterMountOptions } from "./host.js"
import { loadScatterRuntime, ScatterError, type InputRow, type ScatterInput, type ScatterRuntime } from "./runtime.js"
import { mountWorkerScatter, type WorkerScatter } from "./worker.js"

/** Props shared by the framework adapters. Data updates reuse the owner while chart configuration is stable. */
export interface ScatterplotInputs {
  request: ScatterInput
  data?: InputRow[]
  runtime?: ScatterRuntime
  source?: string | URL | WebAssembly.Module
  execution?: "main" | "worker"
  renderer?: ScatterMountOptions["renderer"]
  annotations?: ScatterMountOptions["annotations"]
  /** `false` shows no tooltip. A function words it; what it returns is shown as text. */
  tooltip?: ScatterMountOptions["tooltip"]
  /** Called with `state()` after the hovered, focused or selected point, or the data, changed. */
  onChange?: ScatterMountOptions["onChange"]
  autoResize?: boolean
  animation?: AnimationSpec
  animationSource?: AnimationSource
}

export interface ScatterplotAttachment {
  (): void
  setData(data?: InputRow[]): void
  setAnimation(spec?: AnimationSpec, source?: AnimationSource): void
}

export type FrameworkScatter = MountedScatter | WorkerScatter

/** Called from a framework's client-side mount/update hook. Cleanup can precede WASM loading. */
export function attachScatterplot(
  element: HTMLElement,
  inputs: ScatterplotInputs,
  changed: (owner: FrameworkScatter | null) => void,
  failed: (error: unknown) => void
): ScatterplotAttachment {
  let latest = inputs.data
  let applied = latest
  let active = true
  let published = false
  let chart: FrameworkScatter | undefined
  let animation = inputs.animation
  let animationSource = inputs.animationSource
  function options() {
    return { renderer: inputs.renderer, autoResize: inputs.autoResize, annotations: inputs.annotations, tooltip: inputs.tooltip,
      onChange: inputs.onChange, animation, animationSource }
  }
  function setAnimation(spec?: AnimationSpec, source?: AnimationSource) {
    animation = spec
    animationSource = source
    chart?.setAnimation(spec, source)
  }
  const status = element.ownerDocument.createElement("p")
  status.setAttribute("role", "status")
  status.textContent = "Loading scatterplot…"
  element.append(status)

  function initial() {
    applied = latest
    if (latest === undefined) return inputs.request
    if ("commands" in inputs.request || "data" in inputs.request) throw new ScatterError({ error: "invalidInput" })
    return { ...inputs.request, data: latest }
  }

  function setData(data?: InputRow[]) {
    latest = data
    if (!chart || !published || data === applied) return
    applied = data
    if (data === undefined) return
    void Promise.resolve(chart.setData(data)).then(receipt => {
      if ("error" in receipt) throw new ScatterError(receipt)
    }).catch(error => { if (active) failed(error) })
  }

  async function start() {
    try {
      let mounted: FrameworkScatter
      if (inputs.execution === "worker") {
        mounted = mountWorkerScatter(element, initial(), { ...options(), source: inputs.source })
      } else {
        const runtime = inputs.runtime ?? await loadScatterRuntime(inputs.source)
        if (!active) return
        mounted = mountScatter(element, runtime, initial(), options())
      }
      if (!active) { mounted.dispose(); return }
      chart = mounted
      if ("ready" in mounted) await mounted.ready
    } catch (error) {
      if (!active) return
      try { disposeChart() } catch (cleanupError) {
        error = new AggregateError([error, cleanupError], "Scatterplot startup and cleanup failed")
      }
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
      setData(latest)
      changed(chart)
    }
  }
  void start()
  function disposeChart() {
    const mounted = chart
    chart = undefined
    mounted?.dispose()
  }
  function detach() {
    if (!active) return
    active = false
    const notify = published
    published = false
    status.remove()
    try { disposeChart() } finally { if (notify) changed(null) }
  }
  return Object.assign(detach, { setData, setAnimation })
}
