/**
 * Tests for the `trend` annotation handler — specifically the
 * ordinal-frame branch that projects category-index regression
 * output back through the band scale. The XY branch is exercised
 * implicitly by the docs LiveExample on Scatterplot/BubbleChart.
 */
import { describe, it, expect } from "vitest"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { scaleLinear } from "d3-scale"
import { createDefaultAnnotationRules } from "./annotationRules"
import type { AnnotationContext } from "../../realtime/types"

// Simple linear scales for tests — d3 scales would work but we don't
// need their interpolation: a function that maps domain → range is
// the entire shape the trend handler reads.
function makeLinearScale(domain: [number, number], range: [number, number]) {
  return scaleLinear().domain(domain).range(range)
}

// Band-style category-name → pixel-center scale, mirroring
// OrdinalSVGOverlay's `oCentered`. Stable category order is implied
// by the input map.
function makeBandScale(centers: Record<string, number>) {
  type AnnotationAxisScale = NonNullable<NonNullable<AnnotationContext["scales"]>["x"]>
  return ((name: string) => centers[name]) as unknown as AnnotationAxisScale
}

const rules = createDefaultAnnotationRules("ordinal")

describe("trend annotation — ordinal frame", () => {
  // Vertical projection: categories on x (band scale), values on y
  // (linear). Trend regresses (categoryIndex, value) and projects
  // back through scale.x for x-pixel and scale.y for y-pixel.
  describe("vertical projection", () => {
    const ctx: AnnotationContext = {
      data: [
        { cat: "Q1", value: 10 },
        { cat: "Q2", value: 20 },
        { cat: "Q3", value: 30 },
        { cat: "Q4", value: 40 },
      ],
      xAccessor: "cat",
      yAccessor: "value",
      frameType: "ordinal",
      projection: "vertical",
      width: 400,
      height: 200,
      scales: {
        x: makeBandScale({ Q1: 50, Q2: 150, Q3: 250, Q4: 350 }),
        y: makeLinearScale([0, 50], [200, 0]), // inverted Y (typical SVG)
      },
    }

    it("renders a trend polyline through ordinal categories", () => {
      const result = rules({ type: "trend", method: "linear" }, 0, ctx)
      expect(result).not.toBeNull()
      const html = renderToStaticMarkup(result as React.ReactElement)
      expect(html).toContain("<polyline")
      // Linear regression on (0,10),(1,20),(2,30),(3,40) is y = 10x + 10.
      // First trend point: index 0 → x = scaleX("Q1") = 50, y = scaleY(10) = 160.
      // Last: index 3 → x = scaleX("Q4") = 350, y = scaleY(40) = 40.
      expect(html).toContain("50,160")
      expect(html).toMatch(/350,(?:40|39\.9+)/)
    })

    it("renders a label at the line's right end when label is set", () => {
      const result = rules({ type: "trend", method: "linear", label: "Trend" }, 0, ctx)
      const html = renderToStaticMarkup(result as React.ReactElement)
      expect(html).toContain("Trend")
    })
  })

  // AnnotationContext accessors follow screen axes in both live and static
  // ordinal frames: horizontal x reads values, while y reads categories.
  describe("horizontal projection", () => {
    const ctx: AnnotationContext = {
      data: [
        { cat: "Low", value: 10 },
        { cat: "Mid", value: 20 },
        { cat: "High", value: 30 },
      ],
      xAccessor: "value",
      yAccessor: "cat",
      frameType: "ordinal",
      projection: "horizontal",
      width: 400,
      height: 300,
      scales: {
        // Scales follow the same axes: x is linear, y centers categories.
        x: makeLinearScale([0, 30], [0, 400]),
        y: makeBandScale({ Low: 100, Mid: 150, High: 200 }),
      },
    }

    it("regresses against the value axis and projects categories through scale.y", () => {
      const result = rules({ type: "trend", method: "linear" }, 0, ctx)
      expect(result).not.toBeNull()
      const html = renderToStaticMarkup(result as React.ReactElement)
      expect(html).toContain("<polyline")
      // Regression input: (catIdx=0, value=10), (1, 20), (2, 30). The
      // perfect fit is value = 10*idx + 10. First trend point: idx=0
      // → scaleY("Low")=100, value=10 → scaleX(10)=133.33. Last:
      // idx=2 → scaleY("High")=200, value=30 → scaleX(30)=400.
      expect(html).toMatch(/133\.\d+,100/)
      expect(html).toContain("400,200")
    })
  })

  // The trend handler reads `data[xAccessor]` / `data[yAccessor]`
  // with string keys. When the chart's user accessor is a function,
  // StreamOrdinalFrame bakes the resolved value under a synthetic
  // string key (via `annotationAccessorResolver`) and forwards that
  // synthetic key as the annotation context's xAccessor — so this
  // handler works against the synthetic-keyed shape uniformly.
  // This test pins the integration: a synthetic key correctly
  // surfaces into the trend regression path.
  describe("function accessor → synthetic key path", () => {
    const ctx: AnnotationContext = {
      // What StreamOrdinalFrame produces when categoryAccessor is
      // function-valued: synthetic keys, baked values.
      data: [
        { __semiotic_resolvedO: "Q1", __semiotic_resolvedR: 10 },
        { __semiotic_resolvedO: "Q2", __semiotic_resolvedR: 20 },
        { __semiotic_resolvedO: "Q3", __semiotic_resolvedR: 30 },
      ],
      xAccessor: "__semiotic_resolvedO",
      yAccessor: "__semiotic_resolvedR",
      frameType: "ordinal",
      projection: "vertical",
      width: 400,
      height: 200,
      scales: {
        x: makeBandScale({ Q1: 50, Q2: 200, Q3: 350 }),
        y: makeLinearScale([0, 50], [200, 0]),
      },
    }

    it("regresses through synthetic-keyed annotation data", () => {
      const result = rules({ type: "trend", method: "linear" }, 0, ctx)
      expect(result).not.toBeNull()
      const html = renderToStaticMarkup(result as React.ReactElement)
      expect(html).toContain("<polyline")
      // First trend point: idx=0 → x=50, y=10 → 160. Last:
      // idx=2 → x=350, y=30 → 80.
      expect(html).toContain("50,160")
      expect(html).toContain("350,80")
    })
  })

  describe("LOESS on ordinal frames", () => {
    const ctx: AnnotationContext = {
      data: [
        { cat: "A", value: 5 },
        { cat: "B", value: 8 },
        { cat: "C", value: 6 },
        { cat: "D", value: 12 },
        { cat: "E", value: 10 },
      ],
      xAccessor: "cat",
      yAccessor: "value",
      frameType: "ordinal",
      projection: "vertical",
      width: 500,
      height: 300,
      scales: {
        x: makeBandScale({ A: 50, B: 150, C: 250, D: 350, E: 450 }),
        y: makeLinearScale([0, 15], [300, 0]),
      },
    }

    it("produces a smoothed polyline through every category", () => {
      const result = rules({ type: "trend", method: "loess", bandwidth: 0.5 }, 0, ctx)
      expect(result).not.toBeNull()
      const html = renderToStaticMarkup(result as React.ReactElement)
      expect(html).toContain("<polyline")
      // 5 input points → 5 trend points → polyline spans 5 x,y pairs.
      const pointsAttr = html.match(/points="([^"]*)"/)?.[1] ?? ""
      const segments = pointsAttr.trim().split(/\s+/)
      expect(segments.length).toBe(5)
    })
  })

  describe("polynomial fits", () => {
    const xyRules = createDefaultAnnotationRules("xy")
    const data = Array.from({ length: 5 }, (_, x) => ({
      x,
      y: 2 * x * x + 3 * x + 4,
    }))
    const ctx: AnnotationContext = {
      data,
      xAccessor: "x",
      yAccessor: "y",
      frameType: "xy",
      width: 200,
      height: 200,
      scales: {
        x: makeLinearScale([0, 200], [0, 200]),
        y: makeLinearScale([0, 200], [0, 200]),
      },
    }

    it("renders mathematically correct quadratic points", () => {
      const result = xyRules(
        { type: "trend", method: "polynomial", order: 2 },
        0,
        ctx
      )
      const html = renderToStaticMarkup(result as React.ReactElement)
      const points = html.match(/points="([^"]+)"/)![1].split(" ").map((p) => p.split(",").map(Number))
      expect(points).toHaveLength(5)
      points.forEach(([x, y], i) => {
        expect(x).toBe(i)
        expect(y).toBeCloseTo(2 * i * i + 3 * i + 4, 10)
      })
    })

    it("labels the last retained upper bound of a sorted, filtered envelope", () => {
      const result = xyRules({
        type: "envelope", label: "Interval", upperAccessor: "hi", lowerAccessor: "lo",
        filter: (d: { time: number }) => d.time !== 3,
      }, 0, {
        ...ctx,
        xAccessor: "time",
        data: [
          { time: 2, lo: 7, hi: 18 },
          { time: 1, lo: 3, hi: 10 },
          { time: 3, lo: 2, hi: 23 },
          { time: 4, hi: 40 },
        ],
      })
      const html = renderToStaticMarkup(result as React.ReactElement)
      expect(html).toContain('d="M1,10L2,18L2,7L1,3Z"')
      expect(html).toContain('<text x="6" y="14"')
      expect(html).not.toContain("<polyline")
    })

    it("labels the forecast center even for a single step with nonzero uncertainty", () => {
      const result = xyRules(
        { type: "forecast", steps: 1, label: "Prediction", strokeColor: "#de1234" },
        0,
        { ...ctx, data: [{ x: 0, y: 3 }, { x: 1, y: 3 }, { x: 2, y: 9 }] }
      )
      const html = renderToStaticMarkup(result as React.ReactElement)
      expect(html).toContain('points="2,8 3,11"')
      expect(html).toContain('<text x="7" y="7" fill="#de1234"')
    })

    it("preserves polynomial equation ordering in forecast annotations", () => {
      const result = xyRules(
        { type: "forecast", method: "polynomial", order: 2, steps: 2 },
        0,
        ctx
      )
      const html = renderToStaticMarkup(result as React.ReactElement)
      const points = html.match(/points="([^"]+)"/)![1].split(" ").map((p) => p.split(",").map(Number))
      expect(points).toHaveLength(3)
      points.forEach(([x, y], i) => {
        expect(x).toBe(i + 4)
        expect(y).toBeCloseTo([48, 69, 94][i], 10)
      })
    })
  })

  describe("guards", () => {
    const baseCtx: AnnotationContext = {
      xAccessor: "cat",
      yAccessor: "value",
      frameType: "ordinal",
      projection: "vertical",
      width: 200,
      height: 200,
      scales: {
        x: makeBandScale({ A: 50, B: 150 }),
        y: makeLinearScale([0, 100], [200, 0]),
      },
    }

    it("returns null when fewer than 2 data points", () => {
      const ctx = { ...baseCtx, data: [{ cat: "A", value: 1 }] }
      expect(rules({ type: "trend" }, 0, ctx)).toBeNull()
    })

    it("returns null when scales aren't available", () => {
      const ctx = { ...baseCtx, data: [{ cat: "A", value: 1 }, { cat: "B", value: 2 }], scales: null }
      expect(rules({ type: "trend" }, 0, ctx)).toBeNull()
    })
  })
})
