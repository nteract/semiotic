/** Coordinates are plot-local CSS pixels. Links address rows in the same revision. */
export type SemanticShape = { kind: "point"; x: number; y: number; radius: number }
  | { kind: "rect"; x: number; y: number; width: number; height: number }
/** The same plot-local footprint for layout comparisons and answer anchors. */
export function semanticBox(shape: SemanticShape) {
  return shape.kind === "rect"
    ? { left: shape.x, top: shape.y, width: shape.width, height: shape.height }
    : { left: shape.x - shape.radius, top: shape.y - shape.radius, width: 2 * shape.radius, height: 2 * shape.radius }
}

export type SemanticNeighbors = Record<"previous" | "next" | "left" | "right" | "up" | "down", number | null>
export interface AnswerCallout { type: "callout"; pointId: string | number; label: string }
export interface PlacedAnnotation {
  id: string
  kind: string
  origin: "authored" | "answer" | "motion" | "unknown"
  text: string
  anchor: { x: number; y: number }
  pointId?: string | number
  placement: { side: string; x: number; y: number; width: number; height: number } | null
}
export interface PlacedAnnotationScene {
  status: "available" | "unavailable"
  scope: "placed-overlay"
  sourceRevision: number | null
  presentedRevision: number | null
  paused: boolean
  annotations: PlacedAnnotation[]
}
export interface SemanticBin { dimensions: Array<{ field: string; label: string }>; count: number; aggregation: "count" | "mean" | "sum" }
export interface SemanticPresentation { geometry: "committed-target"; presentedRevision: number; paused: boolean }
export interface SemanticMeasure { id: string; label: string; scope: string; origin: "network-report" | "physics-projection" }
export interface SemanticLink {
  id: string
  source: string
  target: string
  value: number
  startTime?: number
  endTime?: number
}

export type SemanticRelationships =
  | { kind: "hierarchy"; ancestors: string[]; children: string[] }
  | { kind: "node"; id: string; links: SemanticLink[] }
  | { kind: "link"; link: SemanticLink }

/** Contributing observations for one published bar, in reduction order. */
export interface BarContributionTrace {
  revision: number
  unit: string
  aggregate: "sum" | "mean" | "count"
  inputs: Array<{ sourceId: string; value: number }>
}

/** One cell, including explicit zero fills (no inputs). Normalized stacks retain the raw value. */
export interface MatrixBarTrace extends Omit<BarContributionTrace, "aggregate"> {
  category: string
  series: string
  aggregate: BarContributionTrace["aggregate"] | "identity"
  denominator?: number
}

export interface SemanticRow<Id extends string | number = string | number> {
  id: Id
  details?: ({ relationships: SemanticRelationships; inventory?: {
    opening: number; peak: number; closing: number; levels: Array<[time: number, held: number]>
  } } | { category: string }
    | { category?: string; size: number | null; sizeLabel: string; coincident: number | null }
    | { barTrace: BarContributionTrace | MatrixBarTrace }
    | { category?: string; window: { start: number; end: number; count: number; partial: boolean
    sampleRange?: { minimum: number; maximum: number }; sourceIds?: string[] } } |
    { bin: SemanticBin } | { change: { before: number; after: number } } |
    { dataState: "pending" | "projected" }) & { dataState?: "pending" | "projected" }
  rowIndex: number
  cells: [string | number | null, string | number | null]
  shape: SemanticShape | null
  missing: string[]
  navigation: SemanticNeighbors | null
}
/** A traced zero can still represent real observations at the baseline.
 * Keep empty fills and unrelated collapsed geometry out of record matching. */
export function isContributorReading(row: Pick<SemanticRow, "shape" | "cells" | "details">, explicitMembership = false) {
  const { shape } = row
  if (!shape) return false
  if (shape.kind === "point") return shape.radius > 0
  if (shape.width > 0 && shape.height > 0) return true
  if (!(shape.width === 0 && shape.height > 0 || shape.height === 0 && shape.width > 0)) return false
  const { details } = row
  if (row.cells?.[1] !== 0) return false
  // A declared mapping can supply the evidence behind an untraced zero.
  // An explicit fill from the solver always stays empty.
  return details && "barTrace" in details ? details.barTrace.inputs.length > 0 : explicitMembership
}

export interface SemanticEvidence {
  component: string
  frameType: "xy" | "ordinal" | "network" | "physics" | "geo"
  basis?: "render" | "aggregate" | "layout" | "projection"
  scope?: string
  observations?: { retained: number; counted: number; omitted: number }
  presentation?: SemanticPresentation
  measure?: SemanticMeasure
  status: "ok" | "empty"
  empty: boolean
  markCount: number
  markCountByType: Record<string, number>
  sourceRowCount: number
  drawnRowCount: number
  omittedRowCount: number
  width: number
  height: number
  plot: { x: number; y: number; width: number; height: number }
  xDomain?: [number, number]
  yDomain?: [number, number]
  annotationCount: number
  /** Intrinsic image decision. Mounted overlays are measured separately via annotationScene(). */
  direction?:
    | { status: "no-step" }
    | { status: "withheld"; from: string; to: string; reason: "hidden-stroke" | "thick-stroke" | "clearance" }
    | { status: "shown"; from: string; to: string; x: number; y: number }
  ariaLabel: string
  warnings: string[]
}
export interface SemanticScene<Id extends string | number = string | number> {
  version: 1
  sourceRevision: number | null
  /** The committed dataset. A paused view can still display the preceding generation. */
  sourceGeneration?: number
  firstMarkRow: number | null
  lastMarkRow: number | null
  table: {
    offset: number
    nextOffset: number | null
    totalRows: number
    columns: [string, string]
    rows: SemanticRow<Id>[]
    statistics: { count: number; min: number | null; max: number | null }[]
  }
  evidence: SemanticEvidence
}
export interface ChartWithEvidence<Id extends string | number = string | number> {
  svg: string
  evidence: SemanticEvidence
  semanticScene: SemanticScene<Id>
}
export function checkPage(offset: number, limit: number) {
  if (!Number.isInteger(offset) || offset < 0 || offset > 0xffffffff) throw new RangeError("Expected an unsigned 32-bit page offset")
  if (!Number.isInteger(limit) || limit < 1 || limit > 512) throw new RangeError("Expected a page size between 1 and 512")
}

/** Observe one committed source revision, one bounded page at a time. */
export async function* observeSemanticPages<Id extends string | number>(
    owner: { semanticScene(offset: number, limit: number): SemanticScene<Id> | Promise<SemanticScene<Id>>
      state?(): { generation: number; sourceRevision?: number | null } },
    options: { pageSize?: number; signal?: AbortSignal } = {}) {
  const limit = options.pageSize ?? 100
  checkPage(0, limit)
  const { generation, sourceRevision } = owner.state?.() ?? {}
  let revision: number | null | undefined
  let sourceGeneration: number | undefined
  let offset = 0
  for (;;) {
    options.signal?.throwIfAborted()
    const page = await owner.semanticScene(offset, limit)
    options.signal?.throwIfAborted()
    const current = owner.state?.()
    if ((revision !== undefined && (page.sourceRevision !== revision || page.sourceGeneration !== sourceGeneration)) ||
        current?.generation !== generation || current?.sourceRevision !== sourceRevision) {
      throw new Error("The chart changed during semantic observation")
    }
    revision = page.sourceRevision
    sourceGeneration = page.sourceGeneration
    yield page
    if (page.table.nextOffset === null) return
    offset = page.table.nextOffset
  }
}

/** Ordinary arrows follow the reading order. Shift+arrows follow each plotted axis. */
export function keyboardTarget(key: string, spatial: boolean, scene: SemanticScene, current?: SemanticRow) {
  const n = current?.navigation
  switch (key) {
    case "Home": return scene.firstMarkRow
    case "End": return scene.lastMarkRow
    case "ArrowRight": return n ? (spatial ? n.right : n.next) ?? current!.rowIndex : scene.firstMarkRow
    case "ArrowLeft": return n ? (spatial ? n.left : n.previous) ?? current!.rowIndex : scene.lastMarkRow
    case "ArrowDown": return n ? (spatial ? n.down : n.next) ?? current!.rowIndex : scene.firstMarkRow
    case "ArrowUp": return n ? (spatial ? n.up : n.previous) ?? current!.rowIndex : scene.lastMarkRow
    default: return undefined
  }
}
