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

export async function loadEngine(source) {
  const module = await compileEngine(source)
  let runtime = (await WebAssembly.instantiate(module)).exports
  return {
    enableMotionRoutes() {
      if (typeof runtime.feed_enable_motion_routes !== "function") throw Error("Network WASM lacks motion routes")
      runtime.feed_enable_motion_routes()
    },
    call(operation, bytes) {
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
    },
    dispose() { runtime = null }
  }
}
