import * as React from "react"
import { describe, it, expect } from "vitest"
import { render } from "@testing-library/react"
import { composeChartAnnotations, hasNonEmptyFrameAnnotations, withFrameAnnotationProps } from "./frameAnnotationProps"
import { LineChart } from "../xy/LineChart"
import { AreaChart } from "../xy/AreaChart"
import { BarChart } from "../ordinal/BarChart"
import { GaugeChart } from "../ordinal/GaugeChart"
import { BumpChart } from "../xy/BumpChart"
import { TooltipProvider } from "../../store/TooltipStore"
import { renderChart } from "../../server/renderToStaticSVG"

describe("composeChartAnnotations", () => {
  const generatedBefore = [{ type: "trend", method: "linear" }]
  const generatedAfter = [{ type: "direct-label", label: "Series A" }]
  const topNote = { type: "y-threshold", value: 10, label: "Top" }
  const frameNote = { type: "y-threshold", value: 20, label: "Frame" }

  it("omits annotations when neither caller nor chart produced any", () => {
    expect(composeChartAnnotations(undefined, {})).toEqual({
      hasAnnotations: false,
      annotations: undefined,
    })
  })

  it("composes top-level annotations between generated layers", () => {
    expect(composeChartAnnotations([topNote], {}, generatedBefore, generatedAfter)).toEqual({
      hasAnnotations: true,
      annotations: [generatedBefore[0], topNote, generatedAfter[0]],
    })
  })

  it("preserves generated annotations when frameProps.annotations is non-empty", () => {
    expect(
      composeChartAnnotations(undefined, { annotations: [frameNote] }, generatedBefore, generatedAfter),
    ).toEqual({
      hasAnnotations: true,
      annotations: [generatedBefore[0], frameNote, generatedAfter[0]],
    })
  })

  it("lets non-empty frameProps.annotations replace top-level annotations while keeping generated ones", () => {
    expect(
      composeChartAnnotations([topNote], { annotations: [frameNote] }, generatedBefore, generatedAfter),
    ).toEqual({
      hasAnnotations: true,
      annotations: [generatedBefore[0], frameNote, generatedAfter[0]],
    })
  })

  it("clears all annotations (including generated ones) when frameProps.annotations is explicitly []", () => {
    expect(
      composeChartAnnotations([topNote], { annotations: [] }, generatedBefore, generatedAfter),
    ).toEqual({
      hasAnnotations: true,
      annotations: [],
    })
  })

  it("clears all annotations when frameProps.annotations is explicitly undefined", () => {
    expect(
      composeChartAnnotations([topNote], { annotations: undefined }, generatedBefore, generatedAfter),
    ).toEqual({
      hasAnnotations: true,
      annotations: undefined,
    })
  })

  it("detects non-empty frame annotations only when own enumerable array is non-empty", () => {
    expect(hasNonEmptyFrameAnnotations(undefined)).toBe(false)
    expect(hasNonEmptyFrameAnnotations({})).toBe(false)
    expect(hasNonEmptyFrameAnnotations({ annotations: [] })).toBe(false)
    expect(hasNonEmptyFrameAnnotations({ annotations: [frameNote] })).toBe(true)
  })

  it("preserves composed annotations in withFrameAnnotationProps when annotationsAlreadyComposed is true", () => {
    const composed = [frameNote, generatedAfter[0]]
    const out = withFrameAnnotationProps(
      { annotations: composed },
      { annotations: [frameNote] },
      false,
      true,
    )
    expect(out.annotations).toBe(composed)
  })
})

describe("frameProps.annotations preserves chart-generated annotations (CSR + SSR)", () => {
  const lineData = [
    { x: 1, y: 10, series: "Alpha" },
    { x: 2, y: 20, series: "Alpha" },
    { x: 3, y: 30, series: "Alpha" },
    { x: 1, y: 5, series: "Beta" },
    { x: 2, y: 12, series: "Beta" },
    { x: 3, y: 18, series: "Beta" },
  ]

  it("LineChart keeps directLabel alongside frameProps.annotations in CSR and SSR", () => {
    const props = {
      data: lineData,
      xAccessor: "x",
      yAccessor: "y",
      lineBy: "series",
      directLabel: true,
      width: 500,
      height: 300,
      frameProps: {
        annotations: [{ type: "y-threshold", value: 15, label: "Target" }],
      },
    }

    const { container } = render(
      <TooltipProvider>
        <LineChart {...props} />
      </TooltipProvider>,
    )
    const csrTexts = Array.from(container.querySelectorAll("svg text")).map((n) => n.textContent || "")
    expect(csrTexts.some((t) => t.includes("Alpha"))).toBe(true)
    expect(csrTexts.some((t) => t.includes("Beta"))).toBe(true)
    expect(csrTexts.some((t) => t.includes("Target"))).toBe(true)

    const svg = renderChart("LineChart", props)
    expect(svg).toContain("Alpha")
    expect(svg).toContain("Beta")
    expect(svg).toContain("Target")
  })

  it("AreaChart keeps forecast annotations alongside frameProps.annotations in SSR", () => {
    const areaData = Array.from({ length: 8 }, (_, i) => ({ x: i + 1, y: 10 + i * 5 }))
    const props = {
      data: areaData,
      xAccessor: "x",
      yAccessor: "y",
      forecast: { trainEnd: 6, steps: 2, label: "Projection" },
      width: 500,
      height: 300,
      frameProps: {
        annotations: [{ type: "y-threshold", value: 25, label: "Baseline" }],
      },
    }
    const { container } = render(
      <TooltipProvider>
        <AreaChart {...props} />
      </TooltipProvider>,
    )
    expect(container.querySelector("svg")).toBeTruthy()
    const svg = renderChart("AreaChart", props)
    expect(svg).toContain("Baseline")
    expect(svg).toContain("Projection")
  })

  it("BarChart keeps regression trend alongside frameProps.annotations in SSR", () => {
    const barData = [
      { cat: "Q1", val: 10 },
      { cat: "Q2", val: 20 },
      { cat: "Q3", val: 30 },
      { cat: "Q4", val: 40 },
    ]
    const props = {
      data: barData,
      categoryAccessor: "cat",
      valueAccessor: "val",
      regression: { method: "linear" as const, label: "Slope" },
      width: 500,
      height: 300,
      frameProps: {
        annotations: [{ type: "y-threshold", value: 25, label: "Goal" }],
      },
    }
    const { container } = render(
      <TooltipProvider>
        <BarChart {...props} />
      </TooltipProvider>,
    )
    expect(container.querySelector("svg")).toBeTruthy()
    const svg = renderChart("BarChart", props)
    expect(svg).toContain("Goal")
    expect(svg).toContain("Slope")
  })

  it("GaugeChart keeps needle and scale labels alongside frameProps.annotations", () => {
    const props = {
      value: 72,
      min: 0,
      max: 100,
      showNeedle: true,
      showScaleLabels: true,
      width: 320,
      height: 240,
      frameProps: {
        annotations: [{ type: "frame-text", text: "Custom Note" }],
      },
    }
    const { container } = render(
      <TooltipProvider>
        <GaugeChart {...props} />
      </TooltipProvider>,
    )
    const csrTexts = Array.from(container.querySelectorAll("svg text")).map((n) => n.textContent || "")
    expect(csrTexts.some((t) => t.includes("Custom Note"))).toBe(true)
    expect(container.querySelector("[data-semiotic-gauge-needle]") || container.querySelector("svg line, svg polygon, svg path")).toBeTruthy()

    const svg = renderChart("GaugeChart", props)
    expect(svg).toContain("Custom Note")
    expect(svg).toContain("100")
  })

  it("BumpChart maps source x values for frameProps.annotations in CSR and SSR", () => {
    const bumpData = [
      { period: "2023", team: "A", score: 10 },
      { period: "2024", team: "A", score: 20 },
      { period: "2023", team: "B", score: 20 },
      { period: "2024", team: "B", score: 10 },
    ]
    const props = {
      data: bumpData,
      xAccessor: "period",
      yAccessor: "score",
      lineBy: "team",
      width: 480,
      height: 260,
      frameProps: {
        annotations: [{ type: "x-threshold", value: "2024", label: "Inflection" }],
      },
    }
    const { container } = render(
      <TooltipProvider>
        <BumpChart {...props} />
      </TooltipProvider>,
    )
    const csrTexts = Array.from(container.querySelectorAll("svg text")).map((n) => n.textContent || "")
    expect(csrTexts.some((t) => t.includes("Inflection"))).toBe(true)

    const svg = renderChart("BumpChart", props)
    expect(svg).toContain("Inflection")
  })
})
