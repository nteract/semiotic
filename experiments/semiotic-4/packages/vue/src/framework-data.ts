// What the React, Vue and Angular adapters share for keeping a mounted chart
// across a re-render. Each adapter compiles its own byte-equal copy.

/**
 * A key that is equal for two requests that say the same thing. Requests and
 * animation specs are JSON, so a framework that builds a new object on every
 * render still mounts one chart. A value JSON cannot write keeps its identity.
 */
export function valueKey(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value
  try {
    return JSON.stringify(value) ?? value
  } catch {
    return value
  }
}

/** A chart's disposal rejects what was pending with an `AbortError`. Nobody is waiting for it. */
export function wasDisposed(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === "AbortError"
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
