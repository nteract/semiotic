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
