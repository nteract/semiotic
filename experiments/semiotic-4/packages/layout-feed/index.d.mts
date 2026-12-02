export interface EngineOptions {
  source?: string | URL | WebAssembly.Module | BufferSource
}
export type SourceRow = Record<string, unknown>
export type LayoutBatch = SourceRow | SourceRow[]
export type LayoutSource = Record<string, unknown>

export interface LayoutChart {
  push(input: LayoutBatch): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  dispose(): void
}
export function createNetworkChart(request: LayoutSource, options?: EngineOptions): Promise<LayoutChart>
export function createPhysicsChart(request: LayoutSource, options?: EngineOptions): Promise<LayoutChart>

export { createCountChart } from "./count.mjs"
