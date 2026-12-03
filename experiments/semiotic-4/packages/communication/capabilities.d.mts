export interface ChartCapability {
  route: string
  component: string
  owner: "render" | "aggregate" | "network" | "physics"
  profile: string
  basis: "render" | "aggregate" | "layout"
  unit: string
  questions: string[]
  relations: boolean
  containment: boolean
  measures: "discover" | "columns"
  portableSource: boolean
}
export function chartCapabilities(): ChartCapability[]
export function frameCapabilities(): Array<{ id: string; question: string; intent: string; requires: string[] }>
export function describeFrameReadings(report: unknown): { origin: "static" | "network" | "physics" | "declared";
  readings: Array<{ frame: string; intent: string; question: string; layers: string[] }> }
