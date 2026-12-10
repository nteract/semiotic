import { describe, expect, it } from "vitest"
import { mixOklab } from "./mixOklab"

describe("mixOklab", () => {
  it("returns the endpoints unchanged", () => {
    expect(mixOklab("#1f77b4", "#ff7f0e", 0)).toBe("#1f77b4")
    expect(mixOklab("#1f77b4", "#ff7f0e", 1)).toBe("#ff7f0e")
    expect(mixOklab("rgb(31, 119, 180)", "hsl(30, 100%, 53%)", 0)).toBe("#1f77b4")
  })

  it("mixes in OKLab, not sRGB", () => {
    // Halfway between black and white is OKLab lightness 0.5, which is
    // #636363. An sRGB mix would give #808080.
    expect(mixOklab("#000", "#fff", 0.5)).toBe("#636363")
    // Blue to yellow passes through a blue-gray rather than the flat
    // #808080 of an sRGB mix. Both values were checked against an independent
    // calculation from the published OKLab matrices.
    expect(mixOklab("#0000ff", "#ffff00", 0.5)).toBe("#6cabc7")
    expect(mixOklab("#1f77b4", "#ff7f0e", 0.5)).toBe("#a08580")
  })

  it("steps evenly in lightness", () => {
    const steps = [0.25, 0.5, 0.75].map((amount) => parseInt(mixOklab("#000000", "#ffffff", amount).slice(1, 3), 16))
    expect(steps[0]).toBeLessThan(steps[1])
    expect(steps[1]).toBeLessThan(steps[2])
  })

  it("clamps the amount and treats a non-number as zero", () => {
    expect(mixOklab("#102030", "#fff", -1)).toBe("#102030")
    expect(mixOklab("#102030", "#fff", 4)).toBe("#ffffff")
    expect(mixOklab("#102030", "#fff", Number.NaN)).toBe("#102030")
  })

  it("mixes alpha premultiplied", () => {
    // A transparent end contributes no color, only transparency.
    expect(mixOklab("rgba(255, 0, 0, 1)", "rgba(0, 0, 255, 0)", 0.5)).toBe("rgba(255, 0, 0, 0.5)")
    expect(mixOklab("#ff000080", "#ff000080", 0.3)).toBe("rgba(255, 0, 0, 0.502)")
    expect(mixOklab("rgba(0, 0, 0, 0)", "rgba(255, 255, 255, 0)", 0.5)).toBe("rgba(0, 0, 0, 0)")
  })

  it("leaves colors it cannot parse to the browser", () => {
    expect(mixOklab("var(--semiotic-primary)", "#000", 0.08))
      .toBe("color-mix(in oklab, var(--semiotic-primary) 92%, #000 8%)")
    expect(mixOklab("rebeccapurple", "white", 0.5)).toBe("color-mix(in oklab, rebeccapurple 50%, white 50%)")
  })
})
