import { describe, expect, it } from "vitest"
import { dataStateInkStyle, dataStateTintStyle } from "./dataStateSurface"

describe("dataStateTintStyle", () => {
  it("gives a settled or unset surface the neutral background and no border", () => {
    expect(dataStateTintStyle("settled", "#06c")).toEqual({ background: "transparent", border: 0 })
    expect(dataStateTintStyle(undefined, "#06c", { neutral: "#eee" })).toEqual({ background: "#eee", border: 0 })
    expect(dataStateTintStyle(null, "#06c", { neutral: "#eee", neutralActive: "#ddd", active: true }))
      .toEqual({ background: "#ddd", border: 0 })
  })

  it("tints a pending surface with 13% of the accent, stronger while active, through a CSS variable", () => {
    expect(dataStateTintStyle("pending", "#06c")).toEqual({
      background: "var(--semiotic-data-state-pending-background, color-mix(in srgb, #06c 13%, transparent))",
      border: "var(--semiotic-data-state-pending-border, 0)",
    })
    expect(dataStateTintStyle("pending", "#06c", { active: true }).background)
      .toBe("var(--semiotic-data-state-pending-background, color-mix(in srgb, #06c 22%, transparent))")
  })

  it("draws a projection as a lighter tint with a dashed outline, through CSS variables", () => {
    expect(dataStateTintStyle("projected", "var(--accent, #06c)")).toEqual({
      background: "var(--semiotic-data-state-projected-background, color-mix(in srgb, var(--accent, #06c) 8%, transparent))",
      border: "var(--semiotic-data-state-projected-border, 1px dashed var(--accent, #06c))",
    })
  })

  it("returns background and border for every state", () => {
    for (const state of ["settled", "pending", "projected", undefined] as const) {
      expect(Object.keys(dataStateTintStyle(state, "#06c"))).toEqual(expect.arrayContaining(["background", "border"]))
    }
  })
})

describe("dataStateInkStyle", () => {
  it("fills a settled or unset bar with the solid color", () => {
    expect(dataStateInkStyle("settled", "#06c")).toEqual({ background: "#06c" })
    expect(dataStateInkStyle(undefined, "#06c")).toEqual({ background: "#06c" })
  })

  it("fills a pending bar at half strength", () => {
    expect(dataStateInkStyle("pending", "#06c")).toEqual({
      background: "var(--semiotic-data-state-pending-ink, color-mix(in srgb, #06c 50%, transparent))"
    })
  })

  it("fills a projected bar in dashes, as a projected line is drawn", () => {
    expect(dataStateInkStyle("projected", "#06c")).toEqual({
      background: "var(--semiotic-data-state-projected-ink, repeating-linear-gradient(90deg, #06c 0 4px, transparent 4px 8px))"
    })
  })
})
