/** Instantiate the same measurement-only Rust solver used by the native CLI. */
export async function createAxisSolver(source) {
  const module = source instanceof WebAssembly.Module ? source : await WebAssembly.compile(source)
  const api = new WebAssembly.Instance(module).exports
  if (!(api.memory instanceof WebAssembly.Memory) || api.static_abi_version?.() !== 1 ||
      [api.axis_input, api.axis_solve, api.static_output_ptr, api.static_output_len].some(fn => typeof fn !== "function")) {
    throw new Error("Incompatible axis label WASM")
  }
  const encoder = new TextEncoder()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  return request => {
    const bytes = encoder.encode(JSON.stringify(request, (_key, value) => {
      if (typeof value === "number" && !Number.isSafeInteger(value) ||
          ["undefined", "function", "symbol", "bigint"].includes(typeof value)) {
        throw new TypeError("Axis measurements require integer JSON values")
      }
      return value
    }))
    const ptr = api.axis_input(bytes.length) >>> 0
    if (!ptr || ptr + bytes.length > api.memory.buffer.byteLength) throw new RangeError("Axis request exceeds the input limit")
    new Uint8Array(api.memory.buffer, ptr, bytes.length).set(bytes)
    const status = api.axis_solve()
    const start = api.static_output_ptr() >>> 0
    const length = api.static_output_len() >>> 0
    if (!length || start + length > api.memory.buffer.byteLength) throw new Error("Invalid axis solver response")
    const result = JSON.parse(decoder.decode(new Uint8Array(api.memory.buffer, start, length)))
    if (status !== 0) throw Object.assign(new Error(result.error), { code: result.error })
    return result
  }
}
