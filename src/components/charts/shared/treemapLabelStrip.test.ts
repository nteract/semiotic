import { describe, expect, it } from "vitest"
import { treemapLabelStrip } from "./treemapLabelStrip"

describe("treemapLabelStrip", () => {
  it("keeps the strip on top when flat", () => {
    expect(treemapLabelStrip(undefined, 20)).toEqual({ paddingTop: 20 })
    expect(treemapLabelStrip(null, 20)).toEqual({ paddingTop: 20 })
  })

  it("moves the strip to the bottom edge, nearest the viewer, in perspective", () => {
    expect(treemapLabelStrip("isometric", 20)).toEqual({ paddingBottom: 20 })
    expect(treemapLabelStrip({ type: "dimetric" }, 20)).toEqual({ paddingBottom: 20 })
  })

  it("keeps the strip on top in a perspective that faces the top edge", () => {
    expect(treemapLabelStrip({ type: "isometric", rotation: 180 }, 20)).toEqual({ paddingTop: 20 })
  })

  it("passes a per-container strip function through to the chosen edge", () => {
    const strip = (_: unknown, depth: number) => (depth === 1 ? 20 : 0)
    expect(treemapLabelStrip("isometric", strip)).toEqual({ paddingBottom: strip })
    expect(treemapLabelStrip(undefined, strip)).toEqual({ paddingTop: strip })
  })

  it("passes nothing when no strip is set", () => {
    expect(treemapLabelStrip("isometric", undefined)).toEqual({})
  })
})
