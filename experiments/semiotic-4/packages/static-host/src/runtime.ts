import type { SemanticFrameReport, StaticFrame, StaticRequest, StaticRow, StaticWasmSource } from "./types.js"
import type { AnnotationSolve } from "./annotation-layer.js"

interface Exports {
  memory: WebAssembly.Memory
  static_abi_version(): number
  static_input(length: number): number
  static_open?(): number
  static_push?(): number
  static_place_annotations?(): number
  static_semantic_frames?(): number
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

async function loadInstance(source?: StaticWasmSource) {
  const module = await (source === undefined ? defaultModule() : compile(source))
  const api = new WebAssembly.Instance(module).exports as unknown as Exports
  if (!(api.memory instanceof WebAssembly.Memory) || typeof api.static_abi_version !== "function" || api.static_abi_version() !== 1 ||
      [api.static_input, api.static_render, api.static_output_ptr, api.static_output_len].some(fn => typeof fn !== "function")) {
    throw new Error("Incompatible static chart WASM")
  }
  function invoke(request: unknown, operation: () => number) {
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
    return read(operation())
  }
  function read(status: number) {
    const start = api.static_output_ptr() >>> 0
    const length = api.static_output_len() >>> 0
    if (!length || start + length > api.memory.buffer.byteLength) throw new Error("Invalid static chart WASM response")
    const result = decoder.decode(new Uint8Array(api.memory.buffer, start, length))
    if (status !== 0) throw new Error(JSON.parse(result).error ?? "Static chart rendering failed")
    return result
  }
  const placeAnnotations: AnnotationSolve = request => {
    if (!api.static_place_annotations) throw new Error("This chart engine does not support annotation placement")
    return JSON.parse(invoke(request, api.static_place_annotations)).placements
  }
  return { api, invoke, read, placeAnnotations }
}

export async function loadAnnotationSolver(source?: StaticWasmSource): Promise<AnnotationSolve> {
  return (await loadInstance(source)).placeAnnotations
}

/** A stateless renderer for server frames and existing callers. */
export async function loadStaticRenderer(source?: StaticWasmSource) {
  const { api, invoke } = await loadInstance(source)
  return (request: StaticRequest) => JSON.parse(invoke(request, api.static_render)) as StaticFrame
}

/** Each mounted chart owns an independent retained Rust dataset. */
export async function loadRowFeed(source?: StaticWasmSource) {
  const { api, invoke, read, placeAnnotations } = await loadInstance(source)
  let last: string
  return {
    placeAnnotations,
    open(request: StaticRequest) {
      last = invoke(request, api.static_open ?? api.static_render)
      return JSON.parse(last) as StaticFrame
    },
    push(rows: StaticRow[]) {
      if (rows.length > 0) {
        if (!api.static_push) throw new Error("This chart engine does not support push updates")
        last = invoke(rows, api.static_push)
      }
      return JSON.parse(last) as StaticFrame
    },
    lineCommand(op: "flush" | "clear") {
      if (!api.static_push) throw new Error("This chart engine does not support line ingestion")
      last = invoke({ op }, api.static_push)
      return JSON.parse(last) as StaticFrame
    },
    semanticFrames(): SemanticFrameReport {
      if (!api.static_semantic_frames) throw new Error("This chart engine does not support semantic frames")
      return JSON.parse(read(api.static_semantic_frames())) as SemanticFrameReport
    }
  }
}
