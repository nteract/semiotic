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
export interface InsightArrangement {
  views: string[]
  effort: number
  supported: string[]
  missing: string[]
  added: string[]
  removed: string[]
  changes: number
  answerLoss: number
  switching: number
  loss: number
}
export function rankInsightViews(options: {
  claims: readonly InsightClaim[]
  views: readonly InsightView[]
  visit: ReaderVisit
  required?: readonly string[]
  previous?: readonly string[]
  switchCost?: number
}): { best: InsightArrangement | null; ranked: InsightArrangement[] }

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

type Diagnosis = import("./interop.mjs").TransferDiagnostic
type Point = { time: number; value: number }
type Level = { low: number; high: number }
type Gap = Level & { time: number; gap: number }
type Move = { series: string; change: number }
type Summary = { group: string; count: number; median: number; mean: number }
type Change = { item: string; before: number; after: number }
type Growth = Change & { change: number; growth: number }
type Share = { value: number; share: number }
type Station = { node: string; volume: number; partners: number }
type Region = { region: string; count: number; base: number; rate: number }
type Association = { direction: "positive" | "negative"; count: number; rSquared: number }

/** Columns, findings and views for each kind of pattern. */
export interface Patterns {
  trend: {
    fields: { id: string; time: string; value: string }
    view: "endpoint-bars" | "line"
    facts: {
      change: { from: Point; to: Point; change: number }
      turn: { shape: "peak" | "valley"; from: Point; at: [Point, Point]; to: Point; size: number }
      step: { before: Level; after: Level; at: number; gap: number }
      /** A latest reading could be the start of a new level. */
      spike: { at: Point; nearest: number; gap: number; latest: boolean }
      /** `peak` and `trough` are the first times at each part of the cycle. `drift` is the steady change per cycle. */
      repeats: { every: number; cycles: number; peak: number; trough: number; gap: number; varies: number; drift: number }
    }
  }
  /** Findings compare the times at which every series has a reading. */
  series: {
    fields: { id: string; series: string; time: string; value: string }
    view: "gap-line" | "series-lines"
    facts: {
      "trade-places": { was: string; is: string; from: number; before: number; after: number }
      "gap-changes": { shape: "widens" | "narrows"; from: Gap; to: Gap }
      "against-the-rest": Move & { others: Move[] }
      "step-together": { at: number; steps: { series: string; direction: "up" | "down"; gap: number }[] }
    }
  }
  distribution: {
    fields: { id: string; group: string; value: string }
    view: "mean-bars" | "median-dots" | "box-plot" | "swarm"
    facts: {
      typical: { lowest: Summary; highest: Summary }
      "average-misleads": { groups: [Summary, Summary] }
      clusters: { group: string; counts: [number, number]; below: number; above: number; gap: number; mean: number }
    }
  }
  comparison: {
    fields: { id: string; item: string; before: string; after: string }
    view: "after-bars" | "paired-bars" | "change-bars" | "growth-bars" | "total-bars"
    facts: {
      largest: { leader: Change; next: Change }
      overtake: { was: Change; is: Change }
      "growth-misleads": { most: Growth; fastest: Growth }
      "total-misleads": { before: number; after: number; items: number; against: number }
    }
  }
  hierarchy: {
    fields: { id: string; parent: string; value: string }
    view: "branch-bars" | "leaf-bars" | "tree" | "treemap"
    facts: {
      "largest-branch": Share & { branch: string; next: string }
      "largest-leaf-elsewhere": Share & { branch: string; leaf: Share & { id: string; branch: string } }
      "one-leaf-carries": { branch: string; leaf: string; leaves: number; share: number }
    }
  }
  network: {
    fields: { id: string; source: string; target: string; value?: string }
    view: "volume-bars" | "partner-bars" | "node-link"
    facts: {
      busiest: { busiest: Station; next: Station }
      "busiest-not-best-connected": { busiest: Station; bestConnected: Station }
      "only-connector": { node: string; pairsLost: number; pairs: number; largestPart: number; parts: number }
    }
  }
  map: {
    fields: { id: string; region: string; count: string; base: string; area?: string
      /** A list of the regions each one borders. */
      neighbors?: string }
    view: "count-bars" | "rate-bars" | "base-bars" | "symbol-map" | "choropleth"
    facts: {
      most: { most: Region; next: Region }
      "highest-rate": { highest: Region; next: Region }
      "count-misleads": { most: Region; highest: Region }
      "area-misleads": { mostArea: "above" | "below"; areaShare: number; mostBase: "above" | "below"; baseShare: number }
      "one-block": { side: "high" | "low"; regions: number; names: string[]; others: number; inside: Level; outside: Level; gap: number }
      "unlike-neighbors": { region: Region; direction: "above" | "below"; neighbors: number
        /** The least it differs from a neighbor, and the most that any other two neighbors differ. */
        gap: number; elsewhere: number }
      "sharpest-border": { higher: Region; lower: Region; gap: number }
    }
  }
  relationship: {
    fields: { id: string; x: string; y: string; group?: string }
    view: "scatter" | "colored-scatter"
    facts: {
      association: Association
      "groups-reverse": { overall: Association; groups: (Association & { group: string })[] }
      "one-record-decides": { record: string; overall: Association; without: Association }
    }
  }
}
export type PatternKind = keyof Patterns
export type PatternInsight<K extends PatternKind> = Extract<keyof Patterns[K]["facts"], string>
export type PatternClaim<K extends PatternKind> = {
  [I in PatternInsight<K>]: InsightClaim<I> & {
    facts: Patterns[K]["facts"][I]
    /** Source rows behind the finding. */
    ids: string[]
  }
}[PatternInsight<K>]
export interface PatternOptions<K extends PatternKind> {
  rows: readonly Record<string, unknown>[]
  fields: Patterns[K]["fields"]
  insight: { kind: K; source: string; visits: readonly ReaderVisit<PatternInsight<K>>[] }
}
export type PatternResponse<K extends PatternKind> = {
  diagnostics: []
  kind: K
  /** Only findings that hold in these rows. */
  claims: PatternClaim<K>[]
  /** Rows left out for lack of a complete reading. */
  omitted: string[]
  /** `colorBy` names what color has to tell apart for the view to show its facts. */
  views: (InsightView<Patterns[K]["view"]> & { component: string; colorBy?: "branch" | "group" | "series" })[]
  history: InsightPlan<PatternInsight<K>, Patterns[K]["view"]>[]
  suggestions: InsightSuggestion<PatternInsight<K>, Patterns[K]["view"]>[]
} | {
  diagnostics: Diagnosis[]
  suggestions: []
  history?: never
}
