import { describe, it, expect, vi, afterEach } from "vitest"
import {
  accessorsEquivalent,
  resolveAccessor,
  resolveStringAccessor,
} from "./accessorUtils"
import { resolveXYXAccessor } from "./xyAccessors"
import { PipelineStore } from "./PipelineStore"
import type { Datum } from "../charts/shared/datumTypes"

describe("accessorsEquivalent", () => {
  it("returns true for identical string accessors", () => {
    expect(accessorsEquivalent("value", "value")).toBe(true)
  })

  it("returns false for different string accessors", () => {
    expect(accessorsEquivalent("x", "y")).toBe(false)
  })

  it("returns true for the same function reference", () => {
    const fn = (d: Datum) => d.x
    expect(accessorsEquivalent(fn, fn)).toBe(true)
  })

  it("returns FALSE for distinct functions with identical source (identity semantics)", () => {
    // Two inline arrows with the same source text are still different objects.
    // Source-text equality (the old behaviour) treated these as equivalent,
    // which retained stale derived state against a genuinely new accessor.
    const fn1 = (d: Datum) => d.value
    const fn2 = (d: Datum) => d.value
    expect(accessorsEquivalent(fn1, fn2)).toBe(false)
  })

  it("returns false for functions with different source", () => {
    const fn1 = (d: Datum) => d.x
    const fn2 = (d: Datum) => d.y
    expect(accessorsEquivalent(fn1, fn2)).toBe(false)
  })

  it("returns FALSE for same-source closures that capture different values (the correctness bug)", () => {
    // `.toString()` is identical for both — the source text is the same — but
    // they compute different results. Identity comparison catches this; the old
    // source-text comparison did not, which was the P0 correctness bug.
    const makeAccessor = (mult: number) => (d: Datum) => (d.value as number) * mult
    const times1 = makeAccessor(1)
    const times10 = makeAccessor(10)
    expect(times1.toString()).toBe(times10.toString())
    expect(accessorsEquivalent(times1, times10)).toBe(false)
  })

  it("returns false for string vs function", () => {
    expect(accessorsEquivalent("value", (d: Datum) => d.value)).toBe(false)
  })

  it("returns true for both undefined", () => {
    expect(accessorsEquivalent(undefined, undefined)).toBe(true)
  })

  it("returns false for undefined vs string", () => {
    expect(accessorsEquivalent(undefined, "x")).toBe(false)
  })

  it("returns false for undefined vs function", () => {
    expect(accessorsEquivalent(undefined, (d: Datum) => d.x)).toBe(false)
  })
})

describe("resolveAccessor", () => {
  it("resolves a string accessor to a getter function", () => {
    const get = resolveAccessor("price", "x")
    expect(get({ price: 42 })).toBe(42)
  })

  it("uses fallback when accessor is undefined", () => {
    const get = resolveAccessor(undefined, "x")
    expect(get({ x: 10 })).toBe(10)
  })

  it("wraps a function accessor with numeric coercion", () => {
    const get = resolveAccessor((d: Datum) => d.val, "x")
    expect(get({ val: "5" })).toBe(5)
  })
})

describe("resolveStringAccessor", () => {
  it("resolves a string accessor to a string getter", () => {
    const get = resolveStringAccessor("name", "id")!
    expect(get({ name: "Alice" })).toBe("Alice")
  })

  it("uses fallback when accessor is undefined", () => {
    const get = resolveStringAccessor(undefined, "id")!
    expect(get({ id: 42 })).toBe("42")
  })

  it("returns undefined when both accessor and fallback are undefined", () => {
    expect(resolveStringAccessor(undefined)).toBeUndefined()
  })

  it("wraps a function accessor with the same string coercion as a key", () => {
    const get = resolveStringAccessor((d: Datum) => d.label)!
    expect(get({ label: "alpha" })).toBe("alpha")
    expect(get({ label: null })).toBe("null")
    expect(get({})).toBe("undefined")
  })
})

describe("resolveXYXAccessor and non-numeric x dev warning", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("captures an unparseable string sample when all rows have categorical x values", () => {
    const resolved = resolveXYXAccessor(
      [{ month: "Jan", revenue: 4200 }, { month: "Feb", revenue: 5800 }],
      "month",
      "x",
    )
    expect(resolved.xTypeDetected).toBe(false)
    expect(resolved.unparseableStringSample).toBe("Jan")
  })

  it("detects numeric, numeric string, Date, and ISO date string x values without reporting an unparseable sample", () => {
    expect(resolveXYXAccessor([{ x: 1 }], "x", "x").xTypeDetected).toBe(true)
    expect(resolveXYXAccessor([{ x: "12" }], "x", "x").xTypeDetected).toBe(true)
    expect(resolveXYXAccessor([{ x: new Date("2026-01-01") }], "x", "x")).toMatchObject({
      xIsDate: true,
      xTypeDetected: true,
    })
    expect(resolveXYXAccessor([{ x: "2026-01-01" }], "x", "x")).toMatchObject({
      xIsDate: true,
      xTypeDetected: true,
    })
  })

  it("uses the active streaming prop and limits the warning to unsupported values", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const store = new PipelineStore({
      chartType: "waterfall", windowSize: 10, windowMode: "sliding", arrowOfTime: "right",
      extentPadding: 0, timeAccessor: "month", xAccessor: "x",
    })
    store.ingest({ inserts: [{ month: "Jan", x: 1, value: 3 }], bounded: false })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toContain('timeAccessor "month"')
    expect(warn.mock.calls[0][0]).not.toContain("no marks")
    expect(resolveXYXAccessor([{ x: "Jan" }, { x: 1 }], "x", "x").unparseableStringSample).toBeUndefined()
  })

  it("warns once per PipelineStore when continuous XY chart receives categorical x strings", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const store = new PipelineStore({
      chartType: "line",
      xAccessor: "month",
      yAccessor: "revenue",
      windowSize: 100,
      windowMode: "sliding",
      arrowOfTime: "right",
      extentPadding: 0,
    })
    store.ingest({
      inserts: [
        { month: "Jan", revenue: 4200 },
        { month: "Feb", revenue: 5800 },
      ],
      bounded: true,
    })
    store.ingest({
      inserts: [
        { month: "Mar", revenue: 5200 },
        { month: "Apr", revenue: 7100 },
      ],
      bounded: true,
    })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toContain('xAccessor "month"')
    expect(warn.mock.calls[0][0]).toContain('"Jan"')
    expect(warn.mock.calls[0][0]).toContain("BarChart")
  })

  it("does not warn for numeric x, ISO date strings, or heatmap/custom chartTypes", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const numericStore = new PipelineStore({
      chartType: "line",
      xAccessor: "month",
      yAccessor: "revenue",
      windowSize: 100,
      windowMode: "sliding",
      arrowOfTime: "right",
      extentPadding: 0,
    })
    numericStore.ingest({ inserts: [{ month: 1, revenue: 4200 }], bounded: true })
    numericStore.ingest({ inserts: [{ month: "2026-01-01", revenue: 4200 }], bounded: true })

    for (const chartType of ["custom", "heatmap", "line"] as const) {
      const store = new PipelineStore({
        chartType, windowSize: 10, windowMode: "sliding", arrowOfTime: "right", extentPadding: 0,
        ...(chartType === "line" && { customLayout: () => ({ nodes: [] }) }),
      })
      store.ingest({ inserts: [{ x: "Jan", y: 42 }], bounded: true })
    }

    expect(warn).not.toHaveBeenCalled()
  })
})
