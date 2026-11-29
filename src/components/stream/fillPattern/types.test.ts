import { describe, expect, it } from "vitest"
import {
  fillPatternBackdropStyle,
  fillPatternColor,
  resolveFillPattern
} from "./types"

describe("resolveFillPattern", () => {
  it("resolves the grid preset to whole 3 px squares on a 4 px pitch", () => {
    expect(resolveFillPattern("grid")).toMatchObject({
      shape: "square",
      pitchX: 4,
      pitchY: 4,
      size: 3,
      opacity: 1,
      shade: null,
      backgroundOpacity: 0,
      density: null,
      fit: "whole",
      anchorX: "auto",
      anchorY: "auto",
      motion: null,
      snap: true
    })
  })

  it.each([undefined, null, "none", false, 7, [], "stripes"])(
    "treats %j as no pattern",
    (spec) => {
      expect(resolveFillPattern(spec)).toBeNull()
    }
  )

  it("scales pitch and size together", () => {
    expect(resolveFillPattern({ pitch: 2.5, size: 1.375, scale: 4 })).toMatchObject({
      pitchX: 10,
      pitchY: 10,
      size: 5.5
    })
  })

  it("accepts a separate pitch per axis", () => {
    expect(resolveFillPattern({ pitch: [4, 6] })).toMatchObject({ pitchX: 4, pitchY: 6 })
  })

  it("falls back to defaults for unusable numbers", () => {
    expect(resolveFillPattern({ pitch: -3, size: Number.NaN, scale: 0 })).toMatchObject({
      pitchX: 4,
      size: 3
    })
  })

  it("drops a density that keeps every cell", () => {
    expect(resolveFillPattern({ density: 1 })!.density).toBeNull()
    expect(resolveFillPattern({ density: { from: 1, to: 1 } })!.density).toBeNull()
  })

  it("normalizes a density ramp", () => {
    expect(resolveFillPattern({ density: { from: 2, to: -1, direction: "right" } })!.density).toEqual({
      from: 1,
      to: 0,
      direction: "right",
      order: "ordered",
      edge: false
    })
    expect(resolveFillPattern({ density: 0.4 })!.density).toMatchObject({ from: 0.4, to: 0.4 })
  })

  it("keeps a per-cell recipe apart from the shape", () => {
    const cell = () => ({ color: "red" })
    const resolved = resolveFillPattern({ cell })!
    expect(resolved.cellFn).toBe(cell)
    expect(resolved.shape).toBe("square")
  })

  it("gives equal descriptors equal keys and different ones different keys", () => {
    const key = (pattern: object) => resolveFillPattern(pattern)!.key
    expect(key({ pitch: 4 })).toBe(key({ pitch: 4 }))
    expect(key({ pitch: 4 })).not.toBe(key({ pitch: 5 }))
    expect(key({ cell: () => null })).not.toBe(key({ cell: () => null }))
  })

  it("returns the same resolved object for the same descriptor", () => {
    const pattern = { pitch: 6 }
    expect(resolveFillPattern(pattern)).toBe(resolveFillPattern(pattern))
  })
})

describe("pattern colors", () => {
  const grid = resolveFillPattern("grid")!

  it("takes the mark's fill unless the pattern names a color", () => {
    expect(fillPatternColor(grid, { fill: "#123456" })).toBe("#123456")
    expect(fillPatternColor(resolveFillPattern({ color: "red" })!, { fill: "#123456" })).toBe("red")
  })

  it("falls back when the mark has no paintable fill", () => {
    expect(fillPatternColor(grid, { fill: "none" }, "gray")).toBe("gray")
    expect(fillPatternColor(grid, { fill: { type: "hatch" } }, "gray")).toBe("gray")
  })

  it("replaces the solid fill with nothing by default", () => {
    const style = { fill: "#123456", fillOpacity: 0.7, stroke: "#000", fillPattern: "grid" as const }
    const backdrop = fillPatternBackdropStyle(style, grid)
    expect(backdrop).toMatchObject({ fill: "none", stroke: "#000" })
    expect(backdrop.fillPattern).toBeUndefined()
    expect(style.fill).toBe("#123456")
  })

  it("tints the backdrop with the mark's color when asked", () => {
    const pattern = resolveFillPattern({ backgroundOpacity: 0.1 })!
    expect(fillPatternBackdropStyle({ fill: "#123456" }, pattern)).toMatchObject({
      fill: "#123456",
      fillOpacity: 0.1
    })
    const explicit = resolveFillPattern({ background: "#fff", backgroundOpacity: 0.5 })!
    expect(fillPatternBackdropStyle({ fill: "#123456" }, explicit)).toMatchObject({
      fill: "#fff",
      fillOpacity: 0.5
    })
  })

  it("reuses the backdrop for the same style object", () => {
    const style = { fill: "#123456" }
    expect(fillPatternBackdropStyle(style, grid)).toBe(fillPatternBackdropStyle(style, grid))
  })
})
