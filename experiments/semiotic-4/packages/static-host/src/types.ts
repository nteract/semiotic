export interface StaticLabels {
  title: string
  xLabel: string
  yLabel: string
  seriesLabel: string
}

interface Size { width: number; height: number }
interface LineRow { id: string; x: number | null; y: number | null }
interface BarRow { id: string; category: string; value: number | null }

interface StaticOptions {
  version: 3
  plot: Size
  labels?: Partial<StaticLabels>
}

export type StaticRequest = StaticOptions & (
  | { chart: "line"; rows: Array<{ id: string; x?: number | null; y?: number | null }> }
  | { chart: "bar"; rows: Array<{ id: string; category: string; value?: number | null }> }
)

interface Tick { label: string; pixel: number }

export interface StaticScene {
  version: 3
  chart: "line" | "bar"
  plot: Size
  viewport: Size
  plotRect: Size & { x: number; y: number }
  labels: StaticLabels
  xDomain: [number, number] | null
  yDomain: [number, number] | null
  categories: string[]
  baseline: number | null
  ticks: { x: Tick[]; y: Tick[] }
  segments: Array<Array<{ id: string; x: number; y: number }>>
  bars: Array<Size & { id: string; category: string; value: number; x: number; y: number }>
  rows: Array<LineRow | BarRow>
  omissions: Array<{ id: string; fields: string[] }>
  navigation: string[]
}

export interface StaticFrame { scene: StaticScene; svg: string }
export type StaticWasmSource = string | URL | WebAssembly.Module
export interface StaticChartInputs {
  request: StaticRequest
  fallback?: StaticFrame
  source?: StaticWasmSource
}
