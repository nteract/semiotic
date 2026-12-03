import { describe, it, expect } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { lineageDagLayout, type LineageDagConfig } from "./lineageDag"
import type { NetworkLayoutContext } from "../stream/networkCustomLayout"
import type { RealtimeNode, RealtimeEdge, NetworkRectNode, NetworkCircleNode, NetworkCurvedEdge } from "../stream/networkTypes"

function makeCtx(
  config: LineageDagConfig,
  nodes: RealtimeNode[],
  edges: RealtimeEdge[],
  selection?: NetworkLayoutContext<LineageDagConfig>["selection"],
  plot = { x: 0, y: 0, width: 900, height: 400 }
): NetworkLayoutContext<LineageDagConfig> {
  return {
    nodes,
    edges,
    dimensions: { width: plot.width, height: plot.height, plot },
    theme: { semantic: { border: "#888", surface: "#222" }, categorical: ["#4e79a7", "#f28e2c"] },
    resolveColor: (key) => key,
    config,
    selection,
  }
}

// 3-layer DAG: source → {aggregate, filter} → sink, plus a back-edge sink→aggregate.
const nodes: RealtimeNode[] = [
  { id: "src", x: 0, y: 0, data: { id: "src", x: 0, y: 0, partition: "topic-source", semantic: "source", label: "orders" } },
  { id: "agg", x: 1, y: -0.5, data: { id: "agg", x: 1, y: -0.5, partition: "processor", semantic: "aggregate", label: "KSTREAM-AGGREGATE-0000000007", stores: ["hourly-revenue", "changelog"] } },
  { id: "flt", x: 1, y: 0.5, data: { id: "flt", x: 1, y: 0.5, partition: "processor", semantic: "filter", label: "confirmed-only" } },
  { id: "snk", x: 2, y: 0, data: { id: "snk", x: 2, y: 0, partition: "topic-sink", semantic: "sink", label: "revenue-out" } },
] as unknown as RealtimeNode[]

const edges: RealtimeEdge[] = [
  { source: "src", target: "agg", data: { source: "src", target: "agg", edgeType: "internal", isBackEdge: false } },
  { source: "src", target: "flt", data: { source: "src", target: "flt", edgeType: "internal", isBackEdge: false } },
  { source: "agg", target: "snk", data: { source: "agg", target: "snk", edgeType: "internal", isBackEdge: false } },
  { source: "flt", target: "snk", data: { source: "flt", target: "snk", edgeType: "internal", isBackEdge: false } },
  { source: "snk", target: "agg", data: { source: "snk", target: "agg", edgeType: "topic-bridge", isBackEdge: true } },
] as unknown as RealtimeEdge[]

const baseConfig: LineageDagConfig = { layerCount: 3, maxLayerSize: 2 }

describe("lineageDagLayout", () => {
  it("emits exactly one scene node per node (the single hit-testable unit)", () => {
    const r = lineageDagLayout(makeCtx(baseConfig, nodes, edges))
    expect(r.sceneNodes).toHaveLength(4)
    for (const n of r.sceneNodes!) {
      expect(n.type).toBe("rect")
      expect(n.id).toBeTruthy()
      expect(n.datum).toBeTruthy() // carries the datum so hover/click resolve to the node
    }
    // one edge per input edge
    expect(r.sceneEdges).toHaveLength(5)
    // composite glyph chrome rides the overlay layer
    expect(r.overlays).toBeTruthy()
  })

  it("maps logical layer/row into the plot rect, left → right", () => {
    const r = lineageDagLayout(makeCtx(baseConfig, nodes, edges))
    const byId = Object.fromEntries(r.sceneNodes!.map((n) => [n.id!, n as NetworkRectNode]))
    // src (layer 0) is left of agg (layer 1) is left of snk (layer 2)
    expect(byId.src.x).toBeLessThan(byId.agg.x)
    expect(byId.agg.x).toBeLessThan(byId.snk.x)
    // within plot bounds
    for (const n of r.sceneNodes as NetworkRectNode[]) {
      expect(n.x).toBeGreaterThanOrEqual(-1)
      expect(n.x + n.w).toBeLessThanOrEqual(901)
    }
  })

  it("renders back-edges visibly distinct (dashed + danger color)", () => {
    const r = lineageDagLayout(makeCtx(baseConfig, nodes, edges))
    const back = (r.sceneEdges as NetworkCurvedEdge[]).find((e) => e.datum && (e.datum as { isBackEdge?: boolean }).isBackEdge)
    expect(back).toBeTruthy()
    expect(back!.style.strokeDasharray).toBeTruthy()
    const forward = (r.sceneEdges as NetworkCurvedEdge[]).find((e) => !(e.datum as { isBackEdge?: boolean }).isBackEdge)
    expect(forward!.style.strokeDasharray).toBeFalsy()
    // back-edge uses a loop (its path differs from a straight forward S-curve)
    expect(back!.pathD).not.toEqual(forward!.pathD)
  })

  it("dims nodes outside a caller-supplied reachable set", () => {
    const r = lineageDagLayout(makeCtx({ ...baseConfig, reachableIds: ["src", "agg", "snk"], dimOpacity: 0.1 }, nodes, edges))
    const byId = Object.fromEntries(r.sceneNodes!.map((n) => [n.id!, n]))
    expect(byId.flt.style.opacity).toBe(0.1) // out of reach → dimmed
    expect(byId.agg.style.opacity).toBe(1) // in reach → full
  })

  it("dims an edge when either endpoint is dimmed", () => {
    const r = lineageDagLayout(makeCtx({ ...baseConfig, reachableIds: ["src", "agg", "snk"], dimOpacity: 0.1, edgeOpacity: 0.5 }, nodes, edges))
    const edgeTo = (tid: string) =>
      (r.sceneEdges as NetworkCurvedEdge[]).find((e) => (e.datum as { target?: string }).target === tid)
    expect(edgeTo("flt")!.style.opacity).toBeLessThan(0.5) // src→flt: flt dimmed
    expect(edgeTo("snk")!.style.opacity).toBe(0.5) // agg→snk: both in reach
  })

  it.each([null, undefined])("retains type and arrow colors on orthogonal back edges (%s)", back => {
    const result = lineageDagLayout(makeCtx({
      ...baseConfig, edgeShape: "orthogonal", edgeCornerRadius: 6,
      edgeColors: { back, "topic-bridge": "#00aa00" },
    }, nodes, edges))
    const routed = result.sceneEdges as NetworkCurvedEdge[]
    expect(routed.every(edge => !edge.pathD.includes("C"))).toBe(true)
    expect(routed.some(edge => edge.pathD.includes("Q"))).toBe(true)
    expect(routed.at(-1)?.style).toMatchObject({ stroke: "#00aa00", strokeDasharray: "5 4" })
    expect(renderToStaticMarkup(result.overlays)).toContain('fill="#00aa00"')
  })

  it("emits native, themed SVG labels on static cards", () => {
    const result = lineageDagLayout({ ...makeCtx(baseConfig, nodes, edges), isStatic: true })
    const svg = renderToStaticMarkup(result.overlays)
    expect(svg).toContain("<title>orders</title>")
    expect(svg).not.toMatch(/foreignObject|var\(--|dominant-baseline/)
    expect(result.sceneEdges?.[0].style.stroke).toBe("#888")
  })

  it("uses readable native text on dark and light static cards", () => {
    const ctx = makeCtx({ ...baseConfig, lod: "full", partitionColors: { "topic-sink": "#fff" } }, nodes, edges)
    ctx.theme.semantic = { text: "#222", textSecondary: "#444" }
    const { overlays } = lineageDagLayout({ ...ctx, isStatic: true })
    const svg = renderToStaticMarkup(createElement("svg", null, overlays))
    expect(svg).toMatch(/fill="#fff"><title>orders<\/title>/)
    expect(svg).toMatch(/fill="#222"><title>revenue-out<\/title>/)
    expect(svg).toMatch(/fill="#fff">T<\/text>/)
  })

  it("draws the selection ring on the selected node only, host-driven", () => {
    const r = lineageDagLayout(makeCtx({ ...baseConfig, selectedId: "agg", accentColor: "#ff0" }, nodes, edges))
    const byId = Object.fromEntries(r.sceneNodes!.map((n) => [n.id!, n]))
    expect(byId.agg.style.stroke).toBe("#ff0")
    expect(byId.agg.style.strokeWidth).toBe(3)
    expect(byId.flt.style.strokeWidth).toBe(1)
  })

  it("honors the shared selection predicate from ctx.selection (LinkedCharts)", () => {
    const r = lineageDagLayout(
      makeCtx(baseConfig, nodes, edges, {
        isActive: true,
        predicate: (d) => (d as { id?: string }).id === "agg",
      })
    )
    const byId = Object.fromEntries(r.sceneNodes!.map((n) => [n.id!, n]))
    expect(byId.agg.style.opacity).toBe(1) // matches selection
    expect(byId.src.style.opacity).toBeLessThan(1) // not selected → dim
  })

  it("applies configurable edge widths (forward + back)", () => {
    const def = lineageDagLayout(makeCtx(baseConfig, nodes, edges)).sceneEdges as NetworkCurvedEdge[]
    expect(def.find((e) => !(e.datum as { isBackEdge?: boolean }).isBackEdge)!.style.strokeWidth).toBe(1.25)
    expect(def.find((e) => (e.datum as { isBackEdge?: boolean }).isBackEdge)!.style.strokeWidth).toBe(1.5)

    const wide = lineageDagLayout(makeCtx({ ...baseConfig, edgeWidth: 3 }, nodes, edges)).sceneEdges as NetworkCurvedEdge[]
    expect(wide.find((e) => !(e.datum as { isBackEdge?: boolean }).isBackEdge)!.style.strokeWidth).toBe(3)
    // backEdgeWidth falls back to edgeWidth when unset
    expect(wide.find((e) => (e.datum as { isBackEdge?: boolean }).isBackEdge)!.style.strokeWidth).toBe(3)
  })

  it("strengthens edges left undimmed by a reach, and only those", () => {
    const config = {
      ...baseConfig,
      edgeOpacity: 0.5,
      edgeWidth: 1.25,
      highlightEdgeOpacity: 1,
      highlightEdgeWidth: 3,
    }
    const edgeTo = (result: ReturnType<typeof lineageDagLayout>, tid: string) =>
      (result.sceneEdges as NetworkCurvedEdge[]).find(
        (e) => (e.datum as { target?: string; isBackEdge?: boolean }).target === tid
      )!
    const rest = lineageDagLayout(makeCtx(config, nodes, edges))
    expect(edgeTo(rest, "snk").style).toMatchObject({ opacity: 0.5, strokeWidth: 1.25 })

    const reach = lineageDagLayout(
      makeCtx({ ...config, reachableIds: ["src", "agg", "snk"], dimOpacity: 0.1 }, nodes, edges)
    )
    expect(edgeTo(reach, "snk").style).toMatchObject({ opacity: 1, strokeWidth: 3 })
    // src→flt: flt is dimmed, so the edge keeps its dimmed opacity and width
    expect(edgeTo(reach, "flt").style.opacity).toBeLessThan(0.5)
    expect(edgeTo(reach, "flt").style.strokeWidth).toBe(1.25)
  })

  it("rims dots with their partition outline; the selection ring still wins", () => {
    const r = lineageDagLayout(
      makeCtx(
        {
          ...baseConfig,
          lod: "dot",
          selectedId: "agg",
          accentColor: "#ff0",
          partitionStrokeColors: { processor: "#123456" },
          dotStrokeWidth: 1.5,
        },
        nodes,
        edges
      )
    )
    const byId = Object.fromEntries(r.sceneNodes!.map((n) => [n.id!, n as NetworkCircleNode]))
    expect(byId.flt.style).toMatchObject({ stroke: "#123456", strokeWidth: 1.5 })
    expect(byId.agg.style).toMatchObject({ stroke: "#ff0", strokeWidth: 2 })
    // no outline for a partition the map leaves out
    expect(byId.src.style).toMatchObject({ stroke: "transparent", strokeWidth: 0 })
  })

  it("outlines containers with their partition outline in place of the border", () => {
    const r = lineageDagLayout(
      makeCtx(
        { ...baseConfig, borderColor: "#555", partitionStrokeColors: { processor: "#123456" } },
        nodes,
        edges
      )
    )
    const byId = Object.fromEntries(r.sceneNodes!.map((n) => [n.id!, n as NetworkRectNode]))
    expect(byId.flt.style.stroke).toBe("#123456")
    expect(byId.src.style.stroke).toBe("#555")
  })

  it("collapses to dot circles with no glyph overlay in dot LOD", () => {
    const r = lineageDagLayout(makeCtx({ ...baseConfig, lod: "dot" }, nodes, edges))
    for (const n of r.sceneNodes!) expect(n.type).toBe("circle")
    const r0 = r.sceneNodes![0] as NetworkCircleNode
    expect(r0.r).toBeGreaterThan(0)
    expect(renderToStaticMarkup(r.overlays)).not.toContain("lineage-dag-glyphs")
    expect(renderToStaticMarkup(r.overlays).match(/recipe-edge-arrow/g)).toHaveLength(5)
  })

  it("auto-derives a tighter LOD when the plot is crowded", () => {
    // 3 layers in a 120px-wide plot → no room for full glyphs.
    const tight = makeCtx(baseConfig, nodes, edges, undefined, { x: 0, y: 0, width: 120, height: 80 })
    const r = lineageDagLayout(tight)
    // crowded → dots (no overlay) rather than full glyphs
    expect(renderToStaticMarkup(r.overlays)).not.toContain("lineage-dag-glyphs")
  })

  it("is deterministic — identical input yields identical geometry", () => {
    const a = lineageDagLayout(makeCtx(baseConfig, nodes, edges))
    const b = lineageDagLayout(makeCtx(baseConfig, nodes, edges))
    const geo = (r: typeof a) => (r.sceneNodes as NetworkRectNode[]).map((n) => [n.id, n.x, n.y, n.w, n.h])
    expect(geo(a)).toEqual(geo(b))
  })

  it("omits the background layer when no hull accessor is configured", () => {
    const result = lineageDagLayout(makeCtx(baseConfig, nodes, edges))
    expect(Object.prototype.hasOwnProperty.call(result, "backgrounds")).toBe(false)
  })

  it("emits one deterministic, non-interactive background hull per sorted group", () => {
    const groupedNodes = nodes.map((node, index) => ({
      ...node,
      data: {
        ...(node.data as Record<string, unknown>),
        subtopologyId: index % 2 === 0 ? "zeta" : "alpha",
      },
    })) as RealtimeNode[]
    const config: LineageDagConfig = {
      ...baseConfig,
      hullGroupAccessor: "subtopologyId",
      hullColors: { alpha: "#123456" },
      hullLabel: (group) => `Group ${group}`,
    }

    const first = renderToStaticMarkup(lineageDagLayout(makeCtx(config, groupedNodes, edges)).backgrounds)
    const second = renderToStaticMarkup(lineageDagLayout(makeCtx(config, groupedNodes, edges)).backgrounds)

    expect(first).toBe(second)
    expect((first.match(/class="lineage-dag-hull"/g) ?? [])).toHaveLength(2)
    expect(first.indexOf('data-lineage-hull="alpha"')).toBeLessThan(
      first.indexOf('data-lineage-hull="zeta"')
    )
    expect(first).toContain('fill="#123456"')
    expect(first).toContain('fill-opacity="0.08"')
    expect(first).toContain('stroke-opacity="0.4"')
    expect(first).toContain("pointer-events:none")
    expect(first).toContain("Group alpha")
    expect(first).toContain(" Q")
  })

  it("dims a hull only when its whole group is outside reachableIds", () => {
    const groupedNodes = nodes.map((node, index) => ({
      ...node,
      data: {
        ...(node.data as Record<string, unknown>),
        subtopologyId: index < 2 ? "reachable" : "outside",
      },
    })) as RealtimeNode[]
    const result = lineageDagLayout(makeCtx({
      ...baseConfig,
      hullGroupAccessor: "subtopologyId",
      reachableIds: ["src"],
      dimOpacity: 0.1,
    }, groupedNodes, edges))
    const markup = renderToStaticMarkup(result.backgrounds)

    expect(markup).toMatch(/data-lineage-hull="outside" opacity="0\.1"/)
    expect(markup).not.toMatch(/data-lineage-hull="reachable" opacity=/)
  })

  it("dims a hull when its whole group is excluded by shared selection", () => {
    const groupedNodes = nodes.map((node, index) => ({
      ...node,
      data: {
        ...(node.data as Record<string, unknown>),
        subtopologyId: index < 2 ? "focus" : "outside",
      },
    })) as RealtimeNode[]
    const result = lineageDagLayout(makeCtx({
      ...baseConfig,
      hullGroupAccessor: "subtopologyId",
      dimOpacity: 0.1,
    }, groupedNodes, edges, {
      isActive: true,
      predicate: (datum) => (datum as { id?: string }).id === "agg",
    }))
    const markup = renderToStaticMarkup(result.backgrounds)

    expect(markup).toMatch(/data-lineage-hull="outside" opacity="0\.1"/)
    expect(markup).not.toMatch(/data-lineage-hull="focus" opacity=/)
  })

  it("auto-computes layerCount/maxLayerSize from node coords when omitted", () => {
    const r = lineageDagLayout(makeCtx({}, nodes, edges))
    expect(r.sceneNodes).toHaveLength(4)
    // still maps left→right
    const byId = Object.fromEntries(r.sceneNodes!.map((n) => [n.id!, n as NetworkRectNode]))
    expect(byId.src.x).toBeLessThan(byId.snk.x)
  })

  it("treats inherited object keys as unmapped partition and edge colors", () => {
    const prototypeNodes = [
      {
        id: "source",
        x: 0,
        y: 0,
        data: {
          id: "source",
          x: 0,
          y: 0,
          partition: "constructor",
          semantic: "source",
          label: "source"
        }
      },
      {
        id: "sink",
        x: 1,
        y: 0,
        data: {
          id: "sink",
          x: 1,
          y: 0,
          partition: "toString",
          semantic: "sink",
          label: "sink"
        }
      }
    ] as unknown as RealtimeNode[]
    const prototypeEdges = [
      {
        source: "source",
        target: "sink",
        data: {
          source: "source",
          target: "sink",
          edgeType: "constructor"
        }
      }
    ] as unknown as RealtimeEdge[]

    const result = lineageDagLayout(
      makeCtx(
        { layerCount: 2, maxLayerSize: 1 },
        prototypeNodes,
        prototypeEdges
      )
    )

    for (const node of result.sceneNodes ?? []) {
      expect(node.style.fill).toBe("#5a5a6a")
    }
    expect(result.sceneEdges?.[0]?.style.stroke).toBe(
      "var(--semiotic-border, #6b6b7d)"
    )
  })
})
