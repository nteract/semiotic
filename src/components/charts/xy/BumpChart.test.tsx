import * as React from "react"
import { render, screen } from "@testing-library/react"
import { scaleLinear } from "d3-scale"
import { findAllNodesAtX } from "../../stream/CanvasHitTester"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { XYCustomChartProps } from "../custom/XYCustomChart"
import type { Datum } from "../shared/datumTypes"
import {
  BumpChart,
  rankBumpData,
  resolveBumpColorScheme,
  selectBumpLabelCandidates,
} from "./BumpChart"
import { LIGHT_THEME, ThemeProvider } from "../../ThemeProvider"
import { isMultiTooltipConfig } from "../../Tooltip/Tooltip"
import { adaptiveTimeTicks } from "../shared/formatUtils"
import { renderChartWithEvidence } from "../../server/renderToStaticSVG"

let capturedProps: XYCustomChartProps | null = null

vi.mock("../custom/XYCustomChart", () => ({
  XYCustomChart: React.forwardRef((props: XYCustomChartProps, _ref) => {
    capturedProps = props
    return <div data-testid="xy-custom-chart" />
  }),
}))

const data = [
  { year: 2022, team: "Alpha", score: 90 },
  { year: 2022, team: "Bravo", score: 70 },
  { year: 2022, team: "Cinder", score: 50 },
  { year: 2023, team: "Alpha", score: 40 },
  { year: 2023, team: "Bravo", score: 95 },
  { year: 2023, team: "Cinder", score: 60 },
]

describe("rankBumpData", () => {
  it("ranks each x-column and retains first-seen column order", () => {
    const ranked = rankBumpData(data, {
      xAccessor: "year",
      yAccessor: "score",
      lineBy: "team",
    })

    expect(ranked.xValues).toEqual([2022, 2023])
    expect(ranked.data.filter(d => d.x === 0).map(d => [d.__bumpSeries, d.y])).toEqual([
      ["Alpha", 1],
      ["Bravo", 2],
      ["Cinder", 3],
    ])
    expect(ranked.data.filter(d => d.x === 1).map(d => [d.__bumpSeries, d.y])).toEqual([
      ["Bravo", 1],
      ["Cinder", 2],
      ["Alpha", 3],
    ])
  })

  it("supports ascending ranks and one neutral color group", () => {
    const ranked = rankBumpData(data, {
      xAccessor: "year",
      yAccessor: "score",
      lineBy: "team",
      rankDirection: "ascending",
      highlightTop: 1,
    })

    expect(ranked.data.filter(d => d.x === 0).map(d => d.__bumpSeries)).toEqual([
      "Cinder", "Bravo", "Alpha",
    ])
    expect(new Set(
      ranked.data.filter(d => !d.__bumpHighlighted).map(d => d.__bumpColorGroup),
    )).toEqual(new Set(["Other"]))
  })
})

describe("selectBumpLabelCandidates", () => {
  it("sheds colliding endpoint labels while keeping the highest-priority series", () => {
    const selected = selectBumpLabelCandidates(
      [
        { id: "low", side: "end", y: 40, rank: 1, highlighted: false, priority: 1 },
        { id: "high", side: "end", y: 40, rank: 2, highlighted: false, priority: 9 },
        { id: "start", side: "start", y: 40, rank: 1, highlighted: false, priority: 0 },
      ],
      120,
      "auto",
      3,
    )

    expect(selected).toEqual(new Set(["high", "start"]))
  })

  it("keeps the density budget when maxLabels is larger than it", () => {
    const selected = selectBumpLabelCandidates(
      Array.from({ length: 15 }, (_, index) => ({
        id: `series-${index}`,
        side: "end" as const,
        y: index * 20,
        rank: index + 1,
        highlighted: false,
      })),
      180,
      "auto",
      20,
    )

    expect(selected).toHaveLength(10)
  })
})

describe("resolveBumpColorScheme", () => {
  it("keeps partial map fallbacks and theme colors in authored order", () => {
    const order = { seriesOrder: ["A", "B", "C"], overallOrder: ["B", "C", "A"] }
    const themeCategorical = ["red", "green", "blue"]
    expect(resolveBumpColorScheme({ ...order, themeCategorical })).toEqual({ A: "red", B: "green", C: "blue" })
    const colors = { ...order, themeCategorical, colorScheme: { B: "navy" } }
    expect(resolveBumpColorScheme(colors)).toEqual({ A: "navy", B: "navy", C: "navy" })
    expect(resolveBumpColorScheme({ ...colors, highlightTop: 2, neutralColor: "silver" }))
      .toEqual({ A: "silver", B: "navy", C: "red" })
  })

  it("retains special series names as own color-map keys", () => {
    const colors = resolveBumpColorScheme({
      seriesOrder: ["__proto__", "constructor", "toString"],
      overallOrder: ["__proto__", "constructor", "toString"],
      highlightTop: 1,
      colorScheme: ["#ff0000"],
      neutralColor: "#cccccc",
    }) as Record<string, string>

    expect(Object.keys(colors)).toEqual([
      "__proto__",
      "constructor",
      "toString",
    ])
    expect(colors["__proto__"]).toBe("#ff0000")
    expect(colors["constructor"]).toBe("#cccccc")
    expect(colors["toString"]).toBe("#cccccc")
    expect(Object.getPrototypeOf(colors)).toBe(Object.prototype)
  })
})

describe("BumpChart", () => {
  beforeEach(() => {
    capturedProps = null
  })

  it("configures a custom XY layout with reversed rank extent and animation", () => {
    render(
      <BumpChart
        data={data}
        xAccessor="year"
        yAccessor="score"
        lineBy="team"
        ribbon
        highlightTop={2}
        animate={{ duration: 700 }}
      />,
    )

    expect(capturedProps).not.toBeNull()
    expect(capturedProps?.xExtent).toEqual([0, 1])
    expect(capturedProps?.yExtent).toEqual([3.5, 0.5])
    expect(capturedProps?.animate).toEqual({ duration: 700 })
    expect(capturedProps?.colorBy).toBe("__bumpSeries")
    expect(capturedProps?.hoverHighlight).toBe(true)
    expect(capturedProps?.layoutConfig).toMatchObject({
      ribbon: true,
      seriesOrder: ["Alpha", "Bravo", "Cinder"],
    })
  })

  it("hands index-aware x formatters the rendered ticks as authored dates", () => {
    const days = [Date.UTC(2026, 8, 29), Date.UTC(2026, 8, 30), Date.UTC(2026, 9, 1)]
    const dated = days.flatMap((day, i) => [
      { day: new Date(day), team: "Alpha", score: 10 + i },
      { day: new Date(day), team: "Bravo", score: 12 - i },
    ])
    render(<BumpChart data={dated} xAccessor="day" yAccessor="score" lineBy="team" xFormat={adaptiveTimeTicks("days")} />)
    const axes = capturedProps?.frameProps?.axes as Array<{ orient: string; tickFormat: (v: number, i?: number, all?: number[]) => string }>
    const bottom = axes.find((axis) => axis.orient === "bottom")!
    const ticks = [0, 1, 2]
    expect(ticks.map((tick, index) => bottom.tickFormat(tick, index, ticks))).toEqual(["Sep 29, 2026", "30", "Oct 1"])
    expect(bottom.tickFormat(1)).toBe("Sep 30, 2026")
  })

  describe("endpoint label margins", () => {
    const long = "Northern Territories Region"
    const teams = (names: string[]) => [0, 1].flatMap(x => names.map((team, i) => ({ x, team, y: i + x })))
    const renderBump = (props: Record<string, unknown>) => {
      render(<BumpChart data={teams(["Alpha", "Beta"])} lineBy="team" width={600} height={300} {...props} />)
      return capturedProps?.margin as Record<string, number>
    }

    it("keeps the classic margins for short labels", () => {
      expect(renderBump({})).toEqual({ top: 20, right: 110, bottom: 48, left: 48 })
    })

    it("grows labeled sides for long labels", () => {
      const end = renderBump({ data: teams(["Alpha", long]) })
      expect(end.right).toBeGreaterThan(110)
      expect(end.left).toBe(48)
      const both = renderBump({ data: teams(["Alpha", long]), showLabels: "both" })
      expect(both.left).toBeGreaterThan(48)
      expect(both.right).toBe(end.right)
      expect(capturedProps?.layoutConfig).toMatchObject({ labelBudget: { start: expect.any(Number), end: expect.any(Number) } })
    })

    it("merges partial, numeric, and frameProps margins over the label-aware defaults", () => {
      const data = teams(["Alpha", long])
      const aware = renderBump({ data })
      expect(renderBump({ data, margin: { right: 64 } })).toEqual({ ...aware, right: 64 })
      expect(renderBump({ data, margin: 30 })).toEqual({ top: 30, right: 30, bottom: 30, left: 30 })
      expect(renderBump({ data, frameProps: { margin: { top: 5 } } })).toEqual({ ...aware, top: 5 })
      expect((capturedProps?.frameProps as Record<string, unknown>).margin).toBeUndefined()
    })

    it("renders complete endpoint labels next to the legend at 320px", () => {
      const data = [0, 1, 2].flatMap(x =>
        ["Kafka", "Flink", "Connect"].map((series, i) => ({ x, value: i + x, series })))
      const { svg } = renderChartWithEvidence("BumpChart", {
        data, xAccessor: "x", yAccessor: "value", lineBy: "series", colorBy: "series",
        showLabels: true, showLegend: true, width: 320, height: 200,
      })
      for (const series of ["Kafka", "Flink", "Connect"]) {
        expect(svg.split(">" + series + "</text>").length - 1).toBeGreaterThanOrEqual(2)
      }
    })

    it("shares the end side with a right legend and gutters the legend past the labels", () => {
      const endBudget = () => (capturedProps?.layoutConfig as { labelBudget: { end: number } }).labelBudget.end
      const gutter = () => (capturedProps?.frameProps as { legendLayout?: { sideGutter?: number } }).legendLayout?.sideGutter
      renderBump({ data: teams(["Alpha", long]) })
      const alone = endBudget()
      renderBump({ data: teams(["Alpha", long]), showLegend: true })
      expect(endBudget()).toBe(alone)
      expect(gutter()).toBeCloseTo(8 + 4 + endBudget())
      renderBump({ data: teams(["Alpha", long]), showLegend: true, frameProps: { legendLayout: { sideGutter: 3 } } })
      expect(gutter()).toBe(3)
    })

    it.each([
      [{}],
      [{ showLabels: "both" }],
      [{ margin: { right: 64 } }],
      [{ frameProps: { margin: { left: 90 } } }],
      // A hidden rank axis must not take the start labels' room.
      [{ showLabels: "both", frameProps: { axes: [{ orient: "left", visible: false }, { orient: "bottom" }] } }],
    ])("matches renderChart's margin with %j", (extra) => {
      const props = { data: teams(["Alpha", long]), lineBy: "team", width: 600, height: 300, ...extra }
      const browser = renderBump(props)
      const { evidence } = renderChartWithEvidence("BumpChart", props)
      expect(evidence.margin).toEqual(browser)
    })
  })

  it("keeps default endpoint labels readable when all series share a rank", () => {
    const sparseColumns = [
      { x: 0, series: "Alpha", value: 10 },
      { x: 1, series: "Bravo", value: 20 },
      { x: 2, series: "Cinder", value: 30 },
      { x: 3, series: "Alpha", value: 40 },
      { x: 4, series: "Bravo", value: 50 },
      { x: 5, series: "Cinder", value: 60 },
    ]
    render(
      <BumpChart
        data={sparseColumns}
        xAccessor="x"
        yAccessor="value"
        lineBy="series"
      />,
    )

    const result = capturedProps?.layout?.({
      data: capturedProps?.data as Datum[],
      scales: {
        x: scaleLinear().domain([0, 5]).range([0, 300]),
        y: scaleLinear().domain([3.5, 0.5]).range([240, 0]),
      },
      dimensions: {
        width: 300,
        height: 240,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
        plot: { x: 0, y: 0, width: 300, height: 240 },
      },
      theme: { semantic: {}, categorical: [] },
      resolveColor: () => "#f00",
      config: capturedProps?.layoutConfig ?? {},
    })
    const overlay = result?.overlays as React.ReactElement<{ children?: React.ReactNode }> | undefined
    expect(React.Children.count(overlay?.props.children)).toBe(1)
  })

  it("passes auto label density controls to the custom layout", () => {
    render(
      <BumpChart
        data={data}
        xAccessor="year"
        yAccessor="score"
        lineBy="team"
        showLabels="auto"
        labelPriorityAccessor="score"
        maxLabels={2}
      />,
    )

    expect(capturedProps?.layoutConfig).toMatchObject({
      showLabels: "auto",
      labelPriorityAccessor: "score",
      maxLabels: 2,
    })
  })

  it("emits magnitude areas with stable per-series transition groups", () => {
    render(
      <BumpChart
        data={data}
        xAccessor="year"
        yAccessor="score"
        lineBy="team"
        ribbon
        showLabels={false}
      />,
    )

    const layout = capturedProps?.layout
    expect(layout).toBeTypeOf("function")
    const result = layout?.({
      data: capturedProps?.data as Datum[],
      scales: {
        x: scaleLinear().domain([0, 1]).range([0, 300]),
        y: scaleLinear().domain([3.5, 0.5]).range([240, 0]),
      },
      dimensions: {
        width: 300,
        height: 240,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
        plot: { x: 0, y: 0, width: 300, height: 240 },
      },
      theme: { semantic: {}, categorical: [] },
      resolveColor: series => series === "Alpha" ? "#f00" : "#00f",
      config: capturedProps?.layoutConfig ?? {},
    })

    const areas = result?.nodes?.filter(node => node.type === "area") ?? []
    expect(areas).toHaveLength(3)
    expect(areas.map(area => area.group)).toEqual(["Alpha", "Bravo", "Cinder"])
    expect(areas.every(area => area.topPath.length === area.bottomPath.length)).toBe(true)
    expect(areas.every(area => area.topPath.length === 13)).toBe(true)
  })

  it("uses stable area geometry for a principled line-to-ribbon morph", () => {
    const { rerender } = render(
      <BumpChart
        data={data}
        xAccessor="year"
        yAccessor="score"
        lineBy="team"
        ribbon={false}
        lineWidth={4}
        showLabels={false}
      />,
    )

    const layoutContext = () => ({
      data: capturedProps?.data as Datum[],
      scales: {
        x: scaleLinear().domain([0, 1]).range([0, 300]),
        y: scaleLinear().domain([3.5, 0.5]).range([240, 0]),
      },
      dimensions: {
        width: 300,
        height: 240,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
        plot: { x: 0, y: 0, width: 300, height: 240 },
      },
      theme: { semantic: {}, categorical: [] },
      resolveColor: () => "#f00",
      config: capturedProps?.layoutConfig ?? {},
    })
    const lineResult = capturedProps?.layout(layoutContext())
    const lineAreas = lineResult?.nodes?.filter(node => node.type === "area") ?? []
    const lineWidthAtStart = Math.hypot(
      lineAreas[0].topPath[0][0] - lineAreas[0].bottomPath[0][0],
      lineAreas[0].topPath[0][1] - lineAreas[0].bottomPath[0][1],
    )

    rerender(
      <BumpChart
        data={data}
        xAccessor="year"
        yAccessor="score"
        lineBy="team"
        ribbon
        lineWidth={4}
        showLabels={false}
      />,
    )
    const ribbonResult = capturedProps?.layout(layoutContext())
    const ribbonAreas = ribbonResult?.nodes?.filter(node => node.type === "area") ?? []
    const project = capturedProps!.frameProps!.multiHoverScene!
    const scales = layoutContext().scales
    const hoverLines = project(ribbonAreas, scales, "sample")
    const hits = findAllNodesAtX(hoverLines, 140, Infinity, "sample")
    expect(hits).toHaveLength(3)
    for (const hit of hits) {
      expect(hit.x).toBe(0)
      expect(hit.datum?.__bumpXValue).toBe(2022)
    }
    const interpolated = project(ribbonAreas, scales, "interpolate")
    const rising = ribbonAreas.find(area => area.datum?.[0].y !== area.datum?.at(-1)?.y)!
    const vertex = 3
    const x = (rising.topPath[vertex][0] + rising.bottomPath[vertex][0]) / 2
    const centerY = (rising.topPath[vertex][1] + rising.bottomPath[vertex][1]) / 2
    const hit = findAllNodesAtX(interpolated, x, Infinity, "interpolate").find(row => row.group === rising.group)
    const straight = findAllNodesAtX(hoverLines, x, Infinity, "interpolate").find(row => row.group === rising.group)
    expect(hit?.y).toBeCloseTo(centerY)
    expect(straight?.y).not.toBeCloseTo(centerY)
    const ribbonWidthAtStart = Math.hypot(
      ribbonAreas[0].topPath[0][0] - ribbonAreas[0].bottomPath[0][0],
      ribbonAreas[0].topPath[0][1] - ribbonAreas[0].bottomPath[0][1],
    )

    expect(lineAreas.map(node => node.group)).toEqual(ribbonAreas.map(node => node.group))
    expect(lineAreas.map(node => node.topPath.length)).toEqual(
      ribbonAreas.map(node => node.topPath.length),
    )
    expect(lineWidthAtStart).toBeCloseTo(4)
    expect(ribbonWidthAtStart).toBeGreaterThan(lineWidthAtStart)
  })

  it("dims non-hovered trajectories through the custom-layout restyle channel", () => {
    render(
      <BumpChart
        data={data}
        xAccessor="year"
        yAccessor="score"
        lineBy="team"
        ribbon
        showLabels={false}
      />,
    )

    const result = capturedProps?.layout({
      data: capturedProps?.data as Datum[],
      scales: {
        x: scaleLinear().domain([0, 1]).range([0, 300]),
        y: scaleLinear().domain([3.5, 0.5]).range([240, 0]),
      },
      dimensions: {
        width: 300,
        height: 240,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
        plot: { x: 0, y: 0, width: 300, height: 240 },
      },
      theme: { semantic: {}, categorical: [] },
      resolveColor: () => "#f00",
      config: capturedProps?.layoutConfig ?? {},
    })
    const areas = result?.nodes?.filter(node => node.type === "area") ?? []
    const selection = {
      isActive: true,
      predicate: (datum: Datum) => datum.__bumpSeries === "Alpha",
    }

    expect(result?.restyle?.(areas.find(node => node.group === "Alpha")!, selection)).toBeUndefined()
    expect(result?.restyle?.(areas.find(node => node.group === "Bravo")!, selection)).toEqual({
      opacity: 0.14,
    })
  })

  it("uses the active theme for highlighted and neutral trajectory colors", () => {
    render(
      <ThemeProvider
        theme={{
          ...LIGHT_THEME,
          colors: {
            ...LIGHT_THEME.colors,
            categorical: ["#123456", "#abcdef"],
            textSecondary: "#778899",
          },
        }}
      >
        <BumpChart
          data={data}
          xAccessor="year"
          yAccessor="score"
          lineBy="team"
          highlightTop={1}
          showLabels={false}
          showLegend
          legendInteraction="highlight"
          legendPosition="bottom"
        />
      </ThemeProvider>,
    )

    expect(capturedProps?.colorScheme).toEqual({
      Alpha: "#778899",
      Bravo: "#123456",
      Cinder: "#778899",
    })
    expect(capturedProps?.legendInteraction).toBe("highlight")
    expect(capturedProps?.legendPosition).toBe("bottom")
  })

  it("applies style rules, frame styles, and primitive overrides in shared precedence order", () => {
    render(
      <BumpChart
        data={data}
        xAccessor="year"
        yAccessor="score"
        lineBy="team"
        showLabels={false}
        showPoints
        styleRules={[{ style: { fill: "#f90", stroke: "#09f" } }]}
        stroke="#111"
        strokeWidth={4}
        opacity={0.42}
        frameProps={{
          areaStyle: () => ({ fill: "#0a0" }),
          pointStyle: () => ({ fill: "#a0a", r: 6 }),
        }}
      />,
    )

    const result = capturedProps?.layout({
      data: capturedProps?.data as Datum[],
      scales: {
        x: scaleLinear().domain([0, 1]).range([0, 300]),
        y: scaleLinear().domain([3.5, 0.5]).range([240, 0]),
      },
      dimensions: {
        width: 300,
        height: 240,
        margin: { top: 0, right: 0, bottom: 0, left: 0 },
        plot: { x: 0, y: 0, width: 300, height: 240 },
      },
      theme: { semantic: { textSecondary: "#777" }, categorical: ["#f00"] },
      resolveColor: () => "#f00",
      config: capturedProps?.layoutConfig ?? {},
    })

    const area = result?.nodes?.find(node => node.type === "area")
    const point = result?.nodes?.find(node => node.type === "point")
    expect(area?.style).toMatchObject({
      fill: "#0a0",
      stroke: "#111",
      strokeWidth: 4,
      opacity: 0.42,
    })
    expect(point?.style).toMatchObject({
      fill: "#a0a",
      stroke: "#111",
      strokeWidth: 4,
      opacity: 0.42,
    })
    expect(point?.type === "point" ? point.r : undefined).toBe(6)
  })

  it("formats temporal columns and maps source x values for annotations", () => {
    const first = new Date("2024-01-01T00:00:00.000Z")
    const second = new Date("2025-01-01T00:00:00.000Z")
    const temporalData = [
      { date: first, team: "Alpha", score: 12 },
      { date: second, team: "Alpha", score: 18 },
      { date: first, team: "Bravo", score: 10 },
      { date: second, team: "Bravo", score: 20 },
    ]
    render(
      <BumpChart
        data={temporalData}
        xAccessor="date"
        yAccessor="score"
        lineBy="team"
        xFormat={value => value instanceof Date ? String(value.getUTCFullYear()) : String(value)}
        yFormat={value => `$${value}`}
        annotations={[{ type: "x-threshold", value: second, label: "Next year" }]}
        showLabels={false}
      />,
    )

    const bottomAxis = capturedProps?.frameProps?.axes?.find(axis => axis.orient === "bottom")
    expect(bottomAxis?.tickFormat?.(0, 0, [0, 1])).toBe("2024")
    expect(capturedProps?.annotations?.[0].value).toBe(1)

    const tooltip = capturedProps?.tooltip
    const firstRanked = capturedProps?.data?.[0] as Datum
    if (typeof tooltip === "function") {
      render(<>{tooltip({ data: firstRanked })}</>)
    }
    expect(screen.getByText("2024 · Rank 1")).toBeInTheDocument()
    expect(screen.getByText("Value: $12")).toBeInTheDocument()
  })

  it("maps multi-tooltip ranks back to source values", () => {
    render(
      <BumpChart
        data={data}
        xAccessor="year"
        yAccessor="score"
        lineBy="team"
        tooltip={{ mode: "multi" }}
        showLabels={false}
      />,
    )

    const tooltip = capturedProps?.tooltip
    expect(isMultiTooltipConfig(tooltip)).toBe(true)
    const rankedAt2022 = (capturedProps?.data as Datum[]).filter(row => row.x === 0)
    if (isMultiTooltipConfig(tooltip)) {
      render(<>{tooltip.content?.({
        data: rankedAt2022[0],
        xValue: 0,
        allSeries: rankedAt2022.map((row, index) => ({
          group: row.__bumpSeries as string,
          value: row.y as number,
          color: ["#f00", "#0f0", "#00f"][index],
          datum: row,
        })),
      })}</>)
    }

    expect(screen.getByText("2022")).toBeInTheDocument()
    expect(screen.getByText("Rank 1 · 90")).toBeInTheDocument()
    expect(screen.getByText("Rank 2 · 70")).toBeInTheDocument()
    expect(screen.getByText("Rank 3 · 50")).toBeInTheDocument()
  })

  it("passes original rows and mapped values to custom multi content", () => {
    const content = vi.fn((_datum: Datum) => <div>custom multi</div>)
    render(
      <BumpChart
        data={data}
        xAccessor="year"
        yAccessor="score"
        lineBy="team"
        tooltip={{ mode: "multi", content }}
        showLabels={false}
      />,
    )

    const tooltip = capturedProps?.tooltip
    const rankedAt2022 = (capturedProps?.data as Datum[]).filter(row => row.x === 0)
    if (isMultiTooltipConfig(tooltip)) {
      tooltip.content?.({
        data: rankedAt2022[0],
        xValue: 0,
        allSeries: rankedAt2022.map(row => ({
          group: row.__bumpSeries as string,
          value: row.y as number,
          color: "#f00",
          datum: row,
        })),
      })
    }

    const received = content.mock.calls[0]?.[0]
    expect(received).toBeDefined()
    expect(received?.year).toBe(2022)
    expect(received?.xValue).toBe(2022)
    expect(received?.allSeries).toMatchObject([
      { group: "Alpha", value: 90, rank: 1, datum: data[0] },
      { group: "Bravo", value: 70, rank: 2, datum: data[1] },
      { group: "Cinder", value: 50, rank: 3, datum: data[2] },
    ])
  })
})
