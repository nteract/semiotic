import type { Datum } from "../charts/shared/datumTypes"
import { coerceDateLikeValue, detectDateAccessor } from "../charts/shared/temporalStrings"

// ── Accessor resolution ────────────────────────────────────────────────

/**
 * Compare accessor specifications by identity. String accessors compare by
 * value; function accessors compare by reference. Source text cannot establish
 * closure equivalence because captured bindings may differ.
 *
 * A new function accessor triggers derivation. Use a string or useCallback for
 * a stable accessor; bump accessorRevision when a stable function changes its
 * captured semantics.
 */
export function accessorsEquivalent<TDatum, TResult>(
  a: string | ((datum: TDatum, index?: number) => TResult) | undefined,
  b: string | ((datum: TDatum, index?: number) => TResult) | undefined
): boolean {
  // Value equality for strings, reference equality for functions, and correct
  // handling of `undefined`/type-mismatch all collapse to a single `===`.
  return a === b
}

export type CoercibleNumber = number | Date | string

export function resolveAccessor<T extends Record<string, unknown>>(
  accessor: string | ((d: T) => CoercibleNumber) | undefined,
  fallback: string
): (d: T) => number {
  if (typeof accessor === "function") return (d: T) => +accessor(d)
  const key = accessor || fallback
  return (d: T) => +(d[key] as number)
}

export function resolveRawAccessor<T extends Record<string, unknown>, TResult>(
  accessor: string | ((d: T) => TResult) | undefined,
  fallback: string
): (d: T) => TResult {
  if (typeof accessor === "function") return accessor
  const key = accessor || fallback
  return (d: T) => d[key] as TResult
}

export interface ResolvedXYXAccessor {
  getX: (d: Datum) => number
  xIsDate: boolean
  xTypeDetected: boolean
  unparseableStringSample?: string
}

/**
 * Resolve an XY frame's x/time accessor against sample rows, detecting whether
 * values are numeric or date-like and capturing the first non-numeric string
 * sample when every inspected row fails numeric/date parsing.
 */
export function resolveXYXAccessor(
  rows: Iterable<Datum>,
  accessor: string | ((d: Datum) => CoercibleNumber) | undefined,
  fallback: string,
): ResolvedXYXAccessor {
  const getRawX = resolveRawAccessor<Datum, unknown>(accessor, fallback)
  let xIsDate = false
  let xTypeDetected = false
  let unparseableStringSample: string | undefined
  for (const row of rows) {
    const raw = getRawX(row)
    const date = detectDateAccessor(raw)
    if (date !== undefined) {
      xIsDate = date
      xTypeDetected = true
      break
    }
    if (unparseableStringSample === undefined && typeof raw === "string" && raw.trim() !== "") {
      unparseableStringSample = raw
    }
  }
  const getX = xIsDate
    ? (d: Datum) => coerceDateLikeValue(getRawX(d))
    : (d: Datum) => +(getRawX(d) as number)
  return { getX, xIsDate, xTypeDetected, unparseableStringSample }
}

/** Dev-only warning when a continuous XY chart receives categorical x strings. */
export function warnNonNumericXValue(
  chartType: string,
  accessor: string | ((d: Datum) => CoercibleNumber) | undefined,
  sample: string,
): void {
  // Plain `process.env.NODE_ENV` so consumer bundlers can strip dev-only code.
  if (process.env.NODE_ENV === "production") return
  if (chartType === "custom" || chartType === "heatmap") return
  const label = typeof accessor === "string" ? `xAccessor "${accessor}"` : "xAccessor"
  console.warn(
    `[semiotic] StreamXYFrame (${chartType}): ${label} resolved to non-numeric string values (e.g. "${sample}"), so no marks can be plotted. ` +
      `Pass numbers, Date objects, or ISO date strings (e.g. "2026-01-01") with xFormat for labels, or use BarChart / BumpChart for categorical x axes.`,
  )
}

export function resolveStringAccessor<T extends Record<string, unknown>>(
  accessor: string | ((d: T) => string) | undefined,
  fallback?: string
): ((d: T) => string) | undefined {
  if (typeof accessor === "function") return (d: T) => String(accessor(d))
  if (accessor) return (d: T) => String(d[accessor])
  if (fallback) return (d: T) => String(d[fallback])
  return undefined
}

/**
 * Resolve a `nodeLabel` accessor (string key or function) into a label
 * function, or `null` when unset — the network layout plugins' shared
 * convention for "no label configured" (as opposed to `resolveStringAccessor`'s
 * `undefined`). A string accessor falls back to `d.id` when the field is
 * missing/empty. Shared by the chord/force/sankey layout plugins; hierarchy
 * layouts use their own `resolveLabelFn` in `layouts/hierarchyUtils.ts`
 * instead, since a hierarchy scene node nests the original datum under
 * `.data` and must unwrap it before calling a user accessor.
 */
export function resolveLabelFn(
  nodeLabel: string | ((d: Datum) => string) | undefined
): ((d: Datum) => string) | null {
  if (!nodeLabel) return null
  if (typeof nodeLabel === "function") return nodeLabel
  return (d: Datum) => d[nodeLabel] || d.id
}

/**
 * Resolve a d3-force-style edge endpoint (`source`/`target`) to its node id.
 * Before a force/sankey/chord simulation resolves string ids into node
 * object references, an edge endpoint is `string | { id: string }`; this
 * reads the id either way. Shared by the chord/force/sankey layout plugins.
 */
export function resolveNodeRefId(ref: string | { id: string }): string {
  return typeof ref === "string" ? ref : ref.id
}
