import type { ScatterCommand, ScatterDelta, ScatterDiagnostic, ScatterFrame, ScatterOwner, ScatterProject, ScatterReceipt, ScatterRequest, ScatterRuntime, ScatterScene } from "./types.js"
import { validRevision } from "./frame-policy.js"
import { checkPage, type SemanticScene } from "./semantic.js"
export type * from "./types.js"
export type { ScatterInput } from "./input.js"

const MAX_INPUT_BYTES = 4 * 1024 * 1024
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024
const encoder = new TextEncoder()
const decoder = new TextDecoder("utf-8", { fatal: true })

export class ScatterError extends Error {
  readonly diagnostic: ScatterDiagnostic
  constructor(diagnostic: ScatterDiagnostic) {
    super(diagnostic.error)
    this.name = "ScatterError"
    this.diagnostic = diagnostic
  }
}

interface Bindings {
  memory: WebAssembly.Memory
  scatter_semantics?(offset: number, limit: number): number
  scatter_hit?(revision: number, x: number, y: number): number
  scatter_project?: ScatterProject
  scatter_abi_version(): number
  scatter_input(bytes: number): number
  scatter_call(operation: number): number
  scatter_delta?(baseRevision: number): number
  scatter_chrome?(): number
  scatter_scene?(): number
  scatter_output_ptr(): number
  scatter_output_len(): number
}

function bindings(instance: WebAssembly.Instance): Bindings {
  const api = instance.exports
  if (!(api.memory instanceof WebAssembly.Memory) ||
      ["scatter_abi_version", "scatter_input", "scatter_call", "scatter_output_ptr", "scatter_output_len"]
        .some(name => typeof api[name] !== "function")) throw new ScatterError({ error: "incompatibleWasm" })
  const bound = api as unknown as Bindings
  if (bound.scatter_abi_version() !== 1) throw new ScatterError({ error: "incompatibleWasm" })
  return bound
}

// JSON.stringify would silently turn nonfinite coordinates into missing data.
function encode(input: ScatterRequest | ScatterCommand): Uint8Array {
  let json: string
  try {
    json = JSON.stringify(input, (_key, value: unknown) => {
      if ((typeof value === "number" && !Number.isFinite(value)) ||
          ["undefined", "function", "symbol", "bigint"].includes(typeof value)) {
        throw new Error("Expected a JSON value")
      }
      return value
    })
  } catch {
    throw new ScatterError({ error: "invalidInput" })
  }
  if (json.length > MAX_INPUT_BYTES) throw new ScatterError({ error: "inputTooLarge" })
  const bytes = encoder.encode(json)
  if (bytes.length > MAX_INPUT_BYTES) throw new ScatterError({ error: "inputTooLarge" })
  return bytes
}

function exchange<T>(api: Bindings, operation: number, input?: Uint8Array): T {
  if (input) {
    const offset = api.scatter_input(input.length) >>> 0
    if (!offset) throw new ScatterError({ error: "inputTooLarge" })
    new Uint8Array(api.memory.buffer, offset, input.length).set(input)
  }
  return receive<T>(api, api.scatter_call(operation))
}

function receive<T>(api: Bindings, status: number): T {
  // Rust can grow memory on any call. Both views belong to this exchange only.
  const offset = api.scatter_output_ptr() >>> 0
  const length = api.scatter_output_len() >>> 0
  if (length > MAX_OUTPUT_BYTES || offset + length > api.memory.buffer.byteLength) {
    throw new ScatterError({ error: "incompatibleWasm" })
  }
  const result = JSON.parse(decoder.decode(new Uint8Array(api.memory.buffer, offset, length)))
  if (status === 1) throw new ScatterError(result)
  if (status !== 0) throw new ScatterError({ error: "incompatibleWasm" })
  return result as T
}

/** Workers share their compiled module so moved points use the same Rust projection in the DOM thread. */
export function scatterProjector(module: WebAssembly.Module) {
  return bindings(new WebAssembly.Instance(module)).scatter_project
}

class WasmOwner implements ScatterOwner {
  project?: ScatterProject
  semanticScene?: (offset?: number, limit?: number) => SemanticScene
  #api: Bindings | undefined

  constructor(module: WebAssembly.Module, request: ScatterRequest) {
    const api = bindings(new WebAssembly.Instance(module))
    exchange(api, 1, encode(request))
    this.#api = api
    if (api.scatter_semantics) this.semanticScene = (offset = 0, limit = 100) => {
      checkPage(offset, limit)
      const current = this.#active()
      return receive<SemanticScene>(current, current.scatter_semantics!(offset, limit))
    }
    this.project = api.scatter_project
  }

  #active(): Bindings {
    if (!this.#api) throw new DOMException("The scatterplot owner was disposed", "InvalidStateError")
    return this.#api
  }

  hit(revision: number, x: number, y: number) {
    const api = this.#active()
    if (!validRevision(revision)) return undefined
    const result = api.scatter_hit?.(revision, x, y)
    return result === -2 ? undefined : result === -1 ? null : result
  }

  dispatch(command: ScatterCommand): ScatterReceipt {
    this.#active()
    try {
      const input = encode(command)
      return exchange<ScatterReceipt>(this.#active(), 2, input)
    } catch (err) {
      if (err instanceof ScatterError) return err.diagnostic
      throw err
    }
  }

  delta(baseRevision: number): ScatterDelta | null {
    const api = this.#active()
    return api.scatter_delta ? receive<ScatterDelta | null>(api, api.scatter_delta(baseRevision)) : null
  }

  chrome(): string {
    const api = this.#active()
    return api.scatter_chrome ? receive<{ svg: string }>(api, api.scatter_chrome()).svg : this.frame().svg
  }

  frame(): ScatterFrame {
    return exchange<ScatterFrame>(this.#active(), 3)
  }

  scene(): ScatterScene {
    const api = this.#active()
    return api.scatter_scene ? receive<ScatterScene>(api, api.scatter_scene()) : this.frame().scene
  }

  dispose(): void {
    this.#api = undefined
    this.project = undefined
  }
}

/** Compile once, then synchronously create isolated instances for mounted charts. */
export async function loadScatterRuntime(
  source: URL | string | WebAssembly.Module = new URL("./semiotic_scatter_wasm.wasm", import.meta.url)
): Promise<ScatterRuntime & { readonly module: WebAssembly.Module }> {
  if (typeof WebAssembly === "undefined") throw new ScatterError({ error: "wasmUnavailable" })
  let module: WebAssembly.Module
  if (source instanceof WebAssembly.Module) module = source
  else {
    const response = await fetch(source)
    if (!response.ok) throw new Error(`Could not load scatterplot WASM (HTTP ${response.status})`)
    const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()
    module = mime === "application/wasm" && typeof WebAssembly.compileStreaming === "function"
      ? await WebAssembly.compileStreaming(response)
      : await WebAssembly.compile(await response.arrayBuffer())
  }
  return { module, createOwner: request => new WasmOwner(module, request) }
}
