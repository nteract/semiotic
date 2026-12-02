import { renderToStaticMarkup } from "react-dom/server"
import { BarChart } from "../charts/ordinal/BarChart"
import { StackedBarChart } from "../charts/ordinal/StackedBarChart"
import { GroupedBarChart } from "../charts/ordinal/GroupedBarChart"
import { act, render } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { setupCanvasMock } from "../../test-utils/canvasMock"
import { createFrameScheduler } from "../stream/test-utils/frameScheduler"
import { preloadFillPatterns } from "../stream/fillPattern/runtime"
import type { StyleRule } from "../charts/shared/styleRules"
import { renderChart } from "./renderToStaticSVG"

type BarChartSort = React.ComponentProps<typeof BarChart>["sort"]

const rows = [
  { c: "A", v: 3 },
  { c: "B", v: 9 },
  { c: "C", v: 1 },
  { c: "D", v: 6 }
]
const sorts: Array<{ sort: BarChartSort; order: string }> = [
  { sort: false, order: "ABCD" },
  { sort: true, order: "BDAC" },
  { sort: "asc", order: "CADB" },
  { sort: "desc", order: "BDAC" },
  { sort: "auto", order: "BDAC" },
  { sort: (a: string, b: string) => b.localeCompare(a), order: "DCBA" }
]

describe.each(["BarChart", "StackedBarChart", "GroupedBarChart"] as const)(
  "%s category position",
  (chart) => {
    it.each(sorts)(
      "follows the resolved axis order $order",
      ({ sort, order }) => {
        for (const orientation of ["horizontal", "vertical"] as const) {
          const grouped = chart !== "BarChart"
          const data = rows.flatMap((row) =>
            (grouped ? ["X", "Y"] : ["X"]).map((key) => ({ ...row, key }))
          )
          const observed: unknown[] = []
          const styleRules: StyleRule[] = [
            {
              when: (d, ctx) => {
                observed.push([d.c, ctx.category, ctx.index, ctx.count])
                return false
              },
              style: {}
            },
            { when: { axis: "index", eq: 0 }, style: { fill: "#111122" } },
            {
              when: { axis: "indexFromEnd", lt: 2 },
              style: { fill: "#662211" }
            }
          ]
          const props = {
            data,
            categoryAccessor: "c" as const,
            valueAccessor: "v" as const,
            sort,
            orientation,
            styleRules,
            ...(chart === "StackedBarChart" && { stackBy: "key" }),
            ...(chart === "GroupedBarChart" && { groupBy: "key" })
          }
          const svg = renderChart(chart, props)
          const expected = [...order].flatMap((c, index) =>
            (grouped ? ["X", "Y"] : [c]).map((key) => [c, key, index, 4])
          )
          expect(observed).toEqual(expected)
          observed.length = 0
          const hocProps = {
            data,
            categoryAccessor: props.categoryAccessor,
            valueAccessor: props.valueAccessor,
            sort,
            orientation,
            styleRules
          }
          const firstFrame = renderToStaticMarkup(
            chart === "BarChart" ? (
              <BarChart {...hocProps} />
            ) : chart === "StackedBarChart" ? (
              <StackedBarChart {...hocProps} stackBy="key" />
            ) : (
              <GroupedBarChart {...hocProps} groupBy="key" />
            )
          )
          expect(observed).toEqual(expected)
          for (const output of [svg, firstFrame]) {
            const doc = new DOMParser().parseFromString(output, "text/html")
            expect(doc.querySelectorAll('rect[fill="#111122"]')).toHaveLength(
              grouped ? 2 : 1
            )
            expect(doc.querySelectorAll('rect[fill="#662211"]')).toHaveLength(
              grouped ? 4 : 2
            )
          }
        }
      }
    )
  }
)

it("paints the last two sorted bars with the gradient tip and the caller’s fill on canvas", async () => {
  const restore = setupCanvasMock({ stubRaf: "noop" })
  try {
    await preloadFillPatterns()
    const ctx = document.createElement("canvas").getContext("2d")!
    const fills = new Set<number>()
    vi.spyOn(ctx, "fillRect").mockImplementation((x) => {
      if (typeof ctx.fillStyle === "object") fills.add(x)
    })
    const outlines = new Map<number, string>()
    vi.spyOn(ctx, "strokeRect").mockImplementation((x) => {
      if (ctx.strokeStyle === "#3366cc" || ctx.strokeStyle === "#b32480") outlines.set(x, ctx.strokeStyle)
    })
    const frame = createFrameScheduler()
    const chart = render(
      <BarChart
        data={rows}
        categoryAccessor="c"
        valueAccessor="v"
        width={400}
        height={240}
        sort="desc"
        orientation="vertical"
        gradientFill={{
          colorStops: [
            { offset: 0, color: "#3366cc" },
            { offset: 1, color: "#99bbee" }
          ]
        }}
        styleRules={[
          {
            when: { axis: "indexFromEnd", lt: 2 },
            style: { dataState: "projected" }
          }
        ]}
        frameProps={{
          frameScheduler: frame.scheduler,
          pieceStyle: (row) => row.c === "C" ? { fill: "#b32480" } : {}
        }}
      />
    )
    await act(async () => frame.flush())
    expect(ctx.createLinearGradient).toHaveBeenCalled()
    expect(fills.size).toBe(rows.length)
    const [penultimate, last] = [...fills].sort((a, b) => a - b).slice(-2)
    expect(outlines).toEqual(new Map([[penultimate, "#3366cc"], [last, "#b32480"]]))
    chart.unmount()
  } finally {
    restore()
  }
})
