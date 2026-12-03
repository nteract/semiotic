export type TransferFormat = "semiotic-static" | "semiotic-json" | "vega-lite"
export interface TransferPlot { width: number; height: number }
export interface TransferLabels { title?: string; xLabel?: string; yLabel?: string; seriesLabel?: string }
export interface TransferLineRow { id: string; x?: number | null; y?: number | null }
export interface TransferBarRow { id: string; category: string; value?: number | null }
interface StaticBase { version: 3; plot: TransferPlot; labels?: TransferLabels }
export type TransferChart = StaticBase & (
  | { chart: "line"; rows: TransferLineRow[] }
  | { chart: "bar"; rows: TransferBarRow[] }
)
export interface TransferDiagnostic { code: string; path: string; severity: "warning" | "error"; message: string }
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
export function chartFromArrow(table: DecodedArrowTable, options: { plot?: TransferPlot; labels?: TransferLabels } & (
  | { chart: "line"; fields: LineFields }
  | { chart: "bar"; fields: BarFields }
)): TransferResult<TransferChart>

export interface SuggestedTable { columns: string[]; rows: Array<{ id: string; cells: Array<string | number | boolean | null> }> }
export type SuggestedView = { reasons: string[]; caveats: string[] } & (
  | { component: "LineChart" | "BarChart"; request: TransferChart }
  | { component: "Table"; table: SuggestedTable }
)
export interface SuggestionResponse { suggestions: SuggestedView[]; diagnostics: TransferDiagnostic[] }
export function suggestChartViews(options: {
  rows: readonly Record<string, unknown>[]
  audience?: "visual" | "screen-reader" | "agent"
  plot?: TransferPlot
} & (
  | { intent: "trend"; fields: LineFields }
  | { intent: "compare-categories"; fields: BarFields }
  | { intent: "lookup"; fields: ChartColumns }
)): SuggestionResponse
