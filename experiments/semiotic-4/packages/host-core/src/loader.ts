import { HostError } from "./errors.js"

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

/**
 * Guard every call into one engine instance. A refusal passes through and
 * leaves the engine as it was. A trap is reported as `engineFault`, `release`
 * lets go of the instance, and each later call reports the same fault without
 * entering the engine again.
 */
export function guardEngine(what: string, release: () => void = () => {}): <T>(operation: () => T) => T {
  let fault: HostError | undefined
  return operation => {
    if (fault) throw fault
    try { return operation() } catch (error) {
      const stopped = engineFault(error, what)
      if (!stopped) throw error
      fault = stopped
      release()
      throw stopped
    }
  }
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
