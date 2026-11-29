import { describe, expect, it, vi } from "vitest"
import { resolveStyleRules, type StyleRule } from "../charts/shared/styleRules"
import {
  DATA_STATE_LOOKS,
  dataStateLook,
  dataStateMarkKind,
  expandDataState,
  isDataStateLook,
  paintStyleOf,
  type DataStateLooks
} from "./dataStateStyle"
import { SHADED_FILL_PATTERN } from "./fillPattern/types"
import type { Style } from "./types"

const look = (style: Style, kind: Parameters<typeof expandDataState>[1], looks?: DataStateLooks) =>
  expandDataState(style, kind, looks).style
/** Preserve rule precedence through the same spread a chart uses. */
const ruled = (...rules: StyleRule[]): Style =>
  resolveStyleRules({}, rules, { value: undefined }) as Style

/**
 * A look set with nothing in common with the defaults, standing in for a
 * consumer's own design: it proves the table is read, not what it contains.
 */
const TRIANGLES = { cell: "triangle", pitch: 8, size: 6, opacity: { from: 0.2, to: 1, direction: "down" } } as const
const CUSTOM: DataStateLooks = {
  pending: {
    fill: { fillPattern: TRIANGLES, fillOpacity: 0.1 },
    line: { strokeOpacity: 0.2, strokeLinecap: "square" }
  },
  projected: { point: { radius: 0.5, strokeWidth: 4, stroke: "mark" } }
}

describe("which look a mark type takes", () => {
  it("draws shapes with an interior as fills", () => {
    for (const type of ["rect", "area", "wedge", "boxplot", "violin", "trapezoid", "circle", "arc", "bezier", "ribbon", "geoarea"]) {
      expect(dataStateMarkKind(type, {})).toBe("fill")
    }
  })

  it("draws lines as lines and point marks as points", () => {
    expect(dataStateMarkKind("line", {})).toBe("line")
    expect(dataStateMarkKind("point", {})).toBe("point")
    expect(dataStateMarkKind("symbol", {})).toBe("point")
  })

  it("reads a connector or a curved edge by whether it has a fill", () => {
    expect(dataStateMarkKind("connector", { fill: "#3366ff" })).toBe("fill")
    expect(dataStateMarkKind("connector", { fill: "none", stroke: "#3366ff" })).toBe("line")
    expect(dataStateMarkKind("curved", { stroke: "#3366ff" })).toBe("line")
  })

  it("has no look for pictograms, heat cells and candlesticks", () => {
    for (const type of ["glyph", "heatcell", "candlestick", undefined]) {
      expect(dataStateMarkKind(type, {})).toBeNull()
    }
  })
})

describe("the default looks", () => {
  const base: Style = { fill: "#3366ff" }

  it("leaves settled data as it is, without the token", () => {
    const style = look({ ...base, dataState: "settled" }, "fill")
    expect(style).toEqual({ fill: "#3366ff", dataState: undefined })
  })

  it("draws a pending fill as a shaded grid that pulses, over a faint interior", () => {
    expect(look({ ...base, dataState: "pending" }, "fill")).toMatchObject({
      fill: "#3366ff", fillPattern: "pulse", fillOpacity: 0.3
    })
  })

  it("draws a projected fill as a still shaded grid with a dashed outline in its own color", () => {
    expect(look({ ...base, dataState: "projected" }, "fill")).toMatchObject({
      fill: "#3366ff", fillPattern: SHADED_FILL_PATTERN, fillOpacity: 0,
      stroke: "#3366ff", strokeWidth: 1, strokeDasharray: "4 4"
    })
  })

  it("fades a pending line and dashes a projected one", () => {
    const line: Style = { stroke: "#3366ff", strokeWidth: 2 }
    expect(look({ ...line, dataState: "pending" }, "line")).toMatchObject({ stroke: "#3366ff", strokeOpacity: 0.5 })
    expect(look({ ...line, dataState: "projected" }, "line")).toMatchObject({
      stroke: "#3366ff", strokeWidth: 2, strokeDasharray: "4 4"
    })
  })

  it("draws a pending point faint, a projected one light with a dashed outline", () => {
    const pending = expandDataState({ ...base, dataState: "pending" }, "point")
    expect(pending.style).toMatchObject({ fill: "#3366ff", fillOpacity: 0.5 })
    expect(pending.radius).toBe(1)
    const projected = expandDataState({ ...base, dataState: "projected" }, "point")
    expect(projected.style).toMatchObject({
      fill: "#3366ff", fillOpacity: 0.2, stroke: "#3366ff", strokeWidth: 1, strokeDasharray: "2 2"
    })
  })

  it("covers every state and mark kind", () => {
    for (const state of ["settled", "pending", "projected"] as const) {
      expect(Object.keys(DATA_STATE_LOOKS[state]).sort()).toEqual(["fill", "line", "point"])
    }
  })

  it("drops the token from a mark with no look, and changes nothing else", () => {
    expect(look({ fill: "#3366ff", stroke: "#111", dataState: "projected" }, null)).toEqual({
      fill: "#3366ff", stroke: "#111", dataState: undefined
    })
  })
})

describe("a theme's looks", () => {
  const base: Style = { fill: "#3366ff" }

  it("replaces a default look for that state and mark type, whole", () => {
    expect(dataStateLook("pending", "fill", CUSTOM)).toBe(CUSTOM.pending!.fill)
    const pending = look({ ...base, dataState: "pending" }, "fill", CUSTOM)
    expect(pending).toMatchObject({ fill: "#3366ff", fillPattern: TRIANGLES, fillOpacity: 0.1 })
    expect(pending.strokeDasharray).toBeUndefined()
  })

  it("keeps the defaults for every state and mark type it leaves out", () => {
    expect(look({ ...base, dataState: "projected" }, "fill", CUSTOM))
      .toEqual(look({ ...base, dataState: "projected" }, "fill"))
    expect(look({ stroke: "#3366ff", dataState: "projected" }, "line", CUSTOM).strokeDasharray).toBe("4 4")
  })

  it("can resize a point and restyle a line", () => {
    const point = expandDataState({ ...base, dataState: "projected" }, "point", CUSTOM)
    expect(point.radius).toBe(0.5)
    expect(point.style).toMatchObject({ stroke: "#3366ff", strokeWidth: 4 })
    expect(look({ stroke: "#3366ff", dataState: "pending" }, "line", CUSTOM))
      .toMatchObject({ strokeOpacity: 0.2, strokeLinecap: "square" })
  })

  it("can give settled data a look too", () => {
    const looks: DataStateLooks = { settled: { fill: { fillOpacity: 0.9 } } }
    expect(look({ ...base, dataState: "settled" }, "fill", looks).fillOpacity).toBeCloseTo(0.9)
  })

  it("caches per table, so two tables on one page never share an expansion", () => {
    const style: Style = { ...base, dataState: "pending" }
    const custom = expandDataState(style, "fill", CUSTOM)
    expect(expandDataState(style, "fill", CUSTOM)).toBe(custom)
    expect(expandDataState(style, "fill")).not.toBe(custom)
    expect(expandDataState(style, "fill").style.fillPattern).toBe("pulse")
  })

  it("still lets keys the rules set win", () => {
    const style = { ...ruled({ style: { dataState: "projected", strokeWidth: 1 } }), fill: "#3366ff" }
    expect(expandDataState(style, "point", CUSTOM).style.strokeWidth).toBe(1)
  })
})

describe("how a look meets the mark's own style", () => {
  it("multiplies opacities the mark already has", () => {
    expect(look({ fill: "#3366ff", fillOpacity: 0.8, dataState: "pending" }, "point").fillOpacity).toBeCloseTo(0.4)
    expect(look({ stroke: "#3366ff", strokeOpacity: 0.5, dataState: "pending" }, "line").strokeOpacity).toBeCloseTo(0.25)
  })

  it("treats its stroke width as a minimum", () => {
    expect(look({ fill: "#3366ff", strokeWidth: 3, dataState: "projected" }, "fill").strokeWidth).toBe(3)
    expect(look({ fill: "#3366ff", strokeWidth: 0.5, dataState: "projected" }, "fill").strokeWidth).toBe(1)
  })

  it("outlines in the mark's fill, replacing a chart's default stroke", () => {
    // A treemap cell's default stroke is the surface color: not the author's.
    expect(look({ fill: "#3366ff", stroke: "#ffffff", dataState: "projected" }, "fill").stroke).toBe("#3366ff")
  })

  it("keeps a texture, dash or cap the style already names", () => {
    const own = look({
      fill: "#3366ff", fillPattern: { pitch: 6 }, strokeDasharray: "2 2", dataState: "projected"
    }, "fill")
    expect(own.fillPattern).toEqual({ pitch: 6 })
    expect(own.strokeDasharray).toBe("2 2")
    expect(look({ fill: "#3366ff", fillPattern: "none", dataState: "pending" }, "fill").fillPattern).toBe("none")
    const capped = look({ stroke: "#3366ff", strokeLinecap: "butt", dataState: "pending" }, "line", CUSTOM)
    expect(capped.strokeLinecap).toBe("butt")
  })

  it("recolors with fill: the state is drawn in whatever color the mark has", () => {
    expect(look({ fill: "#888888", dataState: "projected" }, "point")).toMatchObject({ fill: "#888888", stroke: "#888888" })
  })

  it("leaves a mark with a hatch or pattern fill alone, and says so once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const hatch = { type: "hatch" as const, stroke: "#333" }
    expect(look({ fill: hatch, dataState: "projected" }, "fill")).toEqual({ fill: hatch, dataState: undefined })
    look({ fill: { type: "hatch" as const }, dataState: "pending" }, "fill")
    expect(warn.mock.calls.filter((call) => String(call[0]).includes("dataState"))).toHaveLength(1)
    warn.mockRestore()
  })
})

describe("keys the style rules set win over the look", () => {
  it("keeps rule results within the public token and JSON contract", () => {
    const result = ruled({ style: { dataState: "projected", stroke: "#111" } })
    expect(JSON.parse(JSON.stringify(result))).toEqual({ dataState: "projected", stroke: "#111" })
    expect(ruled({ style: { dataState: "projected" } }).dataState).toBe("projected")
    expect(ruled({ style: { dataState: "projected", stroke: "#111", strokeWidth: 3 } }).dataState)
      .toBe("projected")
    // Set by a different rule than the state: still the author's.
    expect(ruled({ style: { fillOpacity: 0.9 } }, { style: { dataState: "pending" } }).dataState)
      .toBe("pending")
  })

  it("keeps the author's stroke, width and opacities", () => {
    const style = { ...ruled({ style: { dataState: "projected", stroke: "#111111", strokeWidth: 0.5 } }), fill: "#3366ff" }
    expect(look(style, "fill")).toMatchObject({ stroke: "#111111", strokeWidth: 0.5, strokeDasharray: "4 4" })
    // `strokeOpacity` is a mark style key, set here from a style function.
    const pending = { ...ruled({ style: () => ({ dataState: "pending", fillOpacity: 0.9, strokeOpacity: 1 }) }), fill: "#3366ff" }
    expect(look(pending, "fill").fillOpacity).toBe(0.9)
    expect(look({ ...pending, stroke: "#3366ff" }, "line").strokeOpacity).toBe(1)
  })

  it("keeps an explicit rule fill when the theme draws an empty interior", () => {
    const style = ruled({ style: { dataState: "pending", fill: "blue" } })
    expect(look(style, "fill", { pending: { fill: { fill: "none" } } }).fill).toBe("blue")
  })

  it("lets a rule switch a projection's outline off", () => {
    const style = { ...ruled({ style: { dataState: "projected", stroke: "none" } }), fill: "#3366ff" }
    expect(look(style, "fill")).toMatchObject({ stroke: "none", fillPattern: SHADED_FILL_PATTERN })
  })

  it("lets a later rule reset the state", () => {
    const reset = ruled({ style: { dataState: "projected" } }, { style: { dataState: "settled" } })
    expect(reset.dataState).toBe("settled")
    expect(look({ ...reset, fill: "#3366ff" }, "fill")).toEqual({ fill: "#3366ff", dataState: undefined })
  })

  it("leaves styles with no state untouched", () => {
    expect(ruled({ style: { fill: "#3366ff", stroke: "#111" } })).toEqual({ fill: "#3366ff", stroke: "#111" })
  })
})

describe("caching", () => {
  it("returns one look per style object and mark kind", () => {
    const style: Style = { fill: "#3366ff", dataState: "projected" }
    expect(expandDataState(style, "fill")).toBe(expandDataState(style, "fill"))
    expect(expandDataState(style, "point")).not.toBe(expandDataState(style, "fill"))
    expect(expandDataState(style, "point").style.strokeDasharray).toBe("2 2")
  })

  it("follows a fade that rewrites the mark's opacity in place", () => {
    const style: Style = { fill: "#3366ff", opacity: 0, dataState: "pending" }
    expect(look(style, "fill").opacity).toBe(0)
    style.opacity = 0.6
    expect(look(style, "fill").opacity).toBe(0.6)
  })

  it("knows a state's look from an ordinary style", () => {
    const style: Style = { fill: "#3366ff", dataState: "pending" }
    expect(isDataStateLook(look(style, "fill"))).toBe(true)
    expect(isDataStateLook(style)).toBe(false)
    expect(isDataStateLook(look({ fill: "#3366ff", dataState: "settled" }, "fill"))).toBe(false)
  })

  it("resolves a node's paint style, or hands back a style with no state", () => {
    const plain: Style = { fill: "#3366ff" }
    expect(paintStyleOf({ type: "rect", style: plain })).toBe(plain)
    expect(paintStyleOf({ type: "line", style: { stroke: "#3366ff", dataState: "projected" } }).strokeDasharray).toBe("4 4")
    expect(paintStyleOf({ type: "connector", style: { fill: "#3366ff", dataState: "pending" } }, "fill").fillPattern).toBe("pulse")
    expect(paintStyleOf({ type: "connector", style: { fill: "#3366ff", dataState: "pending" } }, "fill", CUSTOM).fillPattern).toBe(TRIANGLES)
    expect(paintStyleOf({})).toEqual({})
  })
})
