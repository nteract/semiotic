import type { ScatterCommand, ScatterDelta, ScatterDiagnostic, ScatterFrame, ScatterOwner, ScatterProject, ScatterReceipt, ScatterRequest, ScatterRuntime, ScatterScene } from "./types.js"
import { validRevision } from "./frame-policy.js"
import { checkPage, type SemanticScene } from "./core/semantic.js"
import { HostError } from "./core/errors.js"
import { compileWasm, encodeJson, readOutput, wasmPort, writeInput, type WasmPort } from "./core/loader.js"
export type * from "./types.js"
export type { ScatterInput } from "./input.js"
export { HostError } from "./core/errors.js"

const MAX_INPUT_BYTES = 4 * 1024 * 1024
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024

/** A refusal from the scatter engine or its loader. `code` is `diagnostic.error`. */
export class ScatterError extends HostError<ScatterDiagnostic> {
  constructor(diagnostic: ScatterDiagnostic, message?: string) {
    super(diagnostic, message)
    this.name = "ScatterError"
  }
}

/** Report a loader refusal under the scatter host's own error type. */
function scatter<T>(operation: () => T): T {
  try { return operation() } catch (error) {
    if (error instanceof HostError && !(error instanceof ScatterError)) throw new ScatterError(error.diagnostic, error.message)
    throw error
  }
}

interface Bindings extends WasmPort {
  scatter_semantics?(offset: number, limit: number): number
  scatter_hit?(revision: number, x: number, y: number): number
  scatter_project?: ScatterProject
  scatter_call(operation: number): number
  scatter_delta?(baseRevision: number): number
  scatter_chrome?(): number
  scatter_scene?(): number
}

function bindings(instance: WebAssembly.Instance): Bindings {
  const port = scatter(() => wasmPort(instance, { version: "scatter_abi_version", input: "scatter_input",
    outputPtr: "scatter_output_ptr", outputLen: "scatter_output_len" }, 1, ["scatter_call"]))
  // The exports object is frozen, so the engine's own functions are copied beside the port.
  return { ...(instance.exports as unknown as Bindings), ...port }
}

// JSON.stringify would silently turn nonfinite coordinates into missing data.
function encode(input: ScatterRequest | ScatterCommand): Uint8Array {
  return scatter(() => encodeJson(input, MAX_INPUT_BYTES))
}

function exchange<T>(api: Bindings, operation: number, input?: Uint8Array): T {
  if (input) scatter(() => writeInput(api, input))
  return receive<T>(api, api.scatter_call(operation))
}

function receive<T>(api: Bindings, status: number): T {
  const result = JSON.parse(scatter(() => readOutput(api, MAX_OUTPUT_BYTES)))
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
  let module: WebAssembly.Module
  try { module = await compileWasm(source, "scatterplot") } catch (error) {
    // A failed download keeps its message and status; every load failure is a `ScatterError`.
    if (error instanceof HostError) throw new ScatterError(error.diagnostic, error.message)
    throw error
  }
  return { module, createOwner: request => new WasmOwner(module, request) }
}
