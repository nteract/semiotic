import "../../test-utils/provideNetworkIntroEngine"
import { describe, expect, it } from "vitest"
import { registerBuiltInNetworkLayouts } from "./layouts/registerBuiltIn"
import { NetworkPipelineStore } from "./NetworkPipelineStore"
import type {
  NetworkCircleNode,
  NetworkPipelineConfig,
  NetworkRectNode,
  NetworkSceneNode
} from "./networkTypes"
import type { ResolvedIntro } from "./pipelineTransitionUtils"

registerBuiltInNetworkLayouts()

const size: [number, number] = [600, 400]
const intro = (overrides: Partial<ResolvedIntro> = {}): ResolvedIntro => ({
  kind: "auto", stagger: 0, delay: 0, ...overrides
})
const graphNodes = [{ id: "A" }, { id: "B" }, { id: "C" }, { id: "D" }]
const graphEdges = [
  { source: "A", target: "C", value: 30 },
  { source: "B", target: "C", value: 10 },
  { source: "C", target: "D", value: 40 }
]
const hierarchy = {
  name: "root",
  children: [
    { name: "a", value: 5 },
    { name: "b", value: 10 },
    { name: "c", value: 20 }
  ]
}

/** A store on a controllable clock with its first layout and scene built. */
function build(
  chartType: NetworkPipelineConfig["chartType"],
  introAnimation: NetworkPipelineConfig["introAnimation"],
  overrides: Partial<NetworkPipelineConfig> = {}
) {
  let time = 0
  const store = new NetworkPipelineStore({
    chartType,
    nodeIDAccessor: chartType === "sankey" || chartType === "force" || chartType === "chord" ? "id" : "name",
    sourceAccessor: "source",
    targetAccessor: "target",
    valueAccessor: "value",
    transition: { duration: 1000, easing: "linear" },
    introAnimation,
    clock: () => time,
    ...overrides
  })
  if (chartType === "sankey" || chartType === "force" || chartType === "chord") {
    store.ingestBounded(graphNodes, graphEdges, size)
  } else {
    store.ingestHierarchy(hierarchy, size)
  }
  store.buildScene(size)
  return {
    store,
    /** One frame: advance the clock, then rebuild the scene as the paint loop does. */
    frame: (to: number) => {
      time = to
      const animating = store.advanceTransition(to)
      store.buildScene(size)
      return animating
    },
    opacities: () => store.sceneNodes.map((node) => node.style.opacity),
    edgeOpacities: () => store.sceneEdges.map((edge) => edge.style.opacity)
  }
}

/** The same chart with no animation: the state every intro must end in. */
const settled = (chartType: NetworkPipelineConfig["chartType"], overrides: Partial<NetworkPipelineConfig> = {}) =>
  build(chartType, false, { transition: { duration: 0 }, ...overrides }).store
const box = (node: NetworkSceneNode) =>
  node.type === "rect" ? [node.x, node.y, node.w, node.h] : node.type === "circle" ? [node.cx, node.cy, node.r] : []
const boxes = (store: NetworkPipelineStore) => store.sceneNodes.map(box)

describe("NetworkPipelineStore intro kinds", () => {
  it("skips a zero-duration intro with a positive update duration", () => {
    const { store } = build("sankey", intro({ kind: "grow", duration: 0 }))
    expect(store.transition).toBeNull()
    expect(store.sceneNodes.length).toBeGreaterThan(0)
  })

  it("keeps the center-origin intro for `auto` on a settled layout", () => {
    const { store, frame } = build("sankey", intro())
    expect(store.transition).toMatchObject({ intro: true, duration: 1000 })
    for (const node of store.nodes.values()) {
      expect([node.x0, node.x1]).toEqual([300, 300])
      expect([node.y0, node.y1]).toEqual([200, 200])
    }
    expect(store.sceneNodes).toHaveLength(0)
    // Bands start with no width and widen with the nodes.
    const widths = [...settled("sankey").edges.values()].map((edge) => edge.sankeyWidth)
    expect([...store.edges.values()].map((edge) => edge.sankeyWidth)).toEqual(widths.map(() => 0))
    frame(500)
    expect([...store.edges.values()].map((edge) => edge.sankeyWidth)).toEqual(widths.map((width) => width / 2))
    frame(1000)
    expect(store.transition).toBeNull()
    expect(boxes(store)).toEqual(boxes(settled("sankey")))
  })

  it("grows a Sankey's nodes and bands in place from zero thickness", () => {
    const { store, frame } = build("sankey", intro({ kind: "grow" }))
    const target = settled("sankey")
    for (const [id, node] of store.nodes) {
      const end = target.nodes.get(id)!
      // Columns are already where they belong; only the thickness is missing.
      expect([node.x0, node.x1]).toEqual([end.x0, end.x1])
      expect(node.y1 - node.y0).toBe(0)
      expect(node.y0).toBeCloseTo((end.y0 + end.y1) / 2)
    }
    for (const edge of store.edges.values()) expect(edge.sankeyWidth).toBe(0)

    frame(500)
    for (const [id, node] of store.nodes) {
      const end = target.nodes.get(id)!
      expect(node.y1 - node.y0).toBeCloseTo((end.y1 - end.y0) / 2)
      expect((node.y0 + node.y1) / 2).toBeCloseTo((end.y0 + end.y1) / 2)
    }
    const widths = [...target.edges.values()].map((edge) => edge.sankeyWidth)
    expect([...store.edges.values()].map((edge) => edge.sankeyWidth)).toEqual(widths.map((width) => width / 2))
    // Halfway, every band still sits inside the nodes it joins.
    for (const edge of store.edges.values()) {
      if (typeof edge.source === "string" || typeof edge.target === "string") throw new Error("unresolved edge")
      expect(edge.y0 - edge.sankeyWidth / 2).toBeGreaterThanOrEqual(edge.source.y0 - 1e-8)
      expect(edge.y0 + edge.sankeyWidth / 2).toBeLessThanOrEqual(edge.source.y1 + 1e-8)
      expect(edge.y1 - edge.sankeyWidth / 2).toBeGreaterThanOrEqual(edge.target.y0 - 1e-8)
      expect(edge.y1 + edge.sankeyWidth / 2).toBeLessThanOrEqual(edge.target.y1 + 1e-8)
    }

    frame(1000)
    expect(boxes(store)).toEqual(boxes(target))
    expect(store.sceneEdges.map((edge) => "pathD" in edge && edge.pathD))
      .toEqual(target.sceneEdges.map((edge) => "pathD" in edge && edge.pathD))
  })

  it("falls back to the center-origin intro when a layout cannot grow", () => {
    const { store } = build("treemap", intro({ kind: "grow" }))
    for (const node of store.nodes.values()) expect([node.x0, node.y0]).toEqual([300, 200])
  })

  it("scales treemap cells from nine tenths about their own centers, fading in", () => {
    const { store, frame, opacities } = build("treemap", intro({ kind: "scale" }))
    const target = settled("treemap")
    const cells = () => store.sceneNodes as NetworkRectNode[]
    const ends = target.sceneNodes as NetworkRectNode[]
    expect(cells().length).toBeGreaterThan(0)
    expect(cells()).toHaveLength(ends.length)
    cells().forEach((cell, i) => {
      expect(cell.w).toBeCloseTo(ends[i].w * 0.9)
      expect(cell.h).toBeCloseTo(ends[i].h * 0.9)
      expect(cell.x + cell.w / 2).toBeCloseTo(ends[i].x + ends[i].w / 2)
      expect(cell.y + cell.h / 2).toBeCloseTo(ends[i].y + ends[i].h / 2)
      // The settled cell is recorded so a fill pattern stays anchored to it.
      expect(cell).toMatchObject({ _targetX: ends[i].x, _targetY: ends[i].y, _targetW: ends[i].w, _targetH: ends[i].h })
    })
    expect(opacities().every((opacity) => opacity === 0)).toBe(true)

    frame(500)
    cells().forEach((cell, i) => {
      expect(cell.w).toBeCloseTo(ends[i].w * 0.95)
      expect(cell.style.opacity).toBeCloseTo((ends[i].style.opacity ?? 1) * 0.5)
    })

    frame(1000)
    expect(store.transition).toBeNull()
    expect(boxes(store)).toEqual(boxes(target))
    expect(opacities()).toEqual(target.sceneNodes.map((node) => node.style.opacity))
    expect(cells().every((cell) => !("_targetX" in cell))).toBe(true)
  })

  it("scales circle-pack circles by radius", () => {
    const { store } = build("circlepack", intro({ kind: "scale" }))
    const ends = settled("circlepack").sceneNodes as NetworkCircleNode[]
    const circles = store.sceneNodes as NetworkCircleNode[]
    expect(circles.length).toBeGreaterThan(0)
    circles.forEach((circle, i) => {
      expect(circle.r).toBeCloseTo(ends[i].r * 0.9)
      expect([circle.cx, circle.cy]).toEqual([ends[i].cx, ends[i].cy])
    })
  })

  it.each(["force", "chord"] as const)("fades a %s chart in, which had no intro before", (chartType) => {
    const { store, frame, opacities, edgeOpacities } = build(chartType, intro())
    const target = settled(chartType)
    expect(store.transition).toMatchObject({ intro: true })
    expect(store.sceneNodes.length).toBeGreaterThan(0)
    expect(opacities().every((opacity) => opacity === 0)).toBe(true)
    expect(edgeOpacities().every((opacity) => opacity === 0)).toBe(true)
    frame(500)
    expect(opacities()).toEqual(target.sceneNodes.map((node) => (node.style.opacity ?? 1) * 0.5))
    frame(1000)
    expect(store.transition).toBeNull()
    expect(opacities()).toEqual(target.sceneNodes.map((node) => node.style.opacity))
    expect(edgeOpacities()).toEqual(target.sceneEdges.map((edge) => edge.style.opacity))
  })

  it("a fade leaves layout positions exactly as laid out", () => {
    // Re-deriving a center from its box drifts by a rounding step, which is
    // enough to make server markup differ with and without `animate`. A
    // larger graph makes sure some coordinate would show it.
    const ring = Array.from({ length: 40 }, (_, i) => ({ id: `n${i}` }))
    const links = ring.map((node, i) => ({ source: node.id, target: ring[(i + 1) % ring.length].id, value: 1 }))
    const forceStore = (introAnimation: NetworkPipelineConfig["introAnimation"]) => {
      const store = new NetworkPipelineStore({
        chartType: "force", nodeIDAccessor: "id", sourceAccessor: "source", targetAccessor: "target",
        transition: { duration: 1000, easing: "linear" }, introAnimation, clock: () => 0
      })
      store.ingestBounded(ring, links, size)
      return store
    }
    const positions = (from: NetworkPipelineStore) => [...from.nodes.values()].map((node) => [node.x, node.y])
    const laidOut = positions(forceStore(false))
    const store = forceStore(intro())
    expect(store.transition).toMatchObject({ intro: true })
    expect(positions(store)).toEqual(laidOut)
    store.advanceTransition(500)
    expect(positions(store)).toEqual(laidOut)
    store.advanceTransition(1000)
    expect(store.transition).toBeNull()
    expect(positions(store)).toEqual(laidOut)
    store.replayIntro()
    store.cancelIntroAnimation()
    expect(positions(store)).toEqual(laidOut)
  })

  it("fades a settled layout in place when asked to", () => {
    const { store, opacities } = build("sankey", intro({ kind: "fade" }))
    expect(boxes(store)).toEqual(boxes(settled("sankey")))
    expect(opacities().every((opacity) => opacity === 0)).toBe(true)
  })

  it("staggers a scene intro in draw order by default", () => {
    const { frame, opacities } = build("treemap", intro({ kind: "fade", stagger: 0.5 }))
    frame(300)
    const values = opacities() as number[]
    expect(values[0]).toBeGreaterThan(values[values.length - 1])
    expect(values[values.length - 1]).toBe(0)
  })

  it("honors the intro's own duration and delay", () => {
    const { store, frame, opacities } = build("force", intro({ duration: 2000, delay: 500 }))
    expect(store.transition).toMatchObject({ startTime: 500, duration: 2000 })
    frame(400)
    expect(opacities().every((opacity) => opacity === 0)).toBe(true)
    expect(frame(2400)).toBe(true)
    expect(frame(2500)).toBe(false)
  })

  it("accepts the legacy `true` setting as the default intro", () => {
    const { store } = build("treemap", true)
    for (const node of store.nodes.values()) expect([node.x0, node.y0]).toEqual([300, 200])
  })

  it("runs no intro without the setting", () => {
    const { store, opacities } = build("force", false)
    expect(store.transition).toBeNull()
    expect(opacities().some((opacity) => opacity === 0)).toBe(false)
  })
})

describe("NetworkPipelineStore intro cancel and replay", () => {
  it("cancelling a scene intro restores the finished scene on the next build", () => {
    const { store, frame } = build("treemap", intro({ kind: "scale" }))
    frame(300)
    store.cancelIntroAnimation()
    store.buildScene(size)
    expect(store.transition).toBeNull()
    expect(boxes(store)).toEqual(boxes(settled("treemap")))
    expect(store.sceneNodes.map((node) => node.style.opacity))
      .toEqual(settled("treemap").sceneNodes.map((node) => node.style.opacity))
  })

  it("replays a layout intro from the settled positions without a relayout", () => {
    const { store, frame } = build("sankey", intro({ kind: "grow" }))
    frame(1000)
    const version = store.layoutVersion
    const end = [...store.nodes.values()].map((node) => [node.x0, node.x1, node.y0, node.y1])
    store.replayIntro()
    expect(store.layoutVersion).toBe(version)
    expect(store.transition).toMatchObject({ intro: true })
    for (const node of store.nodes.values()) expect(node.y1 - node.y0).toBe(0)
    for (const edge of store.edges.values()) expect(edge.sankeyWidth).toBe(0)
    frame(2000)
    expect([...store.nodes.values()].map((node) => [node.x0, node.x1, node.y0, node.y1])).toEqual(end)
  })

  it("replays a fade on a force graph without moving a node", () => {
    const { store, frame, opacities } = build("force", intro())
    frame(1000)
    const positions = [...store.nodes.values()].map((node) => [node.x, node.y])
    store.replayIntro()
    store.buildScene(size)
    expect(opacities().every((opacity) => opacity === 0)).toBe(true)
    frame(1500)
    expect([...store.nodes.values()].map((node) => [node.x, node.y])).toEqual(positions)
    frame(2000)
    expect(store.transition).toBeNull()
  })

  it("replays when the replay key changes, and not when it stays the same", () => {
    const { store, frame } = build("treemap", intro({ replayKey: 1 }))
    frame(1000)
    store.updateConfig({ introAnimation: intro({ replayKey: 1 }) })
    expect(store.transition).toBeNull()
    store.updateConfig({ nodeWidth: 12 })
    expect(store.transition).toBeNull()
    store.updateConfig({ introAnimation: intro({ replayKey: 2 }) })
    expect(store.transition).toMatchObject({ intro: true })
    for (const node of store.nodes.values()) expect([node.x0, node.y0]).toEqual([300, 200])
  })

  it("a replay mid-intro starts over from the beginning", () => {
    const { store, frame } = build("treemap", intro())
    frame(500)
    store.replayIntro()
    expect(store.transition).toMatchObject({ startTime: 500, intro: true })
    for (const node of store.nodes.values()) expect([node.x0, node.y0]).toEqual([300, 200])
  })

  it("is a no-op when the intro is off", () => {
    const { store } = build("treemap", false)
    const before = boxes(store)
    store.replayIntro()
    store.buildScene(size)
    expect(store.transition).toBeNull()
    expect(boxes(store)).toEqual(before)
  })

  it("re-arms the first layout's intro when replayed before any layout", () => {
    let time = 0
    const store = new NetworkPipelineStore({
      chartType: "treemap", nodeIDAccessor: "name", sourceAccessor: "source", targetAccessor: "target",
      transition: { duration: 1000 }, introAnimation: intro(), clock: () => time
    })
    store.replayIntro()
    expect(store.transition).toBeNull()
    time = 10
    store.ingestHierarchy(hierarchy, size)
    expect(store.transition).toMatchObject({ startTime: 10, intro: true })
  })
})
