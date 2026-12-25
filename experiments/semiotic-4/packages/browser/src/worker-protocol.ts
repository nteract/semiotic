import type { InputRow, ScatterCommand, ScatterDelta, ScatterDiagnostic, ScatterFrame, ScatterReceipt, ScatterRequest } from "./types.js"

import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { MarkStamp } from "./input.js"

export type WorkerInput =
  | { type: "semantics"; id: bigint; offset: number; limit: number }
  | { type: "open", request: ScatterRequest, source?: string | WebAssembly.Module, canvas: boolean }
  | { type: "command", id: bigint, command: ScatterCommand }
  | { type: "setData", id: bigint, rows: InputRow[] }
  | { type: "push", id: bigint, rows: InputRow | InputRow[] }
  | { type: "frame", id: bigint, baseRevision: number, fullOnly: boolean }

export interface Failure {
  message: string
  diagnostic?: ScatterDiagnostic
}
export type WorkerOutput =
  | { type: "semantics"; id: bigint; page: SemanticScene }
  | { type: "semanticError"; id: bigint; error: Failure }
  | { type: "ready", frame: ScatterFrame, projectionModule?: WebAssembly.Module }
  | { type: "receipt", id: bigint, receipt: ScatterReceipt, sourceChanged: boolean }
  | { type: "frame", id: bigint, frame: ScatterFrame, stamp: MarkStamp }
  | { type: "frame", id: bigint, delta: ScatterDelta, chrome?: string, stamp: MarkStamp }
  | { type: "frameError", id: bigint, revision: number, error: Failure }
  | { type: "fatal", error: Failure }
