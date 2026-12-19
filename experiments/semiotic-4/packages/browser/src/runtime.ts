import type { ScatterCommand, ScatterDelta, ScatterDiagnostic, ScatterFrame, ScatterOwner, ScatterProject, ScatterReceipt, ScatterRequest, ScatterRuntime, ScatterScene } from "./types.js"
import { validRevision } from "./frame-policy.js"
import { checkPage, type SemanticScene } from "./core/semantic.js"
import { HostError } from "./core/errors.js"
import { compileWasm, encodeJson, engineFault, readOutput, wasmPort, writeInput, type WasmPort } from "./core/loader.js"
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
  const text = scatter(() => readOutput(api, MAX_OUTPUT_BYTES))
  let result: unknown
  // A reply that is not JSON did not come from an engine this host speaks to.
  try { result = JSON.parse(text) } catch { throw new ScatterError({ error: "incompatibleWasm" }) }
  if (status === 1) throw new ScatterError(result as ScatterDiagnostic)
  if (status !== 0) throw new ScatterError({ error: "incompatibleWasm" })
  return result as T
}

/**
 * A trap, such as a panic or an exhausted memory, stops the engine inside a
 * call. Its state stays borrowed, so every later call would trap again.
 */
function stopped(error: unknown): ScatterError | undefined {
  const fault = engineFault(error, "scatterplot")
  return fault && new ScatterError({ error: "engineFault" }, fault.message)
}

// The projection is a pure function, so one instance serves every chart that shares a compiled module.
const projectors = new WeakMap<WebAssembly.Module, ScatterProject | undefined>()

/** Workers share their compiled module so moved points use the same Rust projection in the DOM thread. */
export function scatterProjector(module: WebAssembly.Module) {
  if (projectors.has(module)) return projectors.get(module)
  let project = bindings(new WebAssembly.Instance(module)).scatter_project
  if (!project) {
    projectors.set(module, undefined)
    return undefined
  }
  let fault: ScatterError | undefined
  const guarded: ScatterProject = (value, from, to, pixels) => {
    if (fault) throw fault
    try { return project!(value, from, to, pixels) } catch (error) {
      fault = stopped(error)
      if (!fault) throw error
      project = undefined
      projectors.delete(module)
      throw fault
    }
  }
  projectors.set(module, guarded)
  return guarded
}

class WasmOwner implements ScatterOwner {
  project?: ScatterProject
  semanticScene?: (offset?: number, limit?: number) => SemanticScene
  #api: Bindings | undefined
  #fault: ScatterError | undefined

  constructor(module: WebAssembly.Module, request: ScatterRequest) {
    const api = bindings(new WebAssembly.Instance(module))
    const input = encode(request)
    try { exchange(api, 1, input) } catch (error) { throw stopped(error) ?? error }
    this.#api = api
    if (api.scatter_semantics) this.semanticScene = (offset = 0, limit = 100) => {
      checkPage(offset, limit)
      return this.#call(current => receive<SemanticScene>(current, current.scatter_semantics!(offset, limit)))
    }
    if (api.scatter_project) this.project = (value, from, to, pixels) =>
      this.#call(current => current.scatter_project!(value, from, to, pixels))
  }

  #active(): Bindings {
    if (this.#fault) throw this.#fault
    if (!this.#api) throw new DOMException("The scatterplot owner was disposed", "InvalidStateError")
    return this.#api
  }

  /**
   * Run one engine call. A refusal leaves the engine as it was. A trap does
   * not, so the instance and its memory are released and the owner reports
   * `engineFault` from then on.
   */
  #call<T>(operation: (api: Bindings) => T): T {
    const api = this.#active()
    try { return operation(api) } catch (error) {
      const fault = stopped(error)
      if (!fault) throw error
      this.dispose()
      this.#fault = fault
      throw fault
    }
  }

  hit(revision: number, x: number, y: number) {
    this.#active()
    if (!validRevision(revision)) return undefined
    const result = this.#call(api => api.scatter_hit?.(revision, x, y))
    return result === -2 ? undefined : result === -1 ? null : result
  }

  dispatch(command: ScatterCommand): ScatterReceipt {
    this.#active()
    try {
      const input = encode(command)
      return this.#call(api => exchange<ScatterReceipt>(api, 2, input))
    } catch (err) {
      // A refusal is a receipt. A stopped engine is not one: nothing was decided.
      if (err instanceof ScatterError && err !== this.#fault) return err.diagnostic
      throw err
    }
  }

  delta(baseRevision: number): ScatterDelta | null {
    return this.#call(api => api.scatter_delta ? receive<ScatterDelta | null>(api, api.scatter_delta(baseRevision)) : null)
  }

  chrome(): string {
    const svg = this.#call(api => api.scatter_chrome ? receive<{ svg: string }>(api, api.scatter_chrome()).svg : undefined)
    return svg ?? this.frame().svg
  }

  frame(): ScatterFrame {
    return this.#call(api => exchange<ScatterFrame>(api, 3))
  }

  scene(): ScatterScene {
    const scene = this.#call(api => api.scatter_scene ? receive<ScatterScene>(api, api.scatter_scene()) : undefined)
    return scene ?? this.frame().scene
  }

  /** Let go of the instance. Its linear memory is reclaimed with it; nothing is shared with another chart. */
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
