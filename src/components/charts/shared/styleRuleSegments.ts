/**
 * X-axis style segments for series marks.
 *
 * A line or area is one mark per series, so a rule cannot restyle part of it
 * the way it restyles one bar among many. A declarative x-axis threshold
 * (`{ axis: "x", gte: now }`) names a position along the series instead: its
 * operands become breakpoints, and the series is drawn as one part per
 * interval, each styled by the ordinary rule cascade evaluated at an x inside
 * that part.
 */
import type { Datum } from "./datumTypes"
import type { StyleRule, StyleRuleContext } from "./styleRules"
import type { Style } from "../../stream/types"
import type { XStyleSegments } from "../../stream/xySceneBuilders/areaSegments"

/** A series style function that can be asked about one x position. */
export type SegmentStyleFn = (d: Datum, group?: string, segmentX?: number) => Datum

/**
 * The x positions where declarative `axis: "x"` thresholds change their
 * answer: the operands of `gt` / `gte` / `lt` / `lte` and both bounds of
 * `within` / `outside`. Predicates and `eq` / `ne` / `in` name no position
 * and contribute none. Sorted, unique, finite.
 */
export function collectXBreakpoints(
  rules: ReadonlyArray<StyleRule> | undefined
): number[] {
  const cuts = new Set<number>()
  const add = (operand: unknown) => {
    if (operand == null) return
    // `+` also reads a Date passed from JS as its epoch milliseconds.
    const value = +(operand as number)
    if (Number.isFinite(value)) cuts.add(value)
  }
  for (const rule of rules ?? []) {
    const when = rule.when
    if (!when || typeof when !== "object" || when.axis !== "x") continue
    add(when.gt)
    add(when.gte)
    add(when.lt)
    add(when.lte)
    if (Array.isArray(when.within)) when.within.forEach(add)
    if (Array.isArray(when.outside)) when.outside.forEach(add)
  }
  return Array.from(cuts).sort((a, b) => a - b)
}

/** A rule context whose `x` is the segment's position instead of the sample datum's. */
export function withSegmentX(
  context: StyleRuleContext,
  segmentX: number | undefined
): StyleRuleContext {
  return segmentX === undefined ? context : { ...context, x: segmentX }
}

/**
 * Breakpoints plus a per-part style resolver for a series style function, or
 * `undefined` when no rule splits the series — the frame then draws one mark
 * per series, exactly as before.
 */
export function makeXStyleSegments(
  rules: ReadonlyArray<StyleRule> | undefined,
  styleFn: SegmentStyleFn
): XStyleSegments | undefined {
  const breakpoints = collectXBreakpoints(rules)
  if (breakpoints.length === 0) return undefined
  return {
    breakpoints,
    styleAt: (sampleDatum, group, x) => styleFn(sampleDatum, group, x) as Style
  }
}
