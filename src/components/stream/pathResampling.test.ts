import "../../test-utils/registerBuiltInXYPlugins"
import "../../test-utils/provideXYTransitionEngine"
import { describe, expect, it } from "vitest"
import { createMockCanvasContext } from "../../test-utils/canvasMock"
import { PipelineStore } from "./PipelineStore"
import { findAllNodesAtX, findNearestNode } from "./CanvasHitTester"
import { alignSeriesPaths } from "./pathResampling"
import { lineCanvasRenderer } from "./renderers/lineCanvasRenderer"
import { resolveCurveFactory } from "./renderers/canvasRenderHelpers"
import { sampleCurvePath } from "./sampleCurvePath"
import type { CurveType, LineSceneNode } from "./types"

const layout = { width: 400, height: 200 }
const oldRows = [{ x: 0, y: 1 }, { x: 4, y: 6 }, { x: 10, y: 3 }]
const newRows = [{ x: 0, y: 4 }, { x: 2, y: 1 }, { x: 7, y: 3 }, { x: 9, y: 5 }]

function makeStore(chartType: "line" | "area" | "stackedarea", curve: CurveType) {
  const store = new PipelineStore({
    chartType, runtimeMode: "bounded", xAccessor: "x", yAccessor: "y", groupAccessor: "g",
    windowSize: 50, windowMode: "sliding", arrowOfTime: "right", extentPadding: 0,
    xExtent: [0,10], yExtent: [0,14], curve, clock: () => 0,
    transition: { duration: 100, easing: "linear" }
  })
  function replace(rows: typeof oldRows) {
    const groups = chartType === "stackedarea" ? ["a", "b"] : ["a"]
    store.ingest({ inserts: groups.flatMap(g => rows.map(row => ({ ...row, g }))), bounded: true })
    store.computeScene(layout)
  }
  return { store, replace }
}

describe("unkeyed bounded paths", () => {
  it("takes the union of x positions, retaining corners and clamping outside the overlap", () => {
    const [[a],[b]] = alignSeriesPaths([[[0,0],[4,4]]], [[[1,3],[2,4],[3,3]]])
    expect(a).toEqual([[0,0],[1,1],[2,2],[3,3],[4,4]])
    expect(b).toEqual([[1,3],[1,3],[2,4],[3,3],[3,3]])
  })

  it("uses distance for a connected scatterplot that folds back", () => {
    const [[a],[b]] = alignSeriesPaths([[[0,0],[4,0],[1,0]]], [[[0,0],[0,7]]])
    expect(a).toEqual([[0,0],[4,0],[1,0]])
    expect(b).toEqual([[0,0],[0,4],[0,7]])
  })

  it.each(["linear","monotoneX","step"] as const)("preserves the drawn %s shape, paints the midpoint and restores the authored line", curve => {
    const { store, replace } = makeStore("line", curve)
    replace(oldRows)
    const line = () => store.scene.find((node): node is LineSceneNode => node.type === "line")!
    const original = sampleCurvePath(line().path, resolveCurveFactory(curve), 32)
    replace(newRows)
    const node = line()
    expect(store.activeTransition).toBeTruthy()
    expect(node._targetPath).toHaveLength(node.path.length)
    const start = node.path.map(p => [...p])
    for (const p of original) expect(start).toContainEqual(p)
    expect(node.curve).toBeUndefined()
    expect(store.advanceTransition(50)).toBe(true)
    expect(node.path).not.toEqual(start)
    expect(node.path).not.toEqual(node._targetPath)
    const ctx = createMockCanvasContext()
    lineCanvasRenderer(ctx as unknown as CanvasRenderingContext2D, [node], store.scales!, layout)
    expect(ctx.moveTo).toHaveBeenCalledWith(...node.path[0])
    expect(ctx.lineTo).toHaveBeenLastCalledWith(...node.path[node.path.length - 1])
    expect(store.advanceTransition(100)).toBe(false)
    const fresh = makeStore("line", curve)
    fresh.replace(newRows)
    const target = fresh.store.scene.find(n => n.type === "line") as LineSceneNode
    expect(node.path).toEqual(target.path)
    expect(node.curve).toBe(target.curve)
  })

  it.each(["line", "area", "stackedarea"] as const)("keeps %s hover on the source rows during interpolation", type => {
    const { store, replace } = makeStore(type, "monotoneX")
    replace(oldRows)
    replace(newRows)
    expect(store.advanceTransition(50)).toBe(true)
    for (const node of store.scene) {
      if (node.type !== "line" && node.type !== "area") continue
      const path = node.type === "line" ? node.path : node.topPath
      const [x, y] = path.find(([px]) => px > 280 && px < 290)!
      const row = node.datum![2]
      expect(row.x).toBe(7)
      expect(findNearestNode([node], x, y)?.datum).toBe(row)
      expect(findAllNodesAtX([node], x)[0]?.datum).toBe(row)
      const [hit] = findAllNodesAtX([node], x, 30, "sample", d => d.x)
      expect(hit.datum).toBe(row)
      expect(hit.sourceX).toBe(7)
      expect(hit.x).toBe(280)
      expect(hit.sampleValue).toBe(node.rawValues![2])
      if (node.type === "area") {
        expect(hit.y0).toBe(node.bottomPath.find(([px]) => px === 280)![1])
      }
    }
  })

  it.each(["area","stackedarea"] as const)("pairs both %s boundaries when shrinking, including on cancellation", type => {
    const { store, replace } = makeStore(type, "monotoneX")
    replace(newRows)
    replace(oldRows)
    expect(store.advanceTransition(50)).toBe(true)
    const layers = store.scene.filter(n => n.type === "area")
    expect(layers).toHaveLength(type === "area" ? 1 : 2)
    for (const layer of layers) {
      expect(layer.topPath.length).toBeGreaterThan(oldRows.length)
      expect(layer.topPath.map(p => p[0])).toEqual(layer.bottomPath.map(p => p[0]))
      expect(layer.topPath).not.toEqual(layer._targetTopPath)
    }
    store.cancelIntroAnimation()
    for (const layer of layers) {
      expect(layer.topPath).toHaveLength(oldRows.length)
      expect(layer.bottomPath).toHaveLength(oldRows.length)
      expect(layer.curve).toBe("monotoneX")
    }
  })
})
