import type { LineObservation, MountedLine } from "./line.js"

type Identified = LineObservation & { id: string }
export type LineDelivery = { stream: string; offset: number } & (
  | { op: "push" | "replace"; rows: readonly Identified[] }
  | { op: "flush" }
)
export interface LineCheckpoint {
  stream: string
  offset: number
  selected: string | null
}

/**
 * One writer for a fresh line. The upstream owns an immutable, contiguous log
 * starting at 1. A checkpoint remembers how far to replay and where the reader
 * was. It never substitutes visible rows for the engine's held observations.
 */
export async function createLineReplay(chart: MountedLine, stream: string, resume?: LineCheckpoint) {
  if (typeof stream !== "string" || !stream.trim()) throw TypeError("Expected a stream identity")
  const saved = resume === undefined ? undefined : structuredClone(resume)
  if (saved !== undefined && (!saved || saved.stream !== stream || !Number.isSafeInteger(saved.offset) ||
    saved.offset < 0 || (saved.selected !== null && typeof saved.selected !== "string"))) {
    throw TypeError("Invalid checkpoint for this stream")
  }
  await chart.ready
  if (chart.animation?.paused) throw Error("Resume presentation before starting replay")
  if (chart.state().sourceRevision !== 0) throw Error("Replay needs a fresh chart")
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
    get offset() { return offset },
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
          if (!Array.isArray(rows) || (op === "push" && !rows.length)) throw TypeError("Expected a batch of observations")
          for (const row of rows) {
            if (typeof row?.id !== "string" || !row.id.trim()) throw TypeError("Replay requires stable string IDs")
          }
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
