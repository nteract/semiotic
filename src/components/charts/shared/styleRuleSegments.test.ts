import { describe, expect, it } from "vitest"
import { collectXBreakpoints, makeXStyleSegments, withSegmentX } from "./styleRuleSegments"
import { makeXYRuleContext, resolveStyleRules, type StyleRule } from "./styleRules"

describe("collectXBreakpoints", () => {
  it("collects the operands of x-axis thresholds, sorted and unique", () => {
    const rules: StyleRule[] = [
      { when: { axis: "x", gte: 30 }, style: {} },
      { when: { axis: "x", lt: 10 }, style: {} },
      { when: { axis: "x", within: [10, 20] }, style: {} },
      { when: { axis: "x", outside: [5, 30] }, style: {} },
      { when: { axis: "x", gt: 20, lte: 40 }, style: {} }
    ]
    expect(collectXBreakpoints(rules)).toEqual([5, 10, 20, 30, 40])
  })

  it("ignores rules that name no x position", () => {
    const rules: StyleRule[] = [
      { style: {} },
      { when: true, style: {} },
      { when: (d) => d.x > 3, style: {} },
      { when: { axis: "y", gte: 3 }, style: {} },
      { when: { field: "x", gte: 3 }, style: {} },
      { when: { gte: 3 }, style: {} },
      { when: { axis: "x", eq: 3 }, style: {} },
      { when: { axis: "x", in: [1, 2] }, style: {} }
    ]
    expect(collectXBreakpoints(rules)).toEqual([])
    expect(collectXBreakpoints(undefined)).toEqual([])
  })

  it("reads a Date operand as epoch milliseconds and drops unusable ones", () => {
    const now = new Date(Date.UTC(2026, 5, 1))
    const rules = [
      { when: { axis: "x", gte: now }, style: {} },
      { when: { axis: "x", lt: Number.NaN }, style: {} }
    ] as unknown as StyleRule[]
    expect(collectXBreakpoints(rules)).toEqual([now.getTime()])
  })
})

describe("withSegmentX", () => {
  it("overrides only x, and only when a segment asks", () => {
    const context = { value: 4, x: 1, y: 4, category: "a" }
    expect(withSegmentX(context, undefined)).toBe(context)
    expect(withSegmentX(context, 9)).toEqual({ value: 4, x: 9, y: 4, category: "a" })
  })
})

describe("makeXStyleSegments", () => {
  const context = makeXYRuleContext("x", "y")
  const rules: StyleRule[] = [
    { when: { field: "kind", eq: "wide" }, style: { strokeWidth: 4 } },
    { when: { axis: "x", gte: 5 }, style: { fillPattern: "grid", strokeDasharray: "6 4" } }
  ]
  const styleFn = (d: Record<string, unknown>, _group?: string, segmentX?: number) => ({
    fill: "blue",
    ...resolveStyleRules(d, rules, withSegmentX(context(d), segmentX))
  })

  it("is undefined when no rule splits the series", () => {
    expect(makeXStyleSegments([rules[0]], styleFn)).toBeUndefined()
    expect(makeXStyleSegments(undefined, styleFn)).toBeUndefined()
  })

  it("styles each part by the cascade at that part's x", () => {
    const segments = makeXStyleSegments(rules, styleFn)!
    expect(segments.breakpoints).toEqual([5])
    const sample = { x: 0, y: 1, kind: "wide" }
    // The sample datum sits before the threshold; the part decides.
    expect(segments.styleAt(sample, "a", 2)).toEqual({ fill: "blue", strokeWidth: 4 })
    expect(segments.styleAt(sample, "a", 8)).toEqual({
      fill: "blue",
      strokeWidth: 4,
      fillPattern: "grid",
      strokeDasharray: "6 4"
    })
  })
})

describe("x rules on a time axis", () => {
  const day = (n: number) => new Date(Date.UTC(2026, 0, n))
  const rules: StyleRule[] = [{ when: { axis: "x", gte: day(3).getTime() }, style: { fill: "red" } }]

  it("compares Date x values as epoch milliseconds", () => {
    const context = makeXYRuleContext("date", "value")
    expect(context({ date: day(4), value: 1 }).x).toBe(day(4).getTime())
    expect(resolveStyleRules({}, rules, context({ date: day(4), value: 1 }))).toEqual({ fill: "red" })
    expect(resolveStyleRules({}, rules, context({ date: day(2), value: 1 }))).toEqual({})
  })

  it("leaves numeric and string x values as they were", () => {
    const context = makeXYRuleContext("x", "y")
    expect(context({ x: 7, y: 1 }).x).toBe(7)
    expect(context({ x: "7", y: 1 }).x).toBe(7)
    // Date strings are not parsed here: a per-point rule on string dates
    // still sees no x. A series split is unaffected, since each part is
    // evaluated at its own numeric x.
    expect(context({ x: "2026-01-04", y: 1 }).x).toBeUndefined()
    expect(context({ y: 1 }).x).toBeUndefined()
    expect(context({ x: new Date(Number.NaN), y: 1 }).x).toBeUndefined()
  })
})
