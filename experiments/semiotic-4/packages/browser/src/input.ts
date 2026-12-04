import { ScatterError } from "./runtime.js"
import type { AnimationSpec } from "./animation.js"
import type { InputRow, ScatterCommand, ScatterRequest } from "./types.js"
import { plainJson } from "./core/theme.js"

export type ScatterInput = (ScatterRequest | (Omit<ScatterRequest, "commands"> & { data?: InputRow[], commands?: never })) & { animation?: AnimationSpec }

export function initialRequest(input: ScatterInput): ScatterRequest {
  if ("animation" in input) {
    const { animation: _presentation, ...native } = input
    input = native
  }
  // A theme builder's unset optional fields must not fail the whole request.
  if (input.theme !== undefined && typeof input.theme === "object") input = { ...input, theme: plainJson(input.theme) }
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
