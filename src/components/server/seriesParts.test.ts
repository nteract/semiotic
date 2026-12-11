import sharp from "sharp"
import { describe, expect, it } from "vitest"
import { renderChart, renderChartWithEvidence } from "./renderToStaticSVG"
import { normalizeSvgPath } from "../stream/svgPathTransform"
import { createSeriesPathCutter } from "./cutSeriesPath"

const parse = (svg: string) =>
  new DOMParser().parseFromString(svg, "image/svg+xml")
const raster = (svg: string) =>
  sharp(Buffer.from(svg))
    .flatten({ background: "#fff" })
    .removeAlpha()
    .raw()
    .toBuffer()
const data = [8, 12, 10, 15, 11, 14, 16].map((y, x) => ({
  x,
  y,
  baseline: y / 3
}))
const colors = ["#bd352f", "#12671c", "#244ab0"]
const cuts = [1.25, 3.4, 5.1]

describe("portable series paths", () => {
  it("cuts a cubic and its reversed edge at their exact de Casteljau controls", () => {
    const cut = createSeriesPathCutter()
    const forward = cut("M0,0C0,10,10,10,10,0", 0, 5, false).d
    const reverse = cut("M10,0C10,10,0,10,0,0", 0, 5, false).d
    const rounded = (d: string) =>
      normalizeSvgPath(d).map(({ c, p }) => [
        c,
        ...p.map((v) => Math.round(v * 1e6) / 1e6)
      ])
    expect(rounded(forward)).toEqual([
      ["M", 0, 0],
      ["C", 0, 5, 2.5, 7.5, 5, 7.5]
    ])
    expect(rounded(reverse)).toEqual([
      ["M", 5, 7.5],
      ["C", 2.5, 7.5, 0, 5, 0, 0]
    ])
    expect(cut("M0,0L3,4L6,8", 3, 6, true)).toEqual({
      d: "M3,4L6,8",
      dashOffset: 5
    })
  })

  it("preserves gradient and texture paint on the independently editable areas", () => {
    const props = {
      data,
      gradientFill: { topOpacity: 0.8, bottomOpacity: 0.05 },
      _idPrefix: "paint",
      styleRules: [
        { when: { axis: "x", gt: 2 }, style: { dataState: "pending" } },
        { when: { axis: "x", gt: 4 }, style: { dataState: "projected" } }
      ]
    }
    const root = parse(
      renderChart("AreaChart", props, { seriesParts: "paths" })
    )
    expect(root.querySelectorAll("use, clipPath")).toHaveLength(0)
    expect(root.querySelectorAll("[data-semiotic-fill-pattern]")).toHaveLength(
      2
    )
    const fills = [...root.querySelectorAll('path[fill^="url("]')]
    expect(fills.map((mark) => mark.getAttribute("fill-opacity"))).toEqual([
      null,
      "0.3",
      "0"
    ])
    expect(root.querySelector('stop[stop-color="none"]')).toBeNull()
    for (const mark of fills) expect(mark.getAttribute("d")).toMatch(/^M.+Z$/)
  })

  it.each(["LineChart", "AreaChart"] as const)(
    "keeps each side of a vertical %s step in its interval's stroke color",
    async component => {
      const props = {
        data: [{ x: 0, y: 2 }, { x: 10, y: 8 }], yExtent: [0, 10],
        width: 120, height: 120, margin: 0, curve: "step", showAxes: false, showGrid: false,
        styleRules: [
          { style: { stroke: "#ff0000", strokeWidth: 8, fill: "none" } },
          { when: { axis: "x", gt: 5 }, style: { stroke: "#0000ff" } }
        ]
      }
      for (const strokeDasharray of [undefined, "9 5"]) {
        const rules = props.styleRules.map(rule => ({ ...rule, style: { ...rule.style, strokeDasharray } }))
        const [shared, portable] = await Promise.all(
          (["use", "paths"] as const).map(seriesParts =>
            raster(renderChart(component, { ...props, styleRules: rules }, { seriesParts }))
          )
        )
        if (!strokeDasharray) {
          const colorAt = (x: number) => {
            const start = (60 * props.width + x) * 3
            return [...portable.subarray(start, start + 3)]
          }
          expect(colorAt(58)).toEqual([255, 0, 0])
          expect(colorAt(62)).toEqual([0, 0, 255])
        }
        expect(portable.equals(shared)).toBe(true)
      }
    }
  )

  it("leaves unsplit exports byte-identical", () => {
    const props = { data, _idPrefix: "unsplit" }
    expect(renderChart("AreaChart", props, { seriesParts: "paths" })).toBe(
      renderChart("AreaChart", props)
    )
  })

  it.each(["LineChart", "AreaChart"] as const)(
    "retains %s geometry, dash phase and evidence at one to three cuts",
    async (component) => {
      for (const curve of ["linear", "step", "monotoneX"]) {
        for (const count of [1, 2, 3]) {
          const props = {
            data,
            width: 320,
            height: 180,
            curve,
            _idPrefix: "parts",
            showAxes: false,
            showGrid: false,
            frameProps: { y0Accessor: "baseline" },
            styleRules: cuts.slice(0, count).map((gt, i) => ({
              when: { axis: "x", gt },
              style: {
                stroke: colors[i],
                fill: colors[i],
                strokeDasharray: "5 3"
              }
            }))
          }
          const shared = renderChartWithEvidence(component, props)
          expect(renderChart(component, props, { seriesParts: "use" })).toBe(
            shared.svg
          )
          const portable = renderChartWithEvidence(component, props, {
            seriesParts: "paths"
          })
          expect(portable.evidence.markCount).toBe(shared.evidence.markCount)
          const doc = parse(portable.svg)
          expect(doc.querySelectorAll("use, clipPath")).toHaveLength(0)
          expect(
            doc.querySelectorAll('path[fill="none"][stroke-width]')
          ).toHaveLength(count + 1)
          const dashed = Array.from(
            doc.querySelectorAll('path[stroke-dasharray="5 3"]')
          )
          expect(dashed).toHaveLength(count)
          expect(
            dashed.every(
              (path) => Number(path.getAttribute("stroke-dashoffset")) > 0
            )
          ).toBe(true)
          if (component === "AreaChart") {
            const fills = Array.from(
              doc.querySelectorAll('path[stroke="none"]')
            )
            expect(fills).toHaveLength(count + 1)
            expect(
              fills.every((path) => path.getAttribute("d")?.endsWith("Z"))
            ).toBe(true)
          }
          const [a, b] = await Promise.all([
            raster(shared.svg),
            raster(portable.svg)
          ])
          // A new stroke cap at a cut can change a few edge pixels.
          let strong = 0
          for (let i = 0; i < a.length; i += 3) {
            if (
              Math.max(...[0, 1, 2].map((k) => Math.abs(a[i + k] - b[i + k]))) >
              32
            )
              strong++
          }
          expect(
            strong,
            `${component} ${curve} ${count} cuts`
          ).toBeLessThanOrEqual(count * 6)
        }
      }
    }
  )
})
