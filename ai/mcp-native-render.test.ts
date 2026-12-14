// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest"
import { renderNativeMcpChart } from "./mcp-native-render"

const native = vi.hoisted(() => vi.fn())
vi.mock("semiotic/server/node", async (original) => ({
  ...await original<typeof import("semiotic/server/node")>(),
  createBoundedRenderer: () => ({ native, close() {} })
}))

const frame = { svg: "<svg/>", semanticScene: { version: 1, sourceRevision: null,
  evidence: { component: "BarChart", ariaLabel: "Inventory", sourceRowCount: 0,
    drawnRowCount: 0, omittedRowCount: 0, markCount: 0 },
  table: { columns: ["Day", "Items"], rows: [], offset: 0, nextOffset: null, totalRows: 0 } } }
const args = { component: "BarChart", nativeSource: { chart: "bar" }, nativeView: "answer-chart",
  nativeAnswer: { sourceId: "warehouse", question: { kind: "overview" } } }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  native.mockReset()
})

it("charges source grounding and derived geometry to the same native render budget", async () => {
  vi.stubEnv("SEMIOTIC_STATIC_BINARY", "/test/semiotic4-static")
  let elapsed = 0
  vi.spyOn(performance, "now").mockImplementation(() => elapsed)
  native.mockImplementation(() => { elapsed += 60; return Promise.resolve(frame) })
  const controller = new AbortController()
  const timedOut = await renderNativeMcpChart(args, 100, 65536, 2, controller.signal)
  expect(timedOut).toMatchObject({ code: "MCP_RENDER_TIMEOUT", svg: null })
  expect(timedOut.chartAnswer).toBeUndefined()
  expect(native).toHaveBeenCalledTimes(2)

  native.mockImplementation(() => { elapsed += 10; return Promise.resolve(frame) })
  const next = await renderNativeMcpChart(args, 100, 65536, 2, controller.signal)
  expect(next.view).toBe("answer-chart")
  expect(next.chartAnswer?.status).toBe("answered")
})

it("checks cancellation before publishing a derived answer frame", async () => {
  vi.stubEnv("SEMIOTIC_STATIC_BINARY", "/test/semiotic4-static")
  const controller = new AbortController()
  native.mockResolvedValueOnce(frame).mockImplementationOnce(() => {
    controller.abort()
    return Promise.resolve(frame)
  })
  const result = await renderNativeMcpChart(args, 1000, 65536, 2, controller.signal)
  expect(result).toMatchObject({ code: "MCP_RENDER_CANCELLED", svg: null })
  expect(result.chartAnswer).toBeUndefined()
})

it("keeps ambiguous order in an exact table without starting an engine", async () => {
  const result = await renderNativeMcpChart({
    component: "auto",
    nativeIntent: {
      intent: "change-detection", fields: { x: "price", y: "sales", order: "day", id: "store" },
      rows: [{ store: "A", price: 7, sales: 5, day: 2 }, { store: "B", price: 3, sales: 11, day: 1 }]
    }
  }, 1000, 65536, 2, new AbortController().signal)
  expect(result.view).toBe("table")
  expect(result.choice?.diagnostics[0].code).toBe("AMBIGUOUS_ORDER")
  expect(result.table?.rows).toEqual([{ id: "A", cells: [7, 5, 2] }, { id: "B", cells: [3, 11, 1] }])
  expect(native).not.toHaveBeenCalled()
})

it("bounds the product of count axes even for a single row", async () => {
  const result = await renderNativeMcpChart({
    component: "Heatmap",
    nativeSource: {
      source: { chart: "heatmap", x: { bins: 10001 }, y: { categories: ["a", "b"] }, data: [{ x: 0, y: "a" }] },
      view: { chart: "heatmap" }
    }
  }, 1000, 65536, 2, new AbortController().signal)
  expect(result.error).toMatch(/20000 cells/)
  expect(native).not.toHaveBeenCalled()
})

it("refuses to ground an answer in a different chart's scene", async () => {
  vi.stubEnv("SEMIOTIC_STATIC_BINARY", "/test/semiotic4-static")
  native.mockResolvedValueOnce(frame)
  const result = await renderNativeMcpChart({
    ...args, component: "LineChart", nativeSource: { chart: "line" }
  }, 1000, 65536, 2, new AbortController().signal)
  expect(result.error).toMatch(/does not match/)
  expect(result.chartAnswer).toBeUndefined()
  expect(native).toHaveBeenCalledTimes(1)
})
