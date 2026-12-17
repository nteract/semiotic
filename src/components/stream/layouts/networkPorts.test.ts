import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { createMockCanvasContext } from "../../../test-utils/canvasMock"
import { spreadEdgePorts } from "../../recipes/edgeRouter"
import { networkSceneEdgeToSVG } from "../SceneToSVGNetwork"
import { networkEdgeRenderer } from "../renderers/networkEdgeRenderer"
import type { RealtimeNode, RealtimeEdge } from "../networkTypes"
import { forceLayoutPlugin } from "./forceLayoutPlugin"
import { orbitLayoutPlugin } from "./orbitLayoutPlugin"

const turn = 2 * Math.PI
function gaps(angles: number[]) {
  const sorted = angles.map(a => (a % turn + turn) % turn).sort((a,b) => a - b)
  return sorted.map((a, i) => ((sorted[i + 1] ?? (sorted[0] + turn)) - a) * 360 / turn)
}

describe("spreadEdgePorts", () => {
  const circle = { cx: 20, cy: 50, r: 10 }
  it("separates a cluster across zero without disturbing a remote edge", () => {
    const ports = spreadEdgePorts(circle, [0.01, Math.PI, -0.01, 0], 30)
    expect(Math.min(...gaps(ports.map(p => p.angle)))).toBeCloseTo(30)
    expect(ports[1].x).toBeCloseTo(10)
    for (const { x, y } of ports) expect(Math.hypot(x - 20, y - 50)).toBeCloseTo(10)
    expect(spreadEdgePorts(circle, [])).toEqual([])
  })

  it("caps crowded hubs and intersects each ray with a box side", () => {
    const ports = spreadEdgePorts({ cx: 0, cy: 0, width: 80, height: 20 }, Array(12).fill(0), 45)
    for (const g of gaps(ports.map(p => p.angle))) expect(g).toBeCloseTo(30)
    for (const { x, y } of ports) expect(Math.max(Math.abs(x)/40, Math.abs(y)/10)).toBeCloseTo(1)
    expect(new Set(ports.map(p => p.x + "," + p.y)).size).toBe(12)
  })
})

const nodes: RealtimeNode[] = ["A","B","C"].map((id, i) => ({
  id, x: i ? 200 : 50, y: i === 2 ? 110 : 100, x0: 0, x1: 0, y0: 0, y1: 0, width: 0, height: 0, value: 1
}))
const edge = (source: string, target: string): RealtimeEdge =>
  ({ source, target, value: 1, y0: 0, y1: 0, sankeyWidth: 0 })

describe.each([forceLayoutPlugin, orbitLayoutPlugin])("boundary routing", plugin => {
  afterEach(() => vi.unstubAllGlobals())
  const scene = (edges: RealtimeEdge[], edgePortGap?: number) => plugin.buildScene(nodes, edges, {
    chartType: plugin === forceLayoutPlugin ? "force" : "orbit", edgePortGap, nodeSize: 10, orbitShowRings: false
  }, [300, 200]).sceneEdges

  it("leaves default line, quadratic and loop paths unchanged", () => {
    const links = scene([edge("A","B"), edge("B","A"), edge("A","A"), edge("A","C")])
    expect(links).toMatchObject([
      { type: "curved", pathD: "M50,100 Q125,86 200,100" },
      { type: "curved", pathD: "M200,100 Q125,114 50,100" },
      { type: "curved", pathD: "M50,100 c40,-20 40,20 0,0" },
      { type: "line", x1: 50, y1: 100, x2: 200, y2: 110 }
    ])
  })

  it.each([16, 284])("keeps a loop inside the plot at x=%d", x => {
    const [loop] = plugin.buildScene([{ ...nodes[0], x }], [edge("A", "A")], {
      chartType: plugin === forceLayoutPlugin ? "force" : "orbit",
      nodeSize: 16, edgePortGap: 36, orbitShowRings: false
    }, [300, 200]).sceneEdges
    expect(loop.type).toBe("curved")
    if (loop.type !== "curved") return
    const coordinates = loop.pathD.slice(1).split(/[, C]+/).map(Number)
    for (const i of [0, 2, 4, 6]) {
      expect(coordinates[i]).toBeGreaterThan(0)
      expect(coordinates[i]).toBeLessThan(300)
    }
  })

  it("routes parallel, nearby and loop ends together on the boundary and paints identical canvas and SVG paths", () => {
    const edges = [edge("A","B"), edge("B","A"), edge("A","A"), edge("A","C")]
    const links = scene(edges, 24)
    const paths = links.map(link => link.type === "curved" ? link.pathD : "")
    const coords = paths.map(p => p.slice(1).split(/[, C]+/).map(Number))
    const atA = [coords[0], coords[1].slice(6), coords[2], coords[2].slice(6), coords[3]]
    const angles = atA.map(([x,y]) => {
      expect(Math.hypot(x-50, y-100)).toBeCloseTo(10)
      return Math.atan2(y-100, x-50)
    })
    expect(Math.min(...gaps(angles))).toBeCloseTo(24)
    expect(coords[0][1]).toBeLessThan(coords[1][7])
    expect(coords[0][7]).toBeLessThan(coords[1][1])
    expect(links.map(link => link.datum)).toEqual(edges)
    vi.stubGlobal("Path2D", class { constructor(public d: string) {} })
    const ctx = createMockCanvasContext()
    networkEdgeRenderer(ctx as unknown as CanvasRenderingContext2D, links)
    paths.forEach((path, i) => {
      expect(ctx.stroke).toHaveBeenNthCalledWith(i+1, expect.objectContaining({ d: path }))
      expect(renderToStaticMarkup(networkSceneEdgeToSVG(links[i], i))).toContain('d="' + path + '"')
    })
  })
})
