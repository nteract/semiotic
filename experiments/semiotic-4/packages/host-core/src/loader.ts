import { errorText, HostError } from "./errors.js"

export type WasmSource = URL | string | WebAssembly.Module

/**
 * Compile an engine module from a URL or pass a compiled one through. A
 * response served as `application/wasm` compiles while it streams. `what`
 * names the engine in the message a reader sees.
 */
export async function compileWasm(source: WasmSource, what: string): Promise<WebAssembly.Module> {
  if (typeof WebAssembly === "undefined") {
    throw new HostError({ error: "wasmUnavailable" }, "WebAssembly is unavailable")
  }
  if (source instanceof WebAssembly.Module) return source
  const response = await fetch(source)
  if (!response.ok) {
    throw new HostError({ error: "wasmLoadFailed", status: response.status },
      "Could not load " + what + " WASM (HTTP " + response.status + ")")
  }
  const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()
  return mime === "application/wasm" && typeof WebAssembly.compileStreaming === "function"
    ? WebAssembly.compileStreaming(response)
    : WebAssembly.compile(await response.arrayBuffer())
}

/** Compile a packaged module once per page. A failed load is retried on the next call. */
export function packagedModule(url: () => URL, what: string): () => Promise<WebAssembly.Module> {
  let pending: Promise<WebAssembly.Module> | undefined
  return () => pending ??= compileWasm(url(), what).catch(error => {
    pending = undefined
    throw error
  })
}

const encoder = new TextEncoder()
const decoder = new TextDecoder("utf-8", { fatal: true })

/**
 * Encode a request for an engine. `JSON.stringify` would turn a nonfinite
 * number or an undefined member into missing data without saying so; both
 * are refused here instead, as is a request past the engine's input limit.
 */
export function encodeJson(value: unknown, maxBytes: number): Uint8Array {
  let json: string
  try {
    json = JSON.stringify(value, (_key, member: unknown) => {
      if ((typeof member === "number" && !Number.isFinite(member)) ||
          ["undefined", "function", "symbol", "bigint"].includes(typeof member)) {
        throw new Error("Expected a JSON value")
      }
      return member
    })
  } catch {
    throw new HostError({ error: "invalidInput" })
  }
  // A string is never shorter than its UTF-8 bytes divided by three.
  if (json === undefined || json.length > maxBytes) throw new HostError({ error: json === undefined ? "invalidInput" : "inputTooLarge" })
  const bytes = encoder.encode(json)
  if (bytes.length > maxBytes) throw new HostError({ error: "inputTooLarge" })
  return bytes
}

/** The five exports every engine uses to exchange bytes, under its own names. */
export interface WasmPort {
  memory: WebAssembly.Memory
  /** Reserve `length` input bytes and return their offset, or 0 when refused. */
  input(length: number): number
  outputPtr(): number
  outputLen(): number
}

/**
 * Read an engine's ABI from an instance. An instance without the named
 * memory and functions, or with another ABI version, is `incompatibleWasm`.
 */
export function wasmPort(instance: WebAssembly.Instance, names: { version: string, input: string, outputPtr: string, outputLen: string },
    version: number, required: readonly string[] = []): WasmPort {
  const api = instance.exports as Record<string, unknown>
  const fn = (name: string) => api[name] as (...args: number[]) => number
  if (!(api.memory instanceof WebAssembly.Memory) ||
      [...Object.values(names), ...required].some(name => typeof api[name] !== "function") ||
      fn(names.version)() !== version) throw new HostError({ error: "incompatibleWasm" })
  return { memory: api.memory, input: fn(names.input), outputPtr: fn(names.outputPtr), outputLen: fn(names.outputLen) }
}

/**
 * A trap, such as a panic, an overflow or an exhausted memory, stops an
 * engine inside a call. Its Rust state stays borrowed or half applied, so a
 * later call on the same instance would trap again or answer from that state.
 * `what` names the engine in the message a reader sees.
 */
export function engineFault(error: unknown, what: string): HostError | undefined {
  if (!(error instanceof WebAssembly.RuntimeError)) return undefined
  return new HostError({ error: "engineFault" }, "The " + what + " engine stopped and cannot continue: " + error.message)
}

/** The instance of a module that the charts on a page share, and the handles they hold in it. */
interface SharedEngine {
  module: WebAssembly.Module
  /** Absent once a call stopped it. A stopped instance is never entered again. */
  instance: WebAssembly.Instance | undefined
  /** Handles are counted apart for each kind of state, by the export that lets go of one. */
  lanes: Map<string, { free: number[], next: number }>
}
const sharedEngines = new WeakMap<WebAssembly.Module, SharedEngine>()

function sharedEngine(module: WebAssembly.Module): SharedEngine {
  let shared = sharedEngines.get(module)
  if (!shared) sharedEngines.set(module, shared = { module, instance: new WebAssembly.Instance(module), lanes: new Map() })
  return shared
}

function retire(shared: SharedEngine): void {
  if (sharedEngines.get(shared.module) === shared) sharedEngines.delete(shared.module)
  shared.instance = undefined
}

function claim(shared: SharedEngine, lane: string | undefined): number {
  if (lane === undefined) return 0
  if (typeof shared.instance!.exports[lane] !== "function") throw new HostError({ error: "incompatibleWasm" })
  let seats = shared.lanes.get(lane)
  if (!seats) shared.lanes.set(lane, seats = { free: [], next: 0 })
  return seats.free.pop() ?? seats.next++
}

/** One chart's place in the instance that the charts of a module share. */
export interface EngineSeat {
  /**
   * Run `operation(instance, handle)`. The chart passes `handle` to every
   * export that keeps its state. Read the instance's exports inside the
   * operation and keep none of them: a later call may be given another instance.
   */
  enter<T>(operation: (instance: WebAssembly.Instance, handle: number) => T): T
  /** Let go of what the chart keeps in the engine. Later calls to `enter` throw. */
  leave(): void
  /** Request best-effort cleanup if the caller forgets to call `leave`. */
  follow(holder: object): void
}

// Finalization can be delayed indefinitely. Only explicit disposal guarantees release.
const dropped = typeof FinalizationRegistry === "function"
  ? new FinalizationRegistry<() => void>(leave => leave()) : undefined

/**
 * Take a place in the one instance of `module` that serves every chart on
 * the page. `what` names the engine in the message a reader sees.
 *
 * `lane` names the export that lets go of one handle, for a chart that keeps
 * state in the engine between calls. A module without that export keeps a
 * single chart and is `incompatibleWasm`. Without a lane the chart keeps
 * nothing there and its handle is zero.
 *
 * A refusal passes through and leaves the engine as it was. A trap, such as a
 * panic, an overflow or an exhausted memory, leaves Rust state borrowed or
 * half applied, so that instance is never entered again by any chart. The
 * chart whose call trapped reports `engineFault` from then on. So does every
 * other chart that kept state in it, since its state went with it, unless it
 * gives `restore(instance, handle)`: that runs once in a fresh instance,
 * before the chart's next operation, and puts back what the chart kept. A
 * chart with no lane keeps nothing, and simply carries on in the fresh instance.
 */
export function seatEngine(module: WebAssembly.Module, what: string,
    { lane, restore }: { lane?: string, restore?: (instance: WebAssembly.Instance, handle: number) => void } = {}): EngineSeat {
  let shared = sharedEngine(module)
  let handle = claim(shared, lane)
  let fault: HostError | undefined
  let left = false
  function run<T>(operation: (instance: WebAssembly.Instance, handle: number) => T): T {
    try { return operation(shared.instance!, handle) } catch (error) {
      const stopped = engineFault(error, what)
      if (!stopped) throw error
      retire(shared)
      throw fault = stopped
    }
  }
  function leave() {
    if (left) return
    left = true
    dropped?.unregister(seat)
    if (fault || !shared.instance || lane === undefined) return
    try {
      (shared.instance.exports[lane] as (handle: number) => void)(handle)
      shared.lanes.get(lane)!.free.push(handle)
    } catch (error) {
      if (!engineFault(error, what)) throw error
      retire(shared)
    }
  }
  const seat: EngineSeat = {
    enter(operation) {
      if (fault) throw fault
      if (left) throw new DOMException("The " + what + " was disposed", "InvalidStateError")
      if (!shared.instance) {
        if (lane !== undefined && !restore) {
          throw fault = new HostError({ error: "engineFault" },
            "The " + what + " engine stopped and cannot continue: another chart stopped the engine they shared")
        }
        shared = sharedEngine(module)
        handle = claim(shared, lane)
        if (restore) {
          try { run(restore) } catch (error) {
            if (fault) throw fault
            // A rejected replay can leave only part of this owner's state.
            // Release its new handle without retiring its healthy neighbors.
            leave()
            throw fault = new HostError({ error: "engineFault" },
              "The " + what + " engine stopped and cannot continue: restore failed: " + errorText(error))
          }
        }
      }
      return run(operation)
    },
    leave,
    follow(holder) { dropped?.register(holder, leave, seat) }
  }
  return seat
}

/** Copy request bytes into the engine. Rust may grow memory on any call, so no view outlives one exchange. */
export function writeInput(port: WasmPort, bytes: Uint8Array): void {
  const offset = port.input(bytes.length) >>> 0
  if (!offset || offset + bytes.length > port.memory.buffer.byteLength) throw new HostError({ error: "inputTooLarge" })
  new Uint8Array(port.memory.buffer, offset, bytes.length).set(bytes)
}

/** The engine's last reply as text. A reply outside its memory or past `maxBytes` is `incompatibleWasm`. */
export function readOutput(port: WasmPort, maxBytes: number): string {
  const offset = port.outputPtr() >>> 0
  const length = port.outputLen() >>> 0
  if (length > maxBytes || offset + length > port.memory.buffer.byteLength) throw new HostError({ error: "incompatibleWasm" })
  return decoder.decode(new Uint8Array(port.memory.buffer, offset, length))
}
