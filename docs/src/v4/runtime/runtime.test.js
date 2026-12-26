import { describe, expect, it, vi } from "vitest"
import { chartAction } from "../../../../experiments/semiotic-4/packages/dom-adapters/src/svelte.ts"
import { defineChartElement } from "../../../../experiments/semiotic-4/packages/dom-adapters/src/web-components.ts"
import { browserRequests, firstFrame, fullRange, inRange, nativeRequests, ranges, transfers } from "./press.mjs"
import { handbookRoute, pagesRoute } from "../pagesPaths.js"
import { runtimeDashboard } from "../catalog.js"

describe("framework attachments", () => {
  it("retains the chart for equivalent requests, updates live callbacks and replaces data", async () => {
    const node = document.createElement("div")
    const handle = { reset: vi.fn(), dispose: vi.fn() }
    const changed = vi.fn()
    const mount = vi.fn(() => handle)
    const config = { request: { x: 1, y: 2 }, data: [1], onChartChange: changed, tooltip: () => "before" }
    const action = chartAction(mount)(node, config)
    await Promise.resolve()
    expect(changed).toHaveBeenCalledWith(handle)
    action.update({ ...config, request: { y: 2, x: 1 }, tooltip: () => "after", data: [2] })
    expect(mount).toHaveBeenCalledTimes(1)
    expect(mount.mock.calls[0][2].tooltip({})).toBe("after")
    expect(handle.reset).toHaveBeenCalledWith([2])
    action.update({ ...config, request: { x: 2 } })
    expect(changed).toHaveBeenLastCalledWith(null)
    expect(handle.dispose).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    action.destroy()
    action.destroy()
    expect(handle.dispose).toHaveBeenCalledTimes(2)
    expect(node.childElementCount).toBe(0)
  })

  it("disposes late mounts without publishing stale data", async () => {
    const node = document.createElement("div")
    const first = Promise.withResolvers()
    const late = { dispose: vi.fn() }
    const latest = { dispose: vi.fn() }
    const config = { request: {}, data: [1], onChartChange: vi.fn() }
    const action = chartAction((_, { data }) => data[0] === 1 ? first.promise : latest)(node, config)
    action.update({ ...config, data: [2] })
    first.resolve(late)
    await first.promise
    expect(late.dispose).toHaveBeenCalledOnce()
    expect(config.onChartChange.mock.calls).toEqual([[latest]])
    action.destroy()
    expect(latest.dispose).toHaveBeenCalledOnce()
    expect(config.onChartChange).toHaveBeenLastCalledWith(null)
  })

  it("upgrades preconfigured elements, bubbles state and releases once per connection", async () => {
    const tag = "test-bindery-chart"
    const container = document.createElement("div")
    const element = document.createElement(tag)
    element.config = { request: { title: "Typesetting" } }
    document.body.append(container)
    container.append(element)
    const handles = []
    const changes = []
    const states = []
    container.addEventListener("chart-change", event => changes.push(event.detail))
    container.addEventListener("chart-state", event => states.push(event.detail))
    defineChartElement(tag, (_, request, options) => {
      options.onChange(request.title)
      const handle = { dispose: vi.fn() }
      handles.push(handle)
      return handle
    })
    await Promise.resolve()
    expect(element.chart).toBe(handles[0])
    expect(states).toEqual(["Typesetting"])
    element.remove()
    expect(handles[0].dispose).toHaveBeenCalledOnce()
    expect(element.chart).toBeNull()
    container.append(element)
    await Promise.resolve()
    expect(element.chart).toBe(handles[1])
    element.config = null
    expect(changes).toEqual([handles[0], handles[1], null])
    expect(handles[1].dispose).toHaveBeenCalledOnce()
    container.remove()
  })

  it("reports a refused mount and recovers on a corrected config", async () => {
    const Element = defineChartElement("test-refused-chart", (_, request) => {
      if (!request.ok) throw Error("Missing rows")
      return { dispose: vi.fn() }
    })
    const element = new Element()
    const errors = []
    element.addEventListener("chart-error", event => errors.push(event.detail.message))
    document.body.append(element)
    element.config = { request: { ok: false } }
    await Promise.resolve()
    expect(errors).toEqual(["Missing rows"])
    expect(element.querySelector('[role="alert"]').textContent).toBe("Missing rows")
    element.config = { request: { ok: true } }
    await Promise.resolve()
    expect(element.chart).toBeTruthy()
    expect(element.querySelector('[role="alert"]')).toBeNull()
    element.remove()
  })

  it("allows a listener to repair a rejected element synchronously", async () => {
    const Element = defineChartElement("test-repaired-chart", (_, request) => {
      if (!request.ok) throw Error("Missing rows")
      return { dispose: vi.fn() }
    })
    const element = new Element()
    element.addEventListener("chart-error", () => { element.config = { request: { ok: true } } })
    document.body.append(element)
    element.config = { request: {} }
    await Promise.resolve()
    expect(element.childElementCount).toBe(1)
    expect(element.querySelector('[role="alert"]')).toBeNull()
    const chart = element.chart
    element.remove()
    expect(chart.dispose).toHaveBeenCalledOnce()
  })
})

it("serves the dashboard at both handbook roots", () => {
  expect(handbookRoute(pagesRoute(runtimeDashboard.path))).toBe(runtimeDashboard.path)
})

it("covers every snapped brush with the same transfers in both filtered charts", () => {
  expect(ranges).toContainEqual(fullRange)
  for (let n = firstFrame; n <= transfers.length; n++) {
    const rows = transfers.slice(0, n)
    const live = browserRequests(rows, { flow: 800, side: 420 })
    expect(live.histogram).toMatchObject({
      categoryField: "station", categoryLayout: "stacked", idField: "id",
      data: rows.map(({ id, value, source }) => ({ id, x: value, station: source }))
    })
    const stations = [...new Set(rows.map(row => row.source))].sort()
    const colors = new Map(stations.map((name, i) => [name, live.histogram.theme.colors.categorical[i]]))
    expect(new Set(colors.values()).size).toBe(stations.length)
    const bubbleColors = chart => [...new Set(chart.data.rows.map(row => row.category))].map(name => colors.get(name))
    expect(live.bubble.theme.colors.categorical).toEqual(bubbleColors(live.bubble))
    for (const range of ranges) {
      const { ProcessSankey, BubbleChart, Histogram } = nativeRequests(rows, range)
      const ids = rows.filter(row => inRange(row, range)).map(row => row.id)
      expect(ids.length).toBeGreaterThan(0)
      expect(ProcessSankey.edges.map(row => row.id)).toEqual(ids)
      expect(BubbleChart.data.rows.map(row => row.id)).toEqual(ids)
      expect(Histogram.source.data).toEqual(live.histogram.data)
      expect(Histogram.source.categoryField).toBe("station")
      expect(Histogram.view).toMatchObject({
        categoryField: "station", categoryLayout: "stacked", x: live.histogram.x, theme: live.histogram.theme
      })
      expect(BubbleChart.theme.colors.categorical).toEqual(bubbleColors(BubbleChart))
    }
  }
})
