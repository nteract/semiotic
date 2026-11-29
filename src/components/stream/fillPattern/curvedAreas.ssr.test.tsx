// @vitest-environment node
import "../../../test-utils/registerBuiltInXYPlugins"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { AreaChart } from "../../charts/xy/AreaChart"
import { ensureServerFillPatterns } from "../../server/serverFillPattern"

// The frame's server-rendered SVG path hands its curve resolver to the
// engine, like the canvas path does.
describe("a server-rendered AreaChart patterns its curved outline", () => {
  const rows = [
    { x: 0, y: 10 }, { x: 1, y: 70 }, { x: 2, y: 15 }, { x: 3, y: 80 }, { x: 4, y: 20 }
  ]
  const markup = (curve: "monotoneX" | "linear") =>
    renderToStaticMarkup(
      <AreaChart
        data={rows}
        xAccessor="x"
        yAccessor="y"
        curve={curve}
        color="#3366ff"
        width={400}
        height={240}
        styleRules={[{ style: { fillPattern: "grid" } }]}
      />
    )
  const cells = (html: string) =>
    /data-semiotic-fill-pattern[^>]*>\s*<path[^>]* d="([^"]+)"/.exec(html)?.[1]

  it("lays cells inside the drawn curve and resolves it without a warning", () => {
    ensureServerFillPatterns()
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const curved = cells(markup("monotoneX"))
    expect(curved).toBeTruthy()
    expect(curved).not.toBe(cells(markup("linear")))
    expect(warn.mock.calls.filter((call) => String(call[0]).includes("curve resolver"))).toEqual([])
    warn.mockRestore()
  })
})
