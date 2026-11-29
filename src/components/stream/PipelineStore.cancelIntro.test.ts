import "../../test-utils/registerBuiltInXYPlugins"
import "../../test-utils/provideXYTransitionEngine"
import "../../test-utils/provideOrdinalTransitionEngine"
import "../../test-utils/provideNetworkIntroEngine"
/**
 * Phase 4 — `cancelIntroAnimation` regression for the three pipeline
 * stores. After a `computeScene` call that installs an intro animation
 * (transition configured + `_hasRenderedOnce` was false), calling
 * `cancelIntroAnimation` should leave the store in a state where the
 * next paint shows the scene's final positions directly with no
 * transition active.
 *
 * Stream Frames invoke this method when `useWasHydratingFromSSR` is
 * true on the SVG → canvas swap. Without it, the canvas re-animates
 * from blank after the server already painted the chart.
 */
import { describe, it, expect } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { PipelineStore, type PipelineConfig } from "./PipelineStore"
import { OrdinalPipelineStore } from "./OrdinalPipelineStore"
import { NetworkPipelineStore } from "./NetworkPipelineStore"
import type { OrdinalPipelineConfig } from "./ordinalTypes"
import { ordinalSceneNodeToSVG } from "./SceneToSVGOrdinal"

function makeXYConfig(overrides: Partial<PipelineConfig> = {}): PipelineConfig {
  return {
    chartType: "line",
    windowSize: 10,
    windowMode: "sliding",
    arrowOfTime: "right",
    extentPadding: 0.1,
    xAccessor: "x",
    yAccessor: "y",
    ...overrides,
  }
}

function makeOrdinalConfig(overrides: Partial<OrdinalPipelineConfig> = {}): OrdinalPipelineConfig {
  return {
    chartType: "bar",
    windowSize: 10,
    windowMode: "sliding",
    extentPadding: 0.1,
    projection: "vertical",
    oAccessor: "region",
    rAccessor: "value",
    ...overrides,
  }
}

describe("PipelineStore.cancelIntroAnimation", () => {
  it("clears prevPositionMap and activeTransition after intro is installed", () => {
    const store = new PipelineStore(makeXYConfig({
      chartType: "line",
      xAccessor: "x",
      yAccessor: "y",
      transition: { duration: 300, easing: "ease-out" },
      introAnimation: true,
    }))
    store.ingest({ inserts: [{ x: 0, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 3 }], bounded: true })
    store.computeScene({ width: 400, height: 200 })

    // Sanity: intro state was installed.
    expect(store.activeTransition).not.toBeNull()

    store.cancelIntroAnimation()

    // After cancel: no live transition. `advanceTransition` returns
    // false because `activeTransition` is null, which means the
    // canvas paint will read scene positions directly.
    expect(store.activeTransition).toBeNull()
    expect(store.advanceTransition(performance.now())).toBe(false)
  })

  it("clears the per-node _introClipFraction on line scenes (paint regression)", () => {
    // Regression: line / area canvas renderers read `_introClipFraction`
    // off the scene node directly. `synthesizeIntroPositions` sets it
    // to 0 (= clip from left → entire line invisible) at intro start.
    // If `cancelIntroAnimation` only clears prev maps + activeTransition
    // but leaves `_introClipFraction = 0` on nodes, the first canvas
    // paint after SSR hydration draws a fully-clipped (blank) line.
    const store = new PipelineStore(makeXYConfig({
      chartType: "line",
      xAccessor: "x",
      yAccessor: "y",
      transition: { duration: 300, easing: "ease-out" },
      introAnimation: true,
    }))
    store.ingest({ inserts: [{ x: 0, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 3 }], bounded: true })
    store.computeScene({ width: 400, height: 200 })

    // Sanity: intro installed → at least one line node has clipFrac=0.
    const lineNodesBefore = store.scene.filter((n) => n.type === "line") as Array<{ _introClipFraction?: number }>
    expect(lineNodesBefore.length).toBeGreaterThan(0)
    expect(lineNodesBefore.some((n) => n._introClipFraction === 0)).toBe(true)

    store.cancelIntroAnimation()

    // After cancel: every line node's clipFrac must be undefined.
    // `undefined` is the renderer's "no clip" sentinel — anything else
    // (including 1 explicitly) would be a partial clip.
    const lineNodesAfter = store.scene.filter((n) => n.type === "line") as Array<{ _introClipFraction?: number }>
    for (const n of lineNodesAfter) {
      expect(n._introClipFraction).toBeUndefined()
    }
  })

  it("still installs intro clip when pointIdAccessor keys an unchanged path", () => {
    const store = new PipelineStore(makeXYConfig({
      chartType: "line",
      xAccessor: "x",
      yAccessor: "y",
      pointIdAccessor: "id",
      transition: { duration: 300, easing: "ease-out" },
      introAnimation: true,
    }))
    store.ingest({
      inserts: [{ id: "a", x: 0, y: 1 }, { id: "b", x: 1, y: 2 }, { id: "c", x: 2, y: 3 }],
      bounded: true,
    })
    store.computeScene({ width: 400, height: 200 })
    expect(store.activeTransition).not.toBeNull()
    const line = store.scene.find((n) => n.type === "line")
    expect(line && line.type === "line" ? line._introClipFraction : undefined).toBe(0)
  })

  it("is idempotent — calling twice is a no-op", () => {
    const store = new PipelineStore(makeXYConfig({
      chartType: "line",
      xAccessor: "x",
      yAccessor: "y",
      transition: { duration: 300, easing: "ease-out" },
      introAnimation: true,
    }))
    store.ingest({ inserts: [{ x: 0, y: 1 }, { x: 1, y: 2 }], bounded: true })
    store.computeScene({ width: 400, height: 200 })

    store.cancelIntroAnimation()
    store.cancelIntroAnimation() // should not throw or change state
    expect(store.activeTransition).toBeNull()
  })

  it("snaps scatter points to final r + fillOpacity alpha when cancelled mid-intro", () => {
    const store = new PipelineStore(makeXYConfig({
      chartType: "scatter",
      xAccessor: "x",
      yAccessor: "y",
      transition: { duration: 600, easing: "linear" },
      introAnimation: true,
      pointStyle: () => ({ fill: "#ec4899", fillOpacity: 0.7, r: 8 }),
    }))
    store.ingest({ inserts: [{ x: 1, y: 2 }, { x: 3, y: 4 }], bounded: true })
    store.computeScene({ width: 200, height: 150 })
    expect(store.activeTransition).not.toBeNull()

    const start = store.activeTransition!.startTime
    store.advanceTransition(start + 200)
    // Mid-intro: radius still growing, opacity partial
    const midPoint = store.scene.find(n => n.type === "point") as {
      r: number
      style: { opacity?: number; fillOpacity?: number }
      _targetR?: number
    }
    expect(midPoint.r).toBeLessThan(8)
    expect(midPoint.style.opacity!).toBeLessThan(0.7)

    store.cancelIntroAnimation()
    expect(store.activeTransition).toBeNull()
    for (const node of store.scene) {
      if (node.type !== "point") continue
      expect(node.r).toBe(8)
      expect(node._targetR).toBeUndefined()
      expect(node._targetOpacity).toBeUndefined()
      expect((node.style.opacity ?? 1) * (node.style.fillOpacity ?? 1)).toBeCloseTo(0.7, 5)
    }
  })
})

describe("OrdinalPipelineStore.cancelIntroAnimation", () => {
  it.each([
    ["bar", "cancel"], ["bar", "complete"],
    ["point", "cancel"], ["point", "complete"],
    ["pie", "cancel"], ["pie", "complete"]
  ] as const)("renders the unanimated %s result after %s", (chartType, finish) => {
    const config = makeOrdinalConfig({
      chartType,
      projection: chartType === "pie" ? "radial" : "vertical",
      pieceStyle: () => ({ fill: "#ec4899", opacity: 0.7 })
    })
    const rows = [{ region: "AMER", value: 10 }, { region: "EMEA", value: 20 }]
    const entering = { region: "APAC", value: 30 }
    const initialRows = finish === "cancel" ? [...rows, entering] : rows
    const size = { width: 400, height: 200 }
    const svg = (store: OrdinalPipelineStore) => renderToStaticMarkup(createElement(
      "svg", null, store.scene.map((node, i) => ordinalSceneNodeToSVG(node, i, "settled"))
    ))
    const expected = new OrdinalPipelineStore(config)
    expected.ingest({ inserts: initialRows, bounded: true })
    expected.computeScene(size)
    if (finish === "complete") {
      expected.ingest({ inserts: [entering], bounded: false })
      expected.computeScene(size)
    }
    const expectedSVG = svg(expected)
    expect(expectedSVG).toMatch(/<(rect|circle|path)\b/)

    const store = new OrdinalPipelineStore({
      ...config, transition: { duration: 300, easing: "linear" }, introAnimation: true
    })
    store.ingest({ inserts: initialRows, bounded: true })
    store.computeScene(size)
    if (finish === "complete") {
      store.advanceTransition(store.activeTransition!.startTime + 301)
      store.ingest({ inserts: [entering], bounded: false })
      store.computeScene(size)
    }
    const start = store.activeTransition!.startTime
    store.advanceTransition(start + 150)
    expect(svg(store)).not.toBe(expectedSVG)
    if (finish === "cancel") store.cancelIntroAnimation()
    else store.advanceTransition(start + 301)
    expect(store.activeTransition).toBeNull()
    expect(svg(store)).toBe(expectedSVG)
  })

  it("clears intro state after computeScene installed it", () => {
    const store = new OrdinalPipelineStore(makeOrdinalConfig({
      chartType: "bar",
      oAccessor: "region",
      rAccessor: "value",
      transition: { duration: 300, easing: "ease-out" },
      introAnimation: true,
    }))
    store.ingest({
      inserts: [
        { region: "AMER", value: 10 },
        { region: "EMEA", value: 20 },
        { region: "APAC", value: 30 },
      ],
      bounded: true,
    })
    store.computeScene({ width: 400, height: 200 })

    expect(store.activeTransition).not.toBeNull()

    store.cancelIntroAnimation()
    expect(store.activeTransition).toBeNull()
  })
})

describe("NetworkPipelineStore.cancelIntroAnimation", () => {
  it("clears the layout transition + per-node intro positions", () => {
    const store = new NetworkPipelineStore({
      chartType: "treemap",
      nodeIDAccessor: "id",
      sourceAccessor: "source",
      targetAccessor: "target",
      transition: { duration: 300, easing: "ease-out" },
      introAnimation: true,
    })
    const hierarchy = {
      name: "root",
      children: [
        { name: "a", value: 5 },
        { name: "b", value: 10 },
      ],
    }
    store.ingestHierarchy(hierarchy, [400, 300])
    store.buildScene([400, 300])

    // Treemap is in the deterministic-layout list, so intro is set up.
    expect(store.transition).not.toBeNull()

    store.cancelIntroAnimation()
    expect(store.transition).toBeNull()

    // Per-node intro positions are wiped so the canvas paint reads
    // the live positions directly (no center-origin interpolation).
    for (const node of (store as unknown as { nodes: Map<string, { _prevX0?: number }> }).nodes.values()) {
      expect(node._prevX0).toBeUndefined()
    }
  })
})
