import type { ScatterCommand, ScatterDelta, ScatterDiagnostic, ScatterFrame, ScatterOwner, ScatterProject, ScatterReceipt, ScatterRequest, ScatterRuntime, ScatterScene } from "./types.js"
import { validRevision } from "./frame-policy.js"
import { checkPage, type SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import { HostError } from "@semiotic-experiment/host-core/core/errors.js"
import { compileWasm, encodeJson, packagedModule, readOutput, seatEngine, wasmPort, writeInput, type EngineSeat, type WasmPort } from "@semiotic-experiment/host-core/core/loader.js"
export type * from "./types.js"
export type { ScatterInput } from "./input.js"
export { HostError } from "@semiotic-experiment/host-core/core/errors.js"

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

/** Every operation on one chart's owner takes that chart's handle first. The projection keeps nothing. */
interface Bindings extends WasmPort {
  scatter_semantics?(handle: number, offset: number, limit: number): number
  scatter_hit?(handle: number, revision: number, x: number, y: number): number
  scatter_project?: ScatterProject
  scatter_call(handle: number, operation: number): number
  scatter_delta?(handle: number, baseRevision: number): number
  scatter_chrome?(handle: number): number
  scatter_scene?(handle: number): number
}

// An instance's exports and byte port, read once.
const bound = new WeakMap<WebAssembly.Instance, Bindings>()
function bindings(instance: WebAssembly.Instance): Bindings {
  let api = bound.get(instance)
  if (!api) {
    const port = scatter(() => wasmPort(instance, { version: "scatter_abi_version", input: "scatter_input",
      outputPtr: "scatter_output_ptr", outputLen: "scatter_output_len" }, 2, ["scatter_call"]))
    // The exports object is frozen, so the engine's own functions are copied beside the port.
    bound.set(instance, api = { ...(instance.exports as unknown as Bindings), ...port })
  }
  return api
}

// JSON.stringify would silently turn nonfinite coordinates into missing data.
function encode(input: ScatterRequest | ScatterCommand): Uint8Array {
  return scatter(() => encodeJson(input, MAX_INPUT_BYTES))
}

function exchange<T>(api: Bindings, handle: number, operation: number, input?: Uint8Array): T {
  if (input) scatter(() => writeInput(api, input))
  return receive<T>(api, api.scatter_call(handle, operation))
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

// The projection is a pure function. It runs in the instance every chart of the module shares and keeps nothing there.
const projectors = new WeakMap<WebAssembly.Module, ScatterProject | undefined>()

/** Workers share their compiled module so moved points use the same Rust projection in the DOM thread. */
export function scatterProjector(module: WebAssembly.Module) {
  if (projectors.has(module)) return projectors.get(module)
  const seat = seatEngine(module, "scatterplot")
  if (!seat.enter(instance => bindings(instance).scatter_project)) {
    projectors.set(module, undefined)
    return undefined
  }
  const guarded: ScatterProject = (value, from, to, pixels) => scatter(() => {
    try { return seat.enter(instance => bindings(instance).scatter_project!(value, from, to, pixels)) } catch (error) {
      // A projection that stopped the engine reports that from then on. The next chart is given another.
      if (error instanceof HostError && error.code === "engineFault") projectors.delete(module)
      throw error
    }
  })
  projectors.set(module, guarded)
  return guarded
}

/**
 * One scatterplot's owner, at its own handle in the instance every
 * scatterplot of the module shares. Its rows, revision counter and
 * source-ID dictionary are its own.
 */
class WasmOwner implements ScatterOwner {
  project?: ScatterProject
  semanticScene?: (offset?: number, limit?: number) => SemanticScene
  #seat: EngineSeat

  constructor(module: WebAssembly.Module, request: ScatterRequest) {
    const seat = this.#seat = scatter(() => seatEngine(module, "scatterplot", { lane: "scatter_close" }))
    try {
      const input = encode(request)
      const api = this.#call((current, handle) => { exchange(current, handle, 1, input); return current })
      if (api.scatter_semantics) this.semanticScene = (offset = 0, limit = 100) => {
        checkPage(offset, limit)
        return this.#call((current, handle) => receive<SemanticScene>(current, current.scatter_semantics!(handle, offset, limit)))
      }
      if (api.scatter_project) this.project = (value, from, to, pixels) =>
        this.#call(current => current.scatter_project!(value, from, to, pixels))
    } catch (error) {
      // A request the engine refused opened nothing, so its place is given back.
      seat.leave()
      throw error
    }
    seat.follow(this)
  }

  /**
   * Run one engine call. A refusal leaves the engine as it was. A trap does
   * not: the instance is never entered again, and the owner reports
   * `engineFault` from then on, as does every scatterplot that shared it.
   */
  #call<T>(operation: (api: Bindings, handle: number) => T): T {
    return scatter(() => this.#seat.enter((instance, handle) => operation(bindings(instance), handle)))
  }

  hit(revision: number, x: number, y: number) {
    // A disposed or stopped owner says so before the revision is read.
    this.#call(() => undefined)
    if (!validRevision(revision)) return undefined
    const result = this.#call((api, handle) => api.scatter_hit?.(handle, revision, x, y))
    return result === -2 ? undefined : result === -1 ? null : result
  }

  dispatch(command: ScatterCommand): ScatterReceipt {
    this.#call(() => undefined)
    try {
      const input = encode(command)
      return this.#call((api, handle) => exchange<ScatterReceipt>(api, handle, 2, input))
    } catch (err) {
      // A refusal is a receipt. A stopped engine is not one: nothing was decided.
      if (err instanceof ScatterError && err.code !== "engineFault") return err.diagnostic
      throw err
    }
  }

  delta(baseRevision: number): ScatterDelta | null {
    return this.#call((api, handle) => api.scatter_delta ? receive<ScatterDelta | null>(api, api.scatter_delta(handle, baseRevision)) : null)
  }

  chrome(): string {
    const svg = this.#call((api, handle) => api.scatter_chrome ? receive<{ svg: string }>(api, api.scatter_chrome(handle)).svg : undefined)
    return svg ?? this.frame().svg
  }

  frame(): ScatterFrame {
    return this.#call((api, handle) => exchange<ScatterFrame>(api, handle, 3))
  }

  scene(): ScatterScene {
    const scene = this.#call((api, handle) => api.scatter_scene ? receive<ScatterScene>(api, api.scatter_scene(handle)) : undefined)
    return scene ?? this.frame().scene
  }

  /** Let go of the rows and everything else this chart keeps in the engine. */
  dispose(): void {
    this.#seat.leave()
    this.project = undefined
  }
}

const packaged = packagedModule(() => new URL("./semiotic_scatter_wasm.wasm", import.meta.url), "scatterplot")

/**
 * Compile the packaged engine once per page, then synchronously open an owner
 * of its own for each mounted chart, in the one instance they share. A chart
 * given its own `source` shares an instance with the charts given the same
 * compiled module. A URL is compiled again on each call.
 */
export async function loadScatterRuntime(
  source?: URL | string | WebAssembly.Module
): Promise<ScatterRuntime & { readonly module: WebAssembly.Module }> {
  let module: WebAssembly.Module
  try { module = await (source === undefined ? packaged() : compileWasm(source, "scatterplot")) } catch (error) {
    // A failed download keeps its message and status; every load failure is a `ScatterError`.
    if (error instanceof HostError) throw new ScatterError(error.diagnostic, error.message)
    throw error
  }
  return { module, createOwner: request => new WasmOwner(module, request) }
}
