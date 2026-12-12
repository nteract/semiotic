export interface ChartCapability {
  route: string
  component: string
  owner: "render" | "solver" | "aggregate" | "network" | "physics"
  profile: string
  basis: "render" | "aggregate" | "layout"
  unit: string
  questions: string[]
  relations: boolean
  containment: boolean
  measures: "discover" | "columns"
  portableSource: boolean
}
export function chartCapabilities(options?: { includeFrames?: boolean }): ChartCapability[]
export function frameCapabilities(): Array<{ id: string; question: string; intent: string; requires: string[] }>
export interface IntentCapabilities {
  version: number
  aims: Array<{ id: string; kind: "reading" | "condition"; question: string }>
  tasks: Array<{ id: string; label: string; description: string; act: string; readings: string[] }>
  acts: Array<{ id: string; description: string }>
  strengths: string[]
  sources: string[]
  stakes: string[]
  modalities: string[]
}
export function intentCapabilities(): IntentCapabilities
export function describeFrameReadings(report: unknown): { origin: "static" | "network" | "physics" | "declared";
  readings: Array<{ frame: string; intent: string; question: string; layers: string[] }> }
