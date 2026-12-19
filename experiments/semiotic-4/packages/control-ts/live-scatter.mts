import { MAX_U32, u32 } from "./retention.mts"
import { normalizeScatterRow, prepareScatter, validPlot } from "./scatter.mts"
import type { ScatterError, ScatterInputRow, ScatterPlot, ScatterScene, ScatterSemanticRow } from "./scatter.mts"

export type LiveCommand = { expectedRevision: number } & (
  | { op: "append"; row: ScatterInputRow }
  | { op: "update"; row: ScatterInputRow }
  | { op: "appendBatch" | "replace"; rows: readonly ScatterInputRow[] }
  | { op: "remove"; id: number }
  | { op: "select"; id: number | null }
  | { op: "clear" | "retainSelected" }
  | { op: "setCapacity"; capacity: number }
  | { op: "resizeViewport"; plot: ScatterPlot }
)

export type LiveError =
  | ScatterError
  | { error: "staleRevision" | "invalidCapacity" | "revisionOverflow" }
  | { error: "missingId"; id: number }

export type LiveReceipt = { revision: number } | LiveError

interface LiveState {
  readonly sourceRevision: number
  readonly capacity: number
  readonly selected: number | null
  readonly rows: readonly ScatterSemanticRow[]
  readonly plot: ScatterPlot
}

export interface LiveSnapshot extends ScatterScene {
  capacity: number
  selected: number | null
}

/** Reference transition on a previously committed state, including states at revision exhaustion. */
export function transitionLive(state: LiveState, command: LiveCommand): LiveState | LiveError {
  if (u32(command.expectedRevision) !== state.sourceRevision) return { error: "staleRevision" }
  let { capacity, selected, rows, plot } = state
  switch (command.op) {
    case "append":
    case "appendBatch":
    case "replace": {
      const incoming = command.op === "append" ? [command.row] : command.rows
      const previous = command.op === "replace" ? [] : rows
      const seen = new Set(previous.map(row => row.id))
      const batch: ScatterSemanticRow[] = []
      for (const row of incoming) {
        const id = u32(row.id)
        if (seen.has(id)) return { error: "duplicateId", id }
        seen.add(id)
        const normalized = normalizeScatterRow(row, id)
        if ("error" in normalized) return normalized
        batch.push(normalized)
      }
      rows = previous.concat(batch).slice(-capacity)
      break
    }
    case "update":
    case "remove": {
      const id = u32(command.op === "update" ? command.row.id : command.id)
      const index = rows.findIndex(row => row.id === id)
      if (index === -1) return { error: "missingId", id }
      const next = rows.slice()
      if (command.op === "update") {
        const normalized = normalizeScatterRow(command.row, id)
        if ("error" in normalized) return normalized
        next[index] = normalized
      } else {
        next.splice(index, 1)
      }
      rows = next
      break
    }
    case "clear":
      rows = []
      break
    case "retainSelected":
      rows = rows.filter(row => row.id === selected)
      break
    case "select":
      selected = command.id === null ? null : u32(command.id)
      if (selected !== null && !rows.some(row => row.id === selected)) {
        return { error: "missingId", id: selected }
      }
      break
    case "setCapacity":
      capacity = u32(command.capacity)
      if (capacity === 0) return { error: "invalidCapacity" }
      rows = rows.slice(-capacity)
      break
    case "resizeViewport":
      if (!validPlot(command.plot)) return { error: "invalidPlot" }
      plot = { width: command.plot.width, height: command.plot.height }
      break
    default:
      throw new TypeError("Unknown live command")
  }
  if (state.sourceRevision === MAX_U32) return { error: "revisionOverflow" }
  if (selected !== null && !rows.some(row => row.id === selected)) selected = null
  return { capacity, selected, rows, plot, sourceRevision: state.sourceRevision + 1 }
}

export class LiveScatter {
  #state: LiveState

  constructor(capacity: number, plot: ScatterPlot) {
    capacity = u32(capacity)
    if (capacity === 0) throw new RangeError("Expected positive capacity")
    if (!validPlot(plot)) throw new RangeError("Expected positive finite plot dimensions")
    this.#state = { capacity, selected: null, rows: [], plot: { width: plot.width, height: plot.height }, sourceRevision: 0 }
  }

  apply(command: LiveCommand): LiveReceipt {
    const next = transitionLive(this.#state, command)
    if ("error" in next) return next
    this.#state = next
    return { revision: next.sourceRevision }
  }

  /** The handles of the records in the window, oldest first. */
  ids(): number[] {
    return this.#state.rows.map(row => row.id)
  }

  snapshot(): LiveSnapshot {
    const { capacity, selected, rows, plot, sourceRevision } = this.#state
    const scene = prepareScatter(rows, plot, sourceRevision)
    if ("error" in scene) throw new Error(`Invalid committed state: ${scene.error}`)
    return { ...scene, capacity, selected }
  }
}
