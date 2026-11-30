import { LiveScatter } from "./live-scatter.mts"
import type { LiveCommand, LiveSnapshot } from "./live-scatter.mts"
import { u32 } from "./retention.mts"
import type { ScatterInputRow, ScatterPlot } from "./scatter.mts"

type SourceId = string | number
type IdType = "string" | "u32"
type WireObject = Record<string, unknown>

export const MAX_SOURCE_IDS = 50_000

export type AuthoredReceipt =
  | { revision: number }
  | { error: "invalidInput" | "identityLimit" | "staleRevision" | "invalidCapacity" | "invalidPlot" | "revisionOverflow" }
  | { error: "missingId" | "duplicateId"; id: SourceId }
  | { error: "invalidCoordinate"; id: SourceId; field: "x" | "y" }

export interface AuthoredSnapshot extends LiveSnapshot {
  sourceMap: [handle: number, authoredId: SourceId][]
}

const xmlCharacters = /^[\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]+$/u
const encoder = new TextEncoder()

function object(value: unknown): WireObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError("Expected an object")
  return value as WireObject
}

function fields(input: WireObject, required: readonly string[], optional: readonly string[] = []): void {
  if (required.some(key => !Object.hasOwn(input, key))
    || Object.keys(input).some(key => !required.includes(key) && !optional.includes(key))) {
    throw new TypeError("Invalid input fields")
  }
}

/** Decode structure and identity types. Coordinate and viewport semantics belong to the engine. */
function decode(raw: unknown, handle: (id: unknown) => number): LiveCommand {
  const input = object(raw)
  const op = input.op
  const expectedRevision = u32(input.expectedRevision)
  const check = (...payload: string[]) => fields(input, ["op", "expectedRevision", ...payload])
  const row = (value: unknown): ScatterInputRow => {
    const r = object(value)
    fields(r, ["id"], ["x", "y"])
    const normalized: { id: number; x?: unknown; y?: unknown } = { id: handle(r.id) }
    if (Object.hasOwn(r, "x")) normalized.x = r.x
    if (Object.hasOwn(r, "y")) normalized.y = r.y
    return normalized
  }
  switch (op) {
    case "append":
    case "update":
      check("row")
      return { op, expectedRevision, row: row(input.row) }
    case "appendBatch":
    case "replace":
      check("rows")
      if (!Array.isArray(input.rows)) throw new TypeError("Expected row array")
      return { op, expectedRevision, rows: Array.from(input.rows, row) }
    case "clear":
    case "retainSelected":
      check()
      return { op, expectedRevision }
    case "setCapacity":
      check("capacity")
      return { op, expectedRevision, capacity: u32(input.capacity) }
    case "resizeViewport": {
      check("plot")
      const plot = object(input.plot)
      fields(plot, ["width", "height"])
      return { op, expectedRevision, plot: {
        width: typeof plot.width === "number" ? plot.width : NaN,
        height: typeof plot.height === "number" ? plot.height : NaN
      } }
    }
    case "remove":
      check("id")
      return { op, expectedRevision, id: handle(input.id) }
    case "select":
      check("id")
      return { op, expectedRevision, id: input.id === null ? null : handle(input.id) }
    default:
      throw new TypeError("Unknown command")
  }
}

function admit(raw: unknown, handle: (id: unknown) => number): LiveCommand | { error: "invalidInput" } {
  try {
    return decode(raw, handle)
  } catch (e) {
    if (e instanceof TypeError) return { error: "invalidInput" }
    throw e
  }
}

export class AuthoredLiveScatter {
  #engine: LiveScatter
  #sourceIds?: { handles: Map<string, number>, names: string[] }

  constructor(capacity: number, plot: ScatterPlot, idType: IdType = "u32") {
    if (idType !== "u32" && idType !== "string") throw new TypeError("Unknown identity type")
    this.#engine = new LiveScatter(capacity, plot)
    if (idType === "string") this.#sourceIds = { handles: new Map(), names: [] }
  }

  apply(raw: unknown): AuthoredReceipt {
    const sourceIds = this.#sourceIds
    if (!sourceIds) {
      const command = admit(raw, u32)
      return "error" in command ? command : this.#engine.apply(command)
    }
    const pending = new Map<string, number>()
    const names: string[] = []
    let overLimit = false
    const handle = (name: unknown): number => {
      if (typeof name !== "string" || name.length > 256 || !xmlCharacters.test(name)
        || encoder.encode(name).length > 256) {
        throw new TypeError("Invalid authored identity")
      }
      const assigned = sourceIds.handles.get(name) ?? pending.get(name)
      if (assigned !== undefined) return assigned
      const next = sourceIds.names.length + names.length
      if (next >= MAX_SOURCE_IDS) {
        // Finish validating the command shape before reporting the identity limit.
        overLimit = true
        return 0
      }
      pending.set(name, next)
      names.push(name)
      return next
    }
    const command = admit(raw, handle)
    if ("error" in command) return command
    if (overLimit) return { error: "identityLimit" }
    const result = this.#engine.apply(command)
    if ("error" in result) {
      if ("id" in result) {
        return { ...result, id: sourceIds.names[result.id] ?? names[result.id - sourceIds.names.length] }
      }
      return result
    }
    for (const [name, id] of pending) {
      sourceIds.handles.set(name, id)
      sourceIds.names.push(name)
    }
    return result
  }

  snapshot(): AuthoredSnapshot {
    const scene = this.#engine.snapshot()
    return {
      ...scene,
      sourceMap: scene.rows.map(({ id }) => [id, this.#sourceIds?.names[id] ?? id])
    }
  }
}
