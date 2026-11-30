import type { ScatterCommand, ScatterDiagnostic, ScatterFrame, ScatterReceipt, ScatterRequest } from "./types.js"

export type WorkerInput =
  | { type: "open", request: ScatterRequest, source?: string | WebAssembly.Module, canvas: boolean }
  | { type: "command", id: number, command: ScatterCommand }
  | { type: "frame", id: number }

export interface Failure {
  message: string
  diagnostic?: ScatterDiagnostic
}
export type WorkerOutput =
  | { type: "ready", frame: ScatterFrame }
  | { type: "receipt", id: number, receipt: ScatterReceipt }
  | { type: "frame", id: number, frame: ScatterFrame }
  | { type: "frameError", id: number, revision: number, error: Failure }
  | { type: "fatal", error: Failure }
