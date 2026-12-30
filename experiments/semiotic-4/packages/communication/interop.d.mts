export * from "./metaphors.mjs"
export type TransferFormat = "semiotic-static" | "semiotic-json" | "vega-lite"
export interface TransferPlot { width: number; height: number }
/** The words a transferred chart carries: its title, the label of each axis and what its series are. */
export interface TransferFurniture { title?: string; axes?: { x?: { label: string }; y?: { label: string } }; seriesLabel?: string }
export interface TransferLineRow { id: string; x?: number | null; y?: number | null }
export interface TransferBarRow { id: string; category: string; value?: number | null }
interface StaticBase extends TransferFurniture { version: 4; plot: TransferPlot }
export type TransferChart = StaticBase & (
  | { chart: "line"; rows: TransferLineRow[] }
  | { chart: "bar"; rows: TransferBarRow[] }
)
export interface TransferDiagnostic {
  code: string; path: string; severity: "warning" | "error"; message: string
  /** First failing pair at nominal plot size, before responsive fitting. */
  witness?: { ids: [string, string]; separation: number; minimum: number; unit: "css-px" }
}
export interface TransferLoss { code: string; path: string; message: string; fields?: string[] }
interface TransferReport {
  provenance: { adapter: "semiotic4/communication"; sourceFormat: TransferFormat | "arrow-table" | "unknown"; targetFormat: TransferFormat | "unknown" }
  diagnostics: TransferDiagnostic[]
  lossReport: TransferLoss[]
}
export type TransferResult<T> = TransferReport & (
  | { status: "success" | "lossy"; artifact: T }
  | { status: "refused"; artifact?: never }
)

interface TranslateOptions { from: TransferFormat; to: TransferFormat; input: unknown; allowLoss?: boolean; idField?: string }
export function translateChart(options: TranslateOptions & { to: "semiotic-static" }): TransferResult<TransferChart>
export function translateChart(options: TranslateOptions & { to: "semiotic-json" }): TransferResult<string>
export function translateChart(options: TranslateOptions & { to: "vega-lite" }): TransferResult<Record<string, unknown>>
export function translateChart(options: TranslateOptions): TransferResult<TransferChart | string | Record<string, unknown>>

export interface ChartColumns { id?: string; x?: string; y?: string; category?: string; value?: string }
type LineFields = { id?: string; x: string; y: string }
type BarFields = { id?: string; category: string; value: string }
export interface DecodedArrowTable {
  readonly numRows: number
  readonly schema: { readonly fields: readonly { readonly name: string }[] }
  getChild(name: string): { readonly length?: number; get(index: number): unknown } | null | undefined
}
export function chartFromArrow(table: DecodedArrowTable, options: { plot?: TransferPlot } & TransferFurniture & (
  | { chart: "line"; fields: LineFields }
  | { chart: "bar"; fields: BarFields }
)): TransferResult<TransferChart>

export interface SuggestedTable { columns: string[]; rows: Array<{ id: string; cells: Array<string | number | boolean | null> }> }
export type SuggestedView = { reasons: string[]; caveats: string[] } & (
  | { component: "LineChart" | "BarChart"; request: TransferChart }
  | { component: "Table"; table: SuggestedTable }
)
export type SuggestionTask = "trend" | "compare-categories" | "lookup"
export interface SuggestionPolicy {
  possibleTasks?: readonly SuggestionTask[]
  questions?: 0 | 1 | 2 | 3 | 4
  continuity?: {
    pin: { readonly scope: string; readonly generation: number; readonly sourceRevision: number
      readonly id: string | number; readonly members: readonly (string | number)[]; readonly origin: "retained" | "declared" }
    source: { scope: string; generation: number; sourceRevision: number }
  }
}
export interface SuggestionDecision {
  possibleTasks: SuggestionTask[]; questions: number
  bestNow: SuggestedView["component"]; worstRegret: number; guaranteedRegret: number
  regretByQuestions: number[]; questionsToZero: number
  optima: { task: SuggestionTask; chart: SuggestedView["component"]; score: number }[]
  menu: SuggestedView["component"][]
  nextQuestion: { yes: SuggestionTask[]; no: SuggestionTask[]; remainingQuestions: number } | null
}
export interface SuggestionResponse {
  suggestions: Array<SuggestedView & { decision?: { losses: number[]; worstRegret: number
    worstTask: SuggestionTask; alternative: SuggestedView["component"] } }>
  diagnostics: TransferDiagnostic[]
  decision?: SuggestionDecision
}
export * from "./next-view.mjs"
export * from "./insights.mjs"
export type * from "./view-evidence.mjs"
export function suggestChartViews(options: import("./view-evidence.mjs").EvidenceRequest,
  interaction?: import("./view-evidence.mjs").EvidenceEngine): import("./view-evidence.mjs").EvidenceResponse
export function suggestChartViews(options: import("./next-view.mjs").MetaphorOptions): import("./next-view.mjs").MetaphorResponse
export function suggestChartViews(options: import("./insights.mjs").RateOptions): import("./insights.mjs").RateResponse
export function suggestChartViews<K extends import("./insights.mjs").PatternKind>(options: import("./insights.mjs").PatternOptions<K>): import("./insights.mjs").PatternResponse<K>
type CountFields = { plot: TransferPlot; idField: string; xField: string; aggregation: "count"
  data: Record<string, string | number>[] }
export interface AggregateSuggestionResponse {
  suggestions: Array<{ reasons: string[]; caveats: string[] } & (
    | { component: "Histogram"; request: CountFields & { x: { bins: number } } }
    | { component: "Heatmap"; request: CountFields & { x: { categories: string[] }
        yField: string; y: { categories: string[] } } }
    | { component: "WaterfallChart"; request: { plot: TransferPlot; connectors: true
        data: { id: string; category: string; value: number }[] } }
    | { component: "Table"; table: SuggestedTable }
  )>
  diagnostics: TransferDiagnostic[]
}
export function suggestChartViews(options: {
  rows: readonly Record<string, unknown>[]
  audience?: "visual" | "screen-reader" | "agent"
  plot?: TransferPlot
  decision?: never
} & (
  | { intent: "distribution"; fields: { id?: string; value: string } }
  | { intent: "distribution"; fields: LineFields }
  | { intent: "change-detection"; fields: { id?: string; category: string; delta: string } }
)): AggregateSuggestionResponse
export interface NetworkSuggestionResponse {
  suggestions: Array<{ reasons: string[]; caveats: string[] } & (
    | { component: "TreeDiagram" | "Treemap"; request: {
        nodes: { id: string; parent?: string; value?: number }[]; plot: TransferPlot
      } }
    | { component: "SankeyDiagram" | "ChordDiagram"; request: {
        nodes: { id: string }[]; edges: { id: string; source: string; target: string; value: number }[]; plot: TransferPlot
      } }
    | { component: "Table"; table: SuggestedTable }
  )>
  diagnostics: TransferDiagnostic[]
}
export function suggestChartViews(options: {
  rows: readonly Record<string, unknown>[]
  audience?: "visual" | "screen-reader" | "agent"
  plot?: TransferPlot
  decision?: never
} & (
  | { intent: "hierarchy"; fields: { id: string; parent: string; value?: string } }
  | { intent: "part-to-whole"; fields: { id: string; parent: string; value: string } }
  | { intent: "flow"; fields: { id?: string; source: string; target: string; value: string } }
)): NetworkSuggestionResponse

/** Ready to pass to a point mount. These requests use data, outside the static line/bar transfer grammar. */
export interface PointSuggestionResponse {
  /** Final step on the same undirected path in opposite source orders. */
  reversal?: { observed: [string, string]; reversed: [string, string] }
  suggestions: Array<{ reasons: string[]; caveats: string[] } & (
    | { component: "Scatterplot" | "ConnectedScatterplot"; request: {
        data: { id: string; x: number; y: number }[]; direction?: true; plot: TransferPlot
        axes: { x: { label: string }; y: { label: string } }
      } }
    | { component: "Table"; table: SuggestedTable }
  )>
  diagnostics: TransferDiagnostic[]
}
export function suggestChartViews(options: {
  rows: readonly Record<string, unknown>[]
  audience?: "visual" | "screen-reader" | "agent"
  plot?: TransferPlot
  decision?: never
} & (
  | { intent: "correlation"; fields: LineFields }
  | { intent: "change-detection"; fields: LineFields & { order: string } }
)): PointSuggestionResponse
export function suggestChartViews(options: {
  rows: readonly Record<string, unknown>[]
  audience?: "visual" | "screen-reader" | "agent"
  plot?: TransferPlot
} & (
  | { decision: SuggestionPolicy; fields: ChartColumns; intent?: never }
  | { intent: "trend"; fields: LineFields; decision?: never }
  | { intent: "compare-categories"; fields: BarFields; decision?: never }
  | { intent: "lookup"; fields: ChartColumns; decision?: never }
)): SuggestionResponse
