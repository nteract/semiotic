type Sample = [number, number]
type Circle = { x: number; y: number; r: number }
interface Band {
  lower: number
  upper: number
  mean: number
  deviation: number
}
export function packEnclose(points: Circle[]): Circle | undefined
export function anomalyBand(values: number[], threshold: number): Band | null
export function isAnomalous(value: number, band: Band): boolean
export function linearRegression(points: Sample[]): { points: Sample[] }
export function polynomialRegression(
  points: Sample[],
  order?: number
): { points: Sample[] }
export function loess(points: Sample[], bandwidth?: number): Sample[]
export function forecastModel(
  points: Sample[],
  options: {
    method?: string
    order?: number
    bandwidth?: number
    confidence?: number
  }
): {
  predict: (x: number) => number
  forecast: (
    steps: number
  ) => { x: number; y: number; lower: number; upper: number }[]
} | null
export function filterAnnotationsByStatus<
  T extends {
    provenance?: { stableId?: string }
    lifecycle?: { status?: string; supersedes?: string }
  }
>(annotations: readonly T[]): T[]
