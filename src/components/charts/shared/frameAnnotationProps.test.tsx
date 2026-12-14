import * as React from "react"
import { describe, it, expect } from "vitest"
import { render, waitFor } from "@testing-library/react"
import { composeChartAnnotations, hasNonEmptyFrameAnnotations, withFrameAnnotationProps } from "./frameAnnotationProps"
import { LineChart } from "../xy/LineChart"
import { AreaChart } from "../xy/AreaChart"
import { BarChart } from "../ordinal/BarChart"
import { GaugeChart } from "../ordinal/GaugeChart"
import { MinimapChart } from "../xy/MinimapChart"
import { BumpChart } from "../xy/BumpChart"
import { TooltipProvider } from "../../store/TooltipStore"
import { renderChart } from "../../server/renderToStaticSVG"

describe("composeChartAnnotations", () => {
  const generatedBefore = [{ type: "trend", method: "linear" }]
  const generatedAfter = [{ type: "direct-label", label: "Series A" }]
  const topNote = { type: "y-threshold", value: 10, label: "Top" }
  const frameNote = { type: "y-threshold", value: 20, label: "Frame" }

  it("omits annotations when neither caller nor chart produced any", () => {
    expect(composeChartAnnotations(undefined, {})).toStrictEqual({})
  })

  it("preserves caller array identity without generated layers", () => {
    const annotations = [frameNote]
    expect(composeChartAnnotations([topNote], { annotations }).annotations).toBe(annotations)
  })

  it("composes top-level annotations between generated layers", () => {
    expect(composeChartAnnotations([topNote], {}, generatedBefore, generatedAfter)).toStrictEqual({
      annotations: [generatedBefore[0], topNote, generatedAfter[0]],
    })
  })

  it("preserves generated annotations when frameProps.annotations is non-empty", () => {
    expect(
      composeChartAnnotations(undefined, { annotations: [frameNote] }, generatedBefore, generatedAfter),
    ).toStrictEqual({
      annotations: [generatedBefore[0], frameNote, generatedAfter[0]],
    })
  })

  it("lets non-empty frameProps.annotations replace top-level annotations while keeping generated ones", () => {
    expect(
      composeChartAnnotations([topNote], { annotations: [frameNote] }, generatedBefore, generatedAfter),
    ).toStrictEqual({
      annotations: [generatedBefore[0], frameNote, generatedAfter[0]],
    })
  })

  it("clears all annotations (including generated ones) when frameProps.annotations is explicitly []", () => {
    expect(
      composeChartAnnotations([topNote], { annotations: [] }, generatedBefore, generatedAfter),
    ).toStrictEqual({
      annotations: [],
    })
  })

  it("clears all annotations when frameProps.annotations is explicitly undefined", () => {
    expect(
      composeChartAnnotations([topNote], { annotations: undefined }, generatedBefore, generatedAfter),
    ).toStrictEqual({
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
      xAccessor: "x" as const,
      yAccessor: "y" as const,
      lineBy: "series" as const,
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

  it("AreaChart keeps forecast annotations alongside frameProps.annotations in both renderers", async () => {
    const areaData = Array.from({ length: 8 }, (_, i) => ({ x: i + 1, y: 10 + i * 5 }))
    const props = {
      data: areaData,
      xAccessor: "x" as const,
      yAccessor: "y" as const,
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
    await waitFor(() => {
      const labels = Array.from(container.querySelectorAll("svg text"), n => n.textContent)
      expect(labels).toContain("Projection")
      expect(labels).toContain("Baseline")
    })
    const svg = renderChart("AreaChart", props)
    expect(svg).toContain("Baseline")
    expect(svg).toContain("Projection")
  })

  it("BarChart keeps regression trend alongside frameProps.annotations in both renderers", () => {
    const barData = [
      { cat: "Q1", val: 10 },
      { cat: "Q2", val: 20 },
      { cat: "Q3", val: 30 },
      { cat: "Q4", val: 40 },
    ]
    const props = {
      data: barData,
      categoryAccessor: "cat" as const,
      valueAccessor: "val" as const,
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
    const labels = Array.from(container.querySelectorAll("svg text"), n => n.textContent)
    expect(labels).toContain("Slope")
    expect(labels).toContain("Goal")
    const svg = renderChart("BarChart", props)
    expect(svg).toContain("Goal")
    expect(svg).toContain("Slope")
  })

  it.each([
    { name: "omitted", frameProps: {}, visible: true, note: false },
    { name: "non-empty", frameProps: { annotations: [{ type: "frame-text", text: "Custom Note" }] }, visible: true, note: true },
    { name: "empty", frameProps: { annotations: [] }, visible: false, note: false },
    { name: "undefined", frameProps: { annotations: undefined }, visible: false, note: false },
  ])("GaugeChart respects $name frame annotations in both renderers", ({ frameProps, visible, note }) => {
    const props = {
      value: 72, min: 0, max: 100, width: 320, height: 240,
      showNeedle: true, needleColor: "#de1234", showScaleLabels: true,
      thresholds: [
        { value: 45, label: "Middle", color: "#123456" },
        { value: 100, color: "#00000d" }
      ],
      frameProps
    }
    const { container } = render(<TooltipProvider><GaugeChart {...props} /></TooltipProvider>)
    const svg = new DOMParser().parseFromString(renderChart("GaugeChart", props), "image/svg+xml")
    for (const root of [container, svg]) {
      const texts = Array.from(root.querySelectorAll("text"), n => n.textContent)
      expect(texts.includes("Custom Note")).toBe(note)
      expect(texts.includes("Middle")).toBe(visible)
      expect(root.querySelectorAll('line[stroke="#de1234"]')).toHaveLength(visible ? 1 : 0)
      expect(root.querySelectorAll('circle[fill="#de1234"]')).toHaveLength(visible ? 1 : 0)
    }
  })

  it("keeps MinimapChart frame annotations on the detail panel only", () => {
    const props = {
      data: [{ x: 0, y: 20 }, { x: 1, y: 4 }, { x: 2, y: 6 }],
      xAccessor: "x" as const, yAccessor: "y" as const, width: 520, height: 320,
      frameProps: {
        annotations: [{ type: "y-threshold", value: 10, label: "Detail only", color: "#011ffe" }]
      }
    }
    const { container } = render(<TooltipProvider><MinimapChart {...props} /></TooltipProvider>)
    const svg = new DOMParser().parseFromString(renderChart("MinimapChart", props), "image/svg+xml")
    for (const root of [container, svg]) {
      expect(root.querySelectorAll('line[stroke="#011ffe"]')).toHaveLength(1)
      expect(Array.from(root.querySelectorAll("text")).filter(n => n.textContent === "Detail only")).toHaveLength(1)
    }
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
      xAccessor: "period" as const,
      yAccessor: "score" as const,
      lineBy: "team" as const,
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
