import type { FlowAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, TitleRequest } from "./chart-frame.mjs"

export interface ProcessLane {
  id: string
  label?: string
  /** Lanes that share a group share a color, and the groups get a key. */
  group?: string
}
export interface ProcessTransfer {
  id: string
  source: string
  target: string
  /** The amount moved: a positive whole number. A transfer's height follows it. */
  value: number
  /**
   * When the transfer leaves and arrives, as whole numbers from 0 to
   * 4,294,967,295 with the start before the end. Give dates as whole seconds or minutes
   * and word them with `format.x`.
   */
  startTime: number
  endTime: number
}
export interface ProcessRequest extends ChartFrameRequest {
  /**
   * The plot's width and height. It is 600 wide with 56 for each lane unless
   * the request states a size, or a sparkline's 120 × 24.
   */
  plot?: { width: number; height: number }
  nodes?: ProcessLane[]
  edges?: ProcessTransfer[]
  data?: ProcessLane[] | { nodes?: ProcessLane[], edges?: ProcessTransfer[] }
  title?: TitleRequest
  description?: string
  orientation?: "horizontal" | "vertical"
  /** Fraction of transfer width removed at arrival. Stock is unaffected. */
  taper?: number
  animation?: FlowAnimation
  /** `{ interaction: "highlight" }` turns the key of groups into controls that dim the others. */
  legend?: boolean | { interaction?: "highlight"; draw?: boolean }
}
export function mountProcess(container: HTMLElement, request?: ProcessRequest, options?: ChartFrameOptions & TransitionOptionsForMount<FlowAnimation> & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<ProcessRequest["data"]>>, "reset"> & TransitionHandle & {
  /** Replace the data whole. Resolves with the new layout report; a refused replacement rejects and changes nothing. */
  reset(data?: NonNullable<ProcessRequest["data"]>): Promise<Record<string, unknown> | null>
  push(input: ProcessLane | ProcessLane[] | { nodes?: ProcessLane[], edges?: ProcessTransfer[] }): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  /** Transfer IDs incident to each lane or belonging to a transfer. */
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  dispose(): void
}>
