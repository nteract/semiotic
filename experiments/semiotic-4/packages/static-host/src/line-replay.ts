import type { LineObservation, MountedLine } from "./line.js"

type Identified = LineObservation & { id: string }
export type LineDelivery = { stream: string; offset: number } & (
  | { op: "push" | "replace"; rows: readonly Identified[] }
  | { op: "flush" }
)
/** Complete initial input in arrival order for a new log starting at offset 1. */
export interface LineSnapshot {
  stream: string
  rows: readonly Identified[]
}
export interface LineCheckpoint {
  stream: string
  offset: number
  selected: string | null
}

function checkRows(rows: readonly Identified[], requireData: boolean) {
  if (!Array.isArray(rows) || (requireData && !rows.length)) throw TypeError("Expected a batch of observations")
  const ids = new Set<string>()
  for (const row of rows) {
    if (typeof row?.id !== "string" || !row.id.trim()) throw TypeError("Replay requires stable string IDs")
    // Check before event-time admission can discard a late duplicate.
    if (ids.has(row.id)) throw TypeError("duplicateId in replay batch: " + row.id)
    ids.add(row.id)
  }
}

/**
 * One writer for a fresh line. The upstream owns an immutable, contiguous log
 * starting at 1. A checkpoint remembers how far to replay and where the reader
 * was. It never substitutes visible rows for the engine's held observations.
 */
export async function createLineReplay(chart: MountedLine, stream: string, resume?: LineCheckpoint) {
  if (typeof stream !== "string" || !stream.trim()) throw TypeError("Expected a stream identity")
  let saved = resume === undefined ? undefined : structuredClone(resume)
  if (saved !== undefined && (!saved || saved.stream !== stream || !Number.isSafeInteger(saved.offset) ||
    saved.offset < 0 || (saved.selected !== null && typeof saved.selected !== "string"))) {
    throw TypeError("Invalid checkpoint for this stream")
  }
  await chart.ready
  if (chart.animation?.paused) throw Error("Resume presentation before starting replay")
  if (chart.state().sourceRevision !== 0) throw Error("Replay needs a fresh chart")
  const streams = new Set([stream])
  let offset = 0
  // A pause can land between an asynchronous write and restoring the
  // selection. Remember that write separately from the acknowledged cursor.
  let written = 0
  let pending = false
  let mismatch = false
  const complete = () => !mismatch && (!saved || offset >= saved.offset)
  function restoreSelection() {
    if (saved && offset === saved.offset && !chart.select(saved.selected)) {
      // The prefix has already committed. Reapplying it would duplicate rows.
      mismatch = true
      throw Error("Checkpoint selection is missing. Restart from the matching log and chart options")
    }
  }
  function requirePresentation(next: number) {
    if (saved?.offset === next && chart.animation?.paused) {
      throw Error("Resume presentation and retry offset " + next + " to restore the checkpoint")
    }
  }
  restoreSelection()
  return {
    get stream() { return stream },
    get offset() { return offset },
    /** Explicitly abandon expired history. A snapshot is the next stream's
     * initial input, never a claim to have recovered the previous selection. */
    async resync(snapshot: LineSnapshot): Promise<LineCheckpoint> {
      if (pending) throw Error("Await the previous delivery before sending another")
      const { stream: next, rows } = snapshot
      if (typeof next !== "string" || !next.trim() || streams.has(next)) throw TypeError("Expected a new stream identity")
      checkRows(rows, false)
      pending = true
      try {
        await chart.setData(rows, { newStream: true })
        streams.add(next)
        stream = next
        saved = undefined
        mismatch = false
        offset = written = 0
        return { stream, offset, selected: null }
      } finally {
        pending = false
      }
    },
    get recovered() { return complete() },
    checkpoint(): LineCheckpoint {
      if (pending || !complete()) throw Error("Wait for replay to complete before saving a checkpoint")
      if (chart.animation?.paused) throw Error("Resume presentation before saving the selection")
      return { stream, offset, selected: chart.state().selected?.id ?? null }
    },
    async apply(delivery: LineDelivery): Promise<"accepted" | "duplicate"> {
      if (mismatch) throw Error("Restart replay from the matching log and chart options")
      if (pending) throw Error("Await the previous delivery before sending another")
      if (delivery.stream !== stream) throw TypeError("Delivery belongs to another stream")
      const { offset: next, op } = delivery
      if (!Number.isSafeInteger(next) || next < 1) throw RangeError("Expected a positive delivery offset")
      if (next <= offset) return "duplicate"
      if (next !== offset + 1) throw RangeError("Incomplete replay. Resume at offset " + (offset + 1))
      pending = true
      try {
        requirePresentation(next)
        if (written < next && op === "flush") {
          if ("rows" in delivery) throw TypeError("A flush cannot carry observations")
          await chart.flush()
        } else if (written < next) {
          if (op !== "push" && op !== "replace") throw TypeError("Unknown delivery operation")
          const { rows } = delivery
          checkRows(rows, op === "push")
          if (op === "replace") await chart.setData(rows)
          else await chart.push(rows)
        }
        written = next
        requirePresentation(next)
        offset = next
        restoreSelection()
        return "accepted"
      } finally {
        pending = false
      }
    }
  }
}
