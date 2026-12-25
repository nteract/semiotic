import { createContinuity, type ContinuityReader } from "./continuity.js"
import { HostError } from "./errors.js"
import { encodeJson, readOutput, seatEngine, wasmPort, writeInput, type WasmPort } from "./loader.js"

const operations = ["static_index_members", "static_trace_members", "static_plan_filter", "static_interaction"] as const

// The byte port of each instance, read once.
const ports = new WeakMap<WebAssembly.Instance, WasmPort>()
function portOf(instance: WebAssembly.Instance): WasmPort {
  let port = ports.get(instance)
  if (!port) {
    ports.set(instance, port = wasmPort(instance, { version: "static_abi_version", input: "static_input",
      outputPtr: "static_output_ptr", outputLen: "static_output_len" }, 2, operations))
  }
  return port
}

/**
 * The record index of the static chart engine: which marks hold which
 * records. A package that links charts and draws none of them with that
 * engine reads the index through here. Every reader shares one instance of
 * the module and keeps its own index there, at its own handle.
 */
export function recordIndex(scope: string, module: WebAssembly.Module): ContinuityReader {
  // The rows last indexed. If another reader stops the instance, they are indexed again in a fresh one.
  let indexed: number[][] | undefined
  function send(instance: WebAssembly.Instance, handle: number, request: unknown, operation: typeof operations[number]) {
    const port = portOf(instance)
    // The engine holds the input limit and refuses a longer request itself.
    writeInput(port, encodeJson(request, Infinity))
    const status = (instance.exports[operation] as (handle: number) => number)(handle)
    const reply = JSON.parse(readOutput(port, Infinity))
    if (status !== 0) throw new HostError(typeof reply?.error === "string" ? reply : { error: "indexFailed" })
    return reply
  }
  const seat = seatEngine(module, "record index", {
    lane: "static_index_close",
    restore(instance, handle) { if (indexed) send(instance, handle, indexed, "static_index_members") }
  })
  // Refuse a module that is not the index before a reader exists.
  try { seat.enter(portOf) } catch (error) { seat.leave(); throw error }
  const ask = (request: unknown, operation: typeof operations[number]) =>
    seat.enter((instance, handle) => send(instance, handle, request, operation))
  const reader = createContinuity(scope, rows => { ask(rows, "static_index_members"); indexed = rows },
    pinned => ask(pinned, "static_trace_members"), (marks, pinned) => ask([marks, pinned], "static_plan_filter"),
    request => ask(request, "static_interaction"), seat.leave)
  seat.follow(reader)
  return reader
}
