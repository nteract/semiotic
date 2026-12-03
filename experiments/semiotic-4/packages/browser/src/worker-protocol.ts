import type { InputRow, ScatterCommand, ScatterDelta, ScatterDiagnostic, ScatterFrame, ScatterReceipt, ScatterRequest } from "./types.js"

export type WorkerInput =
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
  | { type: "ready", frame: ScatterFrame, projectionModule?: WebAssembly.Module }
  | { type: "receipt", id: bigint, receipt: ScatterReceipt, sourceChanged: boolean }
  | { type: "frame", id: bigint, frame: ScatterFrame }
  | { type: "frame", id: bigint, delta: ScatterDelta, chrome?: string }
  | { type: "frameError", id: bigint, revision: number, error: Failure }
  | { type: "fatal", error: Failure }
