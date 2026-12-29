export type AnswerId = number | string
export type AnswerCell = number | string | null
export type AnswerBasis = "render" | "aggregate" | "layout" | "projection"
export interface AnswerObservationCounts { retained: number; counted: number; omitted: number }
export interface AnswerPresentation { geometry: "committed-target"; presentedRevision: number; paused: boolean }
export interface AnswerMeasure { id: string; label: string; scope: string; origin: "network-report" | "physics-projection" }
export interface AnswerBin { dimensions: Array<{ field: string; label: string }>; count: number; aggregation: "count" | "sum" | "mean" }
export interface AnswerWindow {
  start: number
  end: number
  count: number
  partial: boolean
  sampleRange?: { minimum: number; maximum: number }
}
export type AnswerShape =
  | { kind: "point"; x: number; y: number; radius: number }
  | { kind: "rect"; x: number; y: number; width: number; height: number }

export type ChartQuestion =
  | { kind: "overview" }
  | { kind: "table" }
  | { kind: "lookup"; id: AnswerId }
  | { kind: "compare"; left: AnswerId; right: AnswerId; column: 0 | 1 }
  | { kind: "extreme"; column: 0 | 1; operation: "min" | "max" }
  | { kind: "window-threshold"; id: AnswerId; threshold: number; quantifier: "any" | "all" }

export interface ChartAnswerRequest {
  sourceId: string
  expectedRevision?: number | null
  /**
   * The dataset the caller is looking at. A replacement can repeat a revision
   * number, and a paused chart can draw one generation while its rows already
   * come from the next. A source that reports no generation never matches.
   */
  expectedGeneration?: number
  question: ChartQuestion
}

export interface AnswerLink {
  id: string
  source: string
  target: string
  value: number
  startTime?: number
  endTime?: number
}

export type AnswerRelationships =
  | { kind: "hierarchy"; ancestors: string[]; children: string[] }
  | { kind: "node"; id: string; links: AnswerLink[] }
  | { kind: "link"; link: AnswerLink }

type AnswerDataState = "pending" | "projected"

export interface AnswerSceneRow {
  id: AnswerId
  rowIndex: number
  cells: readonly [AnswerCell, AnswerCell]
  shape: AnswerShape | null
  missing: readonly string[]
  details?: ({ relationships: AnswerRelationships } | { category: string }
    | { category?: string; size: number | null; sizeLabel: string; coincident: number | null }
    | { barTrace: { revision: number; unit: string
        inputs: readonly { sourceId: string; value: number }[] } & (
          { aggregate: "sum" | "mean" | "count" } |
          { aggregate: "sum" | "mean" | "count" | "identity"; category: string; series: string; denominator?: number }
        ) }
    | { window: AnswerWindow } |
    { bin: AnswerBin } | { change: { before: number; after: number } }
    | { dataState: AnswerDataState }) & { dataState?: AnswerDataState }
}

export interface AnswerScene {
  version: 1
  sourceRevision: number | null
  /** The dataset that supplied the rows, including replacements awaiting presentation. */
  sourceGeneration?: number
  table: {
    offset: number
    nextOffset: number | null
    totalRows: number
    columns: readonly [string, string]
    rows: readonly AnswerSceneRow[]
  }
  evidence: {
    component: string
    basis?: AnswerBasis
    scope?: string
    observations?: AnswerObservationCounts
    presentation?: AnswerPresentation
    measure?: AnswerMeasure
    ariaLabel: string
    sourceRowCount: number
    drawnRowCount: number
    omittedRowCount: number
    markCount: number
  }
}

export interface AnswerOwner {
  semanticScene(offset: number, limit: number): AnswerScene | Promise<AnswerScene>
  state?(): { generation: number; sourceRevision?: number | null }
}

export type ChartAnswerStatus = "answered" | "stale-source" | "incomplete" | "not-found" | "non-numeric" | "no-plotted-values"
export interface AnswerAnnotation { type: "callout"; pointId: AnswerId; label: string }
export interface AnswerBarChart {
  version: 4
  chart: "bar"
  plot: { width: number; height: number }
  title: string
  axes: { x: { label: string }; y: { label: string } }
  rows: Array<{ id: string; category: string; value: number }>
  styleRules?: Array<{ when: { field: "id"; eq: string }; style: { dataState: AnswerDataState } }>
}
export interface ChartAnswer {
  version: 1
  source: { id: string; revision: number | null; component: string; basis: AnswerBasis; generation?: number }
  question: ChartQuestion
  status: ChartAnswerStatus
  text: string
  coverage: { offset: number; observedRows: number; totalRows: number; complete: boolean }
  evidence: { scope: string; drawnRowCount: number; omittedRowCount: number; markCount: number;
    observations?: AnswerObservationCounts; presentation?: AnswerPresentation; measure?: AnswerMeasure }
  table: { columns: [string, string]; rows: Array<AnswerSceneRow & { plotted: boolean }> }
  citations: Array<{ id: AnswerId; rowIndex: number; cells: [AnswerCell, AnswerCell]; plotted: boolean; dataState?: AnswerDataState; relationships?: AnswerRelationships }>
  comparison?: { relation: "less" | "equal" | "greater"; difference: number | null }
  /** `tiedRows` counts every row with the value. `citations` lists the first eight of them. */
  extreme?: { value: number; tiedRows: number }
  threshold?: { exceeded: boolean; window: Required<AnswerWindow> }
  chart: AnswerBarChart | null
  annotations: AnswerAnnotation[]
}

export function answerChart(page: AnswerScene, request: ChartAnswerRequest): ChartAnswer
export function observeChartAnswer(owner: AnswerOwner, request: ChartAnswerRequest, options?: {
  pageSize?: number; maxRows?: number; signal?: AbortSignal
}): Promise<ChartAnswer>
export interface LinkedAnswerSource {
  reading(): {
    readonly scope: string
    page(view: string, offset: number, limit: number): Promise<AnswerScene | null>
    isCurrent(): boolean
    members(view: string, id: AnswerId): readonly AnswerId[] | undefined
  } | null
}
export type LinkedAnswers<View extends string = string> =
  | { status: "answered"; scope: string; answers: Record<View, ChartAnswer & { status: "answered" }>
      isCurrent(): boolean
      members(view: string, id: AnswerId): readonly AnswerId[] | undefined }
  | { status: "stale-source"; view?: View }
  | { status: Exclude<ChartAnswerStatus, "answered" | "stale-source">; view: View }
/**
 * Read the displayed revisions together. Each view has its own row budget.
 * Tables must fit in full. A failure withholds the entire set of answers.
 */
export function observeLinkedAnswers<View extends string>(
  links: LinkedAnswerSource, questions: Record<View, ChartQuestion>,
  options?: { pageSize?: number; maxRows?: number; signal?: AbortSignal }
): Promise<LinkedAnswers<View>>
/**
 * `current` is the page the answer was read from. For an answer observed over
 * several pages (`coverage.observedRows` exceeds one page), pass those pages
 * in order from the first row.
 */
export function resolveAnswerAnnotation(previous: ChartAnswer, current: AnswerScene | readonly AnswerScene[],
  source: string | { id: string; generation?: number }): AnswerAnnotation[]
export function verifyChartAnswer(previous: unknown, current: AnswerScene | readonly AnswerScene[],
  source: string | { id: string; generation?: number }): boolean
/**
 * Paints the callouts of an answered question. Any other status leaves the
 * chart as it was and returns `applied: false`. The owner receives the
 * answer's revision and, when the source reports one, its generation.
 */
export function annotateChartAnswer(owner: AnswerOwner & {
  setAnswerAnnotations(notes: readonly AnswerAnnotation[], revision: number, generation?: number): Promise<boolean>
}, request: ChartAnswerRequest, options?: { pageSize?: number; maxRows?: number; signal?: AbortSignal }
): Promise<{ answer: ChartAnswer; applied: boolean }>
