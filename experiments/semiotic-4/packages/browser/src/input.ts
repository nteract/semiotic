import { ScatterError } from "./runtime.js"
import type { InputRow, ScatterCommand, ScatterInput, ScatterRequest } from "./types.js"

export function initialRequest(input: ScatterInput): ScatterRequest {
  if ("animation" in input) {
    const { animation: _presentation, ...native } = input
    input = native
  }
  if ("commands" in input) {
    if ("data" in input) throw new ScatterError({ error: "invalidInput" })
    return input as ScatterRequest
  }
  const { data, ...request } = input
  if (data !== undefined && !Array.isArray(data)) throw new ScatterError({ error: "invalidInput" })
  return { ...request, commands: data === undefined ? [] : [{ op: "replace", expectedRevision: 0, rows: data }] }
}

export function pushCommand(rows: InputRow | InputRow[], expectedRevision: number): ScatterCommand {
  return Array.isArray(rows) ? { op: "appendBatch", rows, expectedRevision } : { op: "append", row: rows, expectedRevision }
}
