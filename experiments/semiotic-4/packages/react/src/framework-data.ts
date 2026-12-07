// What the React, Vue and Angular adapters share for keeping a mounted chart
// across a re-render. Each adapter compiles its own byte-equal copy.

import { bindMount } from "./attachment.mjs"
import type { ChartAttachment, ChartFields, MountInputs } from "./framework-types.js"

export { valueKey } from "./request-key.js"

/** A chart's disposal rejects what was pending with an `AbortError`. Nobody is waiting for it. */
export function wasDisposed(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === "AbortError"
}

/** Bind the requested drawing surface for this mount, including while its WASM loads. */
export function bindRenderedMount<R extends { data?: unknown }, O extends ChartFields, H extends { dispose(): void }>(
  mount: (element: HTMLElement, request?: R, options?: O) => H | Promise<H>
): ChartAttachment<MountInputs<R, O>, H> {
  return (element, inputs, changed, failed) => bindMount(
    (surface, request?: R, options?: O) => mount(surface, request, { ...options, renderer: inputs.renderer } as O)
  )(element, inputs, changed, failed)
}

interface Replaceable {
  reset?(rows: unknown): unknown
  setData?(rows: unknown): unknown
}

/**
 * Replace a mounted chart's data in place, so its table, focus and tooltip
 * survive. Returns false when the chart has no way to do that; the adapter
 * then mounts it again. A refusal goes to `failed`.
 */
export function replaceData(chart: unknown, rows: unknown, failed: (error: unknown) => void): boolean {
  const handle = chart as Replaceable | null
  const replace = typeof handle?.reset === "function" ? handle.reset
    : typeof handle?.setData === "function" ? handle.setData : undefined
  if (!replace) return false
  try {
    void Promise.resolve(replace.call(handle, rows)).then(receipt => {
      // The scatterplot answers a refusal with a receipt instead of throwing.
      const refusal = (receipt as { error?: unknown } | null | undefined)?.error
      if (typeof refusal === "string") failed(Object.assign(new Error(refusal), { code: refusal, diagnostic: receipt }))
    }, error => { if (!wasDisposed(error)) failed(error) })
  } catch (error) {
    failed(error)
  }
  return true
}
