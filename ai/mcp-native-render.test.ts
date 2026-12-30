// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest"
import { nativePlan } from "./mcp-native-input"
import { BoundedRenderError } from "semiotic/server/node"
import { describeNativeFault, renderNativeMcpChart } from "./mcp-native-render"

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

it("reports why an engine stopped to the log and keeps it out of the reply", async () => {
  vi.stubEnv("SEMIOTIC_STATIC_BINARY", "/test/semiotic4-static")
  const stderr = "thread 'main' panicked at crates/static/src/scene/rect.rs:41:9:\nattempt to add with overflow: secret-label"
  const failure = new BoundedRenderError("RENDER_FAILED", "Native renderer exited before returning a frame")
  Object.defineProperty(failure, "diagnostic", { value: stderr })
  native.mockRejectedValueOnce(failure)
  const faults: unknown[] = []
  const result = await renderNativeMcpChart({ component: "BarChart", nativeSource: { chart: "bar" } },
    1000, 65536, 2, new AbortController().signal, fault => faults.push(fault))
  expect(result).toEqual({ svg: null, error: "Native renderer exited before returning a frame", code: undefined })
  expect(faults).toEqual([{ engine: "static", fault: "panic", location: "crates/static/src/scene/rect.rs:41:9" }])
  expect(JSON.stringify([result, faults])).not.toContain("secret-label")

  expect(describeNativeFault("The native renderer could not start (ENOENT)", "network"))
    .toEqual({ engine: "network", fault: "start" })
  expect(describeNativeFault("Error: inputTooLarge", "scatter")).toEqual({ engine: "scatter", fault: "exit" })

  // A reporter that throws leaves the reply as it was.
  native.mockRejectedValueOnce(failure)
  await expect(renderNativeMcpChart({ component: "BarChart", nativeSource: { chart: "bar" } },
    1000, 65536, 2, new AbortController().signal, () => { throw new Error("log sink down") }))
    .resolves.toMatchObject({ svg: null, error: "Native renderer exited before returning a frame" })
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

it("carries the suggested direction into the image and preserves both readings of a still path", () => {
  const rows = [{ id: "A", x: 2, y: 1, day: 1 }, { id: "B", x: 1, y: 3, day: 2 }, { id: "C", x: 3, y: 4, day: 3 }]
  const plan = nativePlan({ component: "auto", nativeIntent: {
    intent: "change-detection", fields: { id: "id", x: "x", y: "y", order: "day" }, rows
  } })
  expect(plan).toMatchObject({ component: "ConnectedScatterplot", choice: {
    reversal: { observed: ["B", "C"], reversed: ["B", "A"] },
    caveats: expect.arrayContaining([expect.stringContaining("when there is room")])
  } })
  expect(plan).toHaveProperty("source.direction", true)
  expect(plan).toMatchObject({ source: { version: 4, chart: "connected-scatterplot", axes: { x: { label: "x" }, y: { label: "y" } } } })
})

it("uses the same scatter request for field binding and explicit native inputs", () => {
  const plan = nativePlan({ component: "auto", nativeIntent: {
    intent: "correlation", fields: { id: "site", x: "visits", y: "orders" },
    rows: [{ site: "East", visits: 18, orders: 3 }, { site: "West", visits: 24, orders: 8 }]
  } })
  expect(plan).toMatchObject({ component: "Scatterplot", source: {
    version: 3, axes: { x: { label: "visits" }, y: { label: "orders" } },
    commands: [{ op: "replace", rows: [{ id: "East", x: 18, y: 3 }, { id: "West", x: 24, y: 8 }] }]
  } })
  if (!("source" in plan)) throw Error("Expected a scatter source")
  const { component, source } = plan
  expect(nativePlan({ component, nativeSource: source })).toEqual({ component, source })
  expect(nativePlan({ component, nativeSource: { ...source, version: 2 } })).toHaveProperty("error")
})

it("reports the actual subpixel comparison before launching a native renderer", async () => {
  const result = await renderNativeMcpChart({
    component: "auto", nativeIntent: { intent: "compare-categories", fields: { id: "key", category: "key", value: "sales" },
      rows: [{ key: "East", sales: 999 }, { key: "West", sales: 1000 }] }
  }, 1000, 65536, 2, new AbortController().signal)
  expect(result.view).toBe("table")
  expect(result.choice?.diagnostics[0]).toMatchObject({ code: "INDISTINGUISHABLE_BARS",
    witness: { ids: ["East", "West"], minimum: 1, unit: "css-px" } })
  expect(native).not.toHaveBeenCalled()
})

it("binds a solver profile to its own component before starting Rust", () => {
  const component = "StackedAreaChart"
  const nativeSource = { version: 1, chart: "stacked-area", plot: { width: 240, height: 120 },
    data: { series: ["A"], rows: [{ id: "first", values: [3] }] } }
  expect(nativePlan({ component, nativeSource })).toEqual({ component, source: nativeSource })
  for (const invalid of [{ chart: "area" }, { version: 2 }, { data: undefined }, { plot: undefined }]) {
    expect(nativePlan({ component, nativeSource: { ...nativeSource, ...invalid } })).toHaveProperty("error")
  }
  expect(nativePlan({ component: "GeoFrame", nativeSource })).toHaveProperty("error")
})

it("keeps the record view and the map camera in their own native request formats", () => {
  const component = "WeightedMatrix"
  const nativeSource = { version: 1, chart: "weighted-matrix", sets: ["A", "B"], theme: "dark",
    data: [{ id: "a", sets: ["A", "B"] }] }
  expect(nativePlan({ component, nativeSource })).toEqual({ component, source: nativeSource })
  for (const invalid of [{ chart: "weighted-network" }, { version: 2 }, { data: {} }, { plot: { width: 100, height: 80 } }]) {
    expect(nativePlan({ component, nativeSource: { ...nativeSource, ...invalid } })).toHaveProperty("error")
  }
  const map = { version: 1, chart: "geo-frame", plot: { width: 360, height: 240 },
    view: { center: [0, 20], zoom: 3 }, data: { points: [{ id: "west", position: [-12, 20], value: 2 }] } }
  expect(nativePlan({ component: "GeoFrame", nativeSource: map })).toEqual({ component: "GeoFrame", source: map })
  expect(nativePlan({ component: "GeoCustomChart", nativeSource: map })).toHaveProperty("error")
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

it("binds built-in network layouts without treating custom browser code as a native request", () => {
  const nodes = [{ id: "A" }]
  for (const kind of ["arc", "radial", "force"]) {
    expect(nativePlan({ component: "Network", nativeSource: { kind, nodes } })).toMatchObject({ networkKind: kind })
  }
  for (const [component, kind] of [["Network", "positioned"], ["Network", "chord"], ["ForceDirectedGraph", "arc"]]) {
    expect(nativePlan({ component, nativeSource: { kind, nodes } })).toHaveProperty("error")
  }
})

it("keeps editable modules independent of column names and cell contents", () => {
  const field = '"); throw Error("injected") //'
  const rows = [{ key: "A", [field]: 1 }, { key: "B", [field]: 7 }]
  const input = { intent: "distribution", rows, fields: { id: "key", value: field } }
  const plan = nativePlan({ component: "auto", nativeIntent: input })
  if (!("source" in plan)) throw Error("Expected a chart")
  expect(plan.choice?.component).toBe("Histogram")
  expect(plan.choice?.editable?.javascript).toContain("mountHistogram")
  expect(plan.choice?.editable?.javascript).not.toContain("injected")
  expect(plan.choice?.editable?.request).toMatchObject({ xField: field })
  const table = nativePlan({ component: "auto", nativeIntent: { ...input, audience: "agent" } })
  if (!("table" in table)) throw Error("Expected a table")
  expect(table.choice.editable).toBeUndefined()
})
