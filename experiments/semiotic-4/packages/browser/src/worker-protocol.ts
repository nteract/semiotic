import type { InputRow, ScatterCommand, ScatterDelta, ScatterDiagnostic, ScatterFrame, ScatterReceipt, ScatterRequest } from "./types.js"

export type WorkerInput =
  | { type: "open", request: ScatterRequest, source?: string | WebAssembly.Module, canvas: boolean }
  | { type: "command", id: number, command: ScatterCommand }
  | { type: "setData", id: number, rows: InputRow[] }
  | { type: "push", id: number, rows: InputRow | InputRow[] }
  | { type: "frame", id: number, baseRevision: number }

export interface Failure {
  message: string
  diagnostic?: ScatterDiagnostic
}
export type WorkerOutput =
  | { type: "ready", frame: ScatterFrame, projectionModule?: WebAssembly.Module }
  | { type: "receipt", id: number, receipt: ScatterReceipt }
  | { type: "frame", id: number, frame: ScatterFrame }
  | { type: "frame", id: number, delta: ScatterDelta, chrome?: string }
  | { type: "frameError", id: number, revision: number, error: Failure }
  | { type: "fatal", error: Failure }
