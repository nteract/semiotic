// A compiled module is shared. Each chart owns its own Rust state and WASM memory.
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const modules = new Map()

export function encode(value) {
  return encoder.encode(JSON.stringify(value, (key, item) => {
    if (typeof item === "number" && !Number.isFinite(item))
      throw new TypeError("Chart data must contain finite numbers")
    if (["undefined", "function", "symbol", "bigint"].includes(typeof item)) throw new TypeError("Expected JSON chart data")
    return item
  }))
}

export async function compileEngine(source) {
  if (source instanceof WebAssembly.Module) return source
  if (source instanceof ArrayBuffer || ArrayBuffer.isView(source))
    return WebAssembly.compile(source)
  const url = String(source)
  if (!modules.has(url)) {
    modules.set(url, (async () => {
      const response = await fetch(url)
      if (!response.ok) throw Error(`Unable to load layout engine (${response.status})`)
      if (response.headers.get("content-type")?.split(";")[0].trim() === "application/wasm" && WebAssembly.compileStreaming)
        return WebAssembly.compileStreaming(response)
      return WebAssembly.compile(await response.arrayBuffer())
    })().catch(error => {
      modules.delete(url)
      throw error
    }))
  }
  return modules.get(url)
}

/**
 * Guard every call into one engine instance. A refusal passes through and
 * leaves the engine as it was. A trap, such as a panic, an overflow or an
 * exhausted memory, leaves Rust state borrowed or half applied: it is
 * reported with the code `engineFault`, `release` lets go of the instance,
 * and each later call reports the same fault without entering the engine.
 * This file is shipped as a copy, so it states the rule the host core's
 * loader states and imports nothing. `fault` builds the error a caller sees.
 */
export function guardEngine(what, release = () => {},
    fault = message => Object.assign(Error(message), { code: "engineFault", diagnostic: { error: "engineFault" } })) {
  let stopped
  return operation => {
    if (stopped) throw stopped
    try { return operation() } catch (error) {
      if (!(error instanceof WebAssembly.RuntimeError)) throw error
      stopped = fault("The " + what + " engine stopped and cannot continue: " + error.message)
      release()
      throw stopped
    }
  }
}

export async function loadEngine(source) {
  const module = await compileEngine(source)
  let runtime = (await WebAssembly.instantiate(module)).exports
  const guard = guardEngine("chart", () => { runtime = null })
  return {
    enableMotionRoutes() {
      guard(() => {
        if (!runtime) throw Error("Chart is disposed")
        if (typeof runtime.feed_enable_motion_routes !== "function") throw Error("Network WASM lacks motion routes")
        runtime.feed_enable_motion_routes()
      })
    },
    call(operation, bytes) {
      return guard(() => {
        if (!runtime) throw Error("Chart is disposed")
        if (bytes) {
          const ptr = runtime.feed_input(bytes.length)
          if (!ptr) throw RangeError("Input exceeds the chart limit")
          new Uint8Array(runtime.memory.buffer, ptr, bytes.length).set(bytes)
        }
        const status = runtime[operation]()
        const output = decoder.decode(new Uint8Array(runtime.memory.buffer, runtime.feed_output_ptr(), runtime.feed_output_len()))
        if (status !== 0) throw Error(JSON.parse(output).error)
        return output
      })
    },
    dispose() { runtime = null }
  }
}
