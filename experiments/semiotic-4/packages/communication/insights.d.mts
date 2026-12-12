export interface InsightClaim<I extends string = string> {
  id: I
  key: string
  strength: number
  requires: readonly string[]
}
export interface InsightView<V extends string = string> {
  id: V
  cost: number
  shows: readonly string[]
  skills: readonly string[]
}
export interface ReaderVisit<I extends string = string> {
  weights: Partial<Record<I, number>>
  skills: readonly string[]
  budget: number
  known?: readonly string[]
}
export interface InsightSuggestion<I extends string = string, V extends string = string> {
  id: I
  weight: number
  familiar: boolean
  value: number
  score: number
  minimumPriority: number | null
  plan: { views: V[]; cost: number } | null
  bridge: { view: V; cost: number; skills: string[]; minimumPriority: number | null } | null
}
export interface InsightPlan<I extends string = string, V extends string = string> {
  suggestions: InsightSuggestion<I, V>[]
  best: InsightSuggestion<I, V> | null
}
export function planInsightViews<I extends string, V extends string>(options: {
  claims: readonly InsightClaim<I>[]
  views: readonly InsightView<V>[]
  visits: readonly ReaderVisit<I>[]
}): InsightPlan<I, V>[]

export type RateInsight = "overall" | "exceptions" | "within" | "reversal"
export type RateView = "overall-bars" | "exception-bars" | "paired-bars" | "share-stacks" | "mix-lines"
type Counts = { success: string; total: string }
export interface RateOptions {
  rows: readonly Record<string, unknown>[]
  fields: { id: string; group: string } & (
    | ({ stratum: string } & Counts)
    | { strata: readonly (Counts & { name: string })[] }
  )
  insight: { source: string; visits: readonly ReaderVisit<RateInsight>[] }
}
export interface RateCell {
  name: string
  success: number
  total: number
  ids: string[]
}
export interface RateGroup {
  name: string
  cells: RateCell[]
  success: number
  total: number
  exceptions: number
}
export type RateRanking = InsightPlan<RateInsight, RateView>
export type RateResponse = {
  diagnostics: []
  groups: RateGroup[]
  reversal: boolean
  claims: InsightClaim<RateInsight>[]
  history: RateRanking[]
  suggestions: RateRanking["suggestions"]
} | {
  diagnostics: import("./interop.mjs").TransferDiagnostic[]
  suggestions: []
  history?: never
}
