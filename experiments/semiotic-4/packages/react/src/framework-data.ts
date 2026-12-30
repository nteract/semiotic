// What the React, Vue and Angular adapters share for keeping a mounted chart
// across a re-render. Each adapter compiles its own byte-equal copy.

import { bindMount } from "./attachment.mjs"
import type { ChartAttachment, ChartFields, ChartObserver, ChartState, MountInputs } from "./framework-types.js"

export { valueKey } from "./request-key.js"

/**
 * A framework render replaces the request, while update merges a patch.
 * Remember the keys from this mount, including across pending or rejected
 * requests. The last request sent may have left the prior one on screen.
 */
export function replacing<R extends object>(keys: Set<string>, next: R): R {
  for (const key of Object.keys(next)) keys.add(key)
  return { ...Object.fromEntries(Array.from(keys, key => [key, undefined])), ...next }
}

/** A chart's disposal rejects what was pending with an `AbortError`. Nobody is waiting for it. */
export function wasDisposed(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === "AbortError"
}

// The attachment hands a mount its owner's source and its animation. What
// else a mount is told travels beside them.
const beside = ["renderer", "viewSource", "tooltip", "format", "nodeLabel", "onChange", "annotations"] as const

/** Bind the requested drawing surface for this mount, including while its WASM loads. */
export function bindRenderedMount<R extends { data?: unknown }, O extends ChartFields, H extends { dispose(): void }>(
  mount: (element: HTMLElement, request?: R, options?: O) => H | Promise<H>
): ChartAttachment<MountInputs<R, O>, H> {
  return (element, inputs, changed, failed) => {
    const told: Record<string, unknown> = {}
    for (const name of beside) if (inputs[name] !== undefined) told[name] = inputs[name]
    return bindMount((surface, request?: R, options?: O) => mount(surface, request, { ...options, ...told } as O))(element, inputs, changed, failed)
  }
}

type Words = Record<string, unknown>
// Only a function is replaced: `tooltip: false` and an absent option stay as the adapter gave them.
type Live<F> = Partial<Pick<F, Extract<keyof F, "tooltip" | "format" | "nodeLabel">>> & ChartObserver

/**
 * The part of a chart's options it is mounted with. A different shape mounts
 * the chart again. A new function in the same place does not, because the
 * mounted chart calls whichever function is current.
 */
export function optionShape(fields: ChartFields): string {
  const { tooltip, format, nodeLabel } = fields
  const worded = format !== null && typeof format === "object"
    ? Object.keys(format).filter(key => typeof (format as Words)[key] === "function").sort().join(",")
    : format === undefined ? "" : "refused"
  return (tooltip === undefined ? "" : tooltip === false ? "off" : typeof tooltip === "function" ? "worded" : "refused") + "|" + worded + "|" + typeof nodeLabel
}

/**
 * The options a mounted chart keeps calling. Each calls whichever function
 * `read` holds when the chart asks, so a function written inline in a render
 * never mounts the chart again. Spread it over the inputs a chart is attached with.
 */
export function liveOptions<F extends ChartFields>(read: () => F, changed: (state: ChartState) => void): Live<F> {
  const { tooltip, format, nodeLabel } = read()
  const options: ChartFields & ChartObserver = { onChange: changed }
  if (typeof tooltip === "function") options.tooltip = (reading: { text: string }) => {
    const word = read().tooltip
    return typeof word === "function" ? word(reading) : reading.text
  }
  if (typeof nodeLabel === "function") options.nodeLabel = (node: { id: string; label?: string }) => {
    const name = read().nodeLabel
    return typeof name === "function" ? name(node) : node.label ?? node.id
  }
  if (format !== null && typeof format === "object") {
    const live: Words = {}
    for (const [key, value] of Object.entries(format)) live[key] = typeof value !== "function" ? value : (coordinate: number | string) => {
      const word = (read().format as Words | null | undefined)?.[key]
      return typeof word === "function" ? word(coordinate) : String(coordinate)
    }
    options.format = live
  }
  return options as Live<F>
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
