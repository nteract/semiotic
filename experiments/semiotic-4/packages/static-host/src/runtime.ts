import type { StaticFrame, StaticRequest, StaticWasmSource } from "./types.js"

interface Exports {
  memory: WebAssembly.Memory
  static_abi_version(): number
  static_input(length: number): number
  static_render(): number
  static_output_ptr(): number
  static_output_len(): number
}

const encoder = new TextEncoder()
const decoder = new TextDecoder("utf-8", { fatal: true })
let packagedModule: Promise<WebAssembly.Module> | undefined

async function compile(source: StaticWasmSource) {
  if (typeof WebAssembly === "undefined") throw new Error("WebAssembly is unavailable")
  if (source instanceof WebAssembly.Module) return source
  const response = await fetch(source)
  if (!response.ok) throw new Error("Could not load static chart WASM (HTTP " + response.status + ")")
  if (response.headers.get("content-type")?.split(";")[0].trim() === "application/wasm" && WebAssembly.compileStreaming) {
    return WebAssembly.compileStreaming(response)
  }
  return WebAssembly.compile(await response.arrayBuffer())
}

function defaultModule() {
  packagedModule ??= compile(new URL("./semiotic_static_wasm.wasm", import.meta.url)).catch(error => {
    packagedModule = undefined
    throw error
  })
  return packagedModule
}

/** Return a synchronous renderer backed by a private instance of the static WASM engine. */
export async function loadStaticRenderer(source?: StaticWasmSource): Promise<(request: StaticRequest) => StaticFrame> {
  const module = await (source === undefined ? defaultModule() : compile(source))
  const api = new WebAssembly.Instance(module).exports as unknown as Exports
  if (!(api.memory instanceof WebAssembly.Memory) || typeof api.static_abi_version !== "function" || api.static_abi_version() !== 1 ||
      [api.static_input, api.static_render, api.static_output_ptr, api.static_output_len].some(fn => typeof fn !== "function")) {
    throw new Error("Incompatible static chart WASM")
  }
  return request => {
    const json = JSON.stringify(request, (_key, value: unknown) => {
      if ((typeof value === "number" && !Number.isFinite(value)) || ["undefined", "function", "symbol", "bigint"].includes(typeof value)) {
        throw new Error("Static chart requests require finite JSON values")
      }
      return value
    })
    const input = encoder.encode(json)
    const offset = api.static_input(input.length) >>> 0
    if (!offset || offset + input.length > api.memory.buffer.byteLength) throw new Error("Static chart request exceeds the input limit")
    new Uint8Array(api.memory.buffer, offset, input.length).set(input)
    const status = api.static_render()
    const start = api.static_output_ptr() >>> 0
    const length = api.static_output_len() >>> 0
    if (!length || start + length > api.memory.buffer.byteLength) throw new Error("Invalid static chart WASM response")
    const result = JSON.parse(decoder.decode(new Uint8Array(api.memory.buffer, start, length)))
    if (status !== 0) throw new Error(result.error ?? "Static chart rendering failed")
    return result as StaticFrame
  }
}
