/** Discrete state for one owner. IDs are normalized live record handles. */
export interface RetainedState {
  readonly revision: number
  readonly capacity: number
  readonly ids: readonly number[]
  readonly selected: number | null
}

export type Command =
  | { op: "append"; id: number; expectedRevision: number }
  | { op: "resize"; capacity: number; expectedRevision: number }
  | { op: "select"; id: number | null; expectedRevision: number }

export type Outcome =
  | "accepted"
  | "staleRevision"
  | "duplicateId"
  | "invalidCapacity"
  | "missingId"
  | "revisionOverflow"

export const MAX_U32 = 0xffff_ffff

export function u32(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > MAX_U32) {
    throw new TypeError("Expected a uint32")
  }
  return value === 0 ? 0 : value
}

export function initialize(capacity: number): RetainedState {
  const size = u32(capacity)
  if (size === 0) throw new RangeError("Expected positive capacity")
  return { revision: 0, capacity: size, ids: [], selected: null }
}

/** Runtime admission for the normalized command wire format. */
export function decodeCommand(value: unknown): Command {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("Expected a command object")
  }
  const fields = value as Record<string, unknown>
  const { op } = fields
  if (op !== "append" && op !== "select" && op !== "resize") {
    throw new TypeError("Unknown command")
  }
  const payloadKey = op === "resize" ? "capacity" : "id"
  const keys = ["op", "expectedRevision", payloadKey]
  if (Object.keys(fields).length !== keys.length || !keys.every(key => Object.hasOwn(fields, key))) {
    throw new TypeError("Invalid command fields")
  }
  const expectedRevision = u32(fields.expectedRevision)
  if (op === "resize") return { op, expectedRevision, capacity: u32(fields.capacity) }
  if (op === "select" && fields.id === null) return { op, expectedRevision, id: null }
  return { op, expectedRevision, id: u32(fields.id) }
}

/** Applies a decoded command to a valid snapshot, leaving prior snapshots intact. */
export function step(state: RetainedState, command: Command): { state: RetainedState; outcome: Outcome } {
  if (command.expectedRevision !== state.revision) return { state, outcome: "staleRevision" }
  if (command.op === "resize" && command.capacity === 0) return { state, outcome: "invalidCapacity" }
  if (command.op === "append" && state.ids.includes(command.id)) return { state, outcome: "duplicateId" }
  if (command.op === "select" && command.id !== null && !state.ids.includes(command.id)) {
    return { state, outcome: "missingId" }
  }
  if (state.revision === MAX_U32) return { state, outcome: "revisionOverflow" }

  let { ids, capacity, selected } = state
  switch (command.op) {
    case "append":
      ids = [...ids, command.id].slice(-capacity)
      break
    case "resize":
      capacity = command.capacity
      ids = ids.slice(-capacity)
      break
    case "select":
      selected = command.id
      break
  }
  if (selected !== null && !ids.includes(selected)) selected = null
  return { state: { capacity, ids, selected, revision: state.revision + 1 }, outcome: "accepted" }
}
