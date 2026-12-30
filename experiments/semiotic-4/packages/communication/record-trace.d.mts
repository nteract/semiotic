export type RecordId = string | number
type Field<D, V> = (keyof D & string) | ((row: D, index: number) => V)
export type Omission = "filtered" | "missingValue" | "unmatched"
  /** Left out of a live window: no time, not yet released, too late for a window that is drawn, or no window drawn. */
  | "missingTime" | "held" | "late" | "noWindow"
  /** In a row that a ranking left out. */
  | "belowCut"
export type Reduction = "sum" | "mean" | "count" | "median" | "min" | "max"

export interface TraceOptions<D extends object> {
  /** A distinct ID per record, shared with every chart to link. Defaults to `id`. */
  id?: Field<D, RecordId>
  /** The row a record belongs to. A list of fields gives a compound ID, as a link between two nodes has. */
  by: Field<D, RecordId> | readonly Field<D, RecordId>[]
  /** Required unless counting. A record with no value is reported, not read as zero. */
  value?: Field<D, number | null | undefined>
  aggregate?: Reduction
  unit: string
  /** The version of the ledger these totals were read from. */
  revision: number
  /** When present, every other record is reported as filtered. */
  includeIds?: readonly RecordId[]
  /** The rows that exist. A record of any other row is reported as unmatched. */
  rows?: readonly RecordId[]
  /** Give each group the sum of absolute totals, the whole a share is read against. */
  share?: boolean
}
export interface TraceGroup {
  markId: RecordId
  category: RecordId
  series?: string
  keys?: RecordId[]
  value: number
  sourceIds: RecordId[]
  /** The rows joined at the last step, one level down from this group. */
  rowIds?: RecordId[]
  meanDivisor?: number
  denominator?: number
  /** The records that decide a median, minimum or maximum, with every tie. */
  witnessIds?: RecordId[]
  /** The span of a live window. A partial one can still grow. */
  window?: { start: number; end: number; partial: boolean }
  /** Its place among `of` rows. Ties share the better rank. */
  rank?: number
  of?: number
}
/** `category` is null for a record in several windows, or in none. */
export type TraceInput = { sourceId: RecordId; category: RecordId | null; series?: string; value: number | null
  /** The rows a joined record passes through, outermost first. */
  via?: RecordId[] } &
  ({ markId: RecordId; markIds?: never; omission?: never } | { markIds: RecordId[]; markId?: never; omission?: never } |
    { omission: Omission; markId?: never; markIds?: never })
/** Plain JSON. It names every record, so share it only with readers who may see them. */
export interface RecordTrace {
  revision: number
  unit: string
  aggregate: Reduction | "identity"
  /** The reductions below this one, after a join. */
  through?: string[]
  /** The unit of the rows a joined trace reads, when a count above them has its own. */
  rowUnit?: string
  inputs: TraceInput[]
  groups: TraceGroup[]
  /** Declared rows with no records. They may be drawn, and link to nothing. */
  empty?: RecordId[]
}
interface Followed { recordId: RecordId; revision: number; value: number | null; category: RecordId | null; via?: RecordId[] }
export type FollowedRecord =
  | { status: "unknown"; recordId: RecordId; revision: number }
  | Followed & { status: "omitted"; reason: Omission }
  | Followed & { status: "counted"; unit: string; aggregate: RecordTrace["aggregate"]; groups: TraceGroup[]
    /** The only one. Absent when overlapping windows count the record more than once. */
    group?: TraceGroup }

export interface WindowTraceOptions<D extends object> {
  /** The frame on screen: `(await line.push([])).scene`. The line needs `aggregate.contributors`. */
  scene: { chart: string; rows: readonly object[]; series?: readonly string[]
    ingestion?: { latestEventTime: number | null; releasedThrough: number | null; held: number; lateCount: number } }
  /** The observation ID given to the line. Defaults to `id`. */
  id?: Field<D, string>
  /** Series key on the ledger. Defaults to 'series' for a named line. */
  series?: Field<D, string>
  /** Milliseconds or a Date, as given to the line. */
  time: Field<D, number | Date | null | undefined>
  value: Field<D, number | null | undefined>
  /** The line's `aggregate.stat`. Defaults to `mean`, as it does there. */
  aggregate?: Exclude<Reduction, "median">
  unit: string
  revision: number
  /** The line's `eventTime.lateness` in milliseconds. */
  lateness?: number
}
export interface RankOptions {
  /** The order of a sorted bar chart. Defaults to `value-desc`. */
  sort?: "value-asc" | "value-desc" | "magnitude-asc" | "magnitude-desc"
  /** Keep this many rows. */
  limit?: number
  /** Name one more row for all the others. Its value is worked out from their records. */
  rest?: RecordId
}

export function traceRecords<D extends object>(data: readonly D[], options: TraceOptions<D>): RecordTrace
export function traceWindows<D extends object>(data: readonly D[], options: WindowTraceOptions<D>): RecordTrace
export function rankTrace(trace: RecordTrace, options?: RankOptions): RecordTrace
export function joinTraces(outer: RecordTrace, inner: RecordTrace): RecordTrace
export function readTrace(trace: RecordTrace): {
  recordsOf(rowId: RecordId): RecordId[]
  follow(recordId: RecordId): FollowedRecord
}
