import "../../test-utils/provideOrdinalTransitionEngine"
import { describe, expect, it } from "vitest"
import { OrdinalPipelineStore } from "./OrdinalPipelineStore"
import type { OrdinalPipelineConfig, OrdinalSceneNode, WedgeSceneNode } from "./ordinalTypes"
import type { ResolvedIntro } from "./pipelineTransitionUtils"
import type { Datum } from "../charts/shared/datumTypes"
import type { RectSceneNode, Style } from "./types"

const layout = { width: 400, height: 200 }
const intro = (overrides: Partial<ResolvedIntro> = {}): ResolvedIntro => ({
  kind: "auto", stagger: 0, delay: 0, ...overrides
})
const bars = [
  { category: "A", value: 10 },
  { category: "B", value: 30 },
  { category: "C", value: 20 }
]

/** A store on a controllable clock, with its first scene built. */
function build(
  introAnimation: OrdinalPipelineConfig["introAnimation"],
  overrides: Partial<OrdinalPipelineConfig> = {},
  rows: Datum[] = bars
) {
  let time = 0
  const store = new OrdinalPipelineStore({
    chartType: "bar",
    windowSize: 500,
    windowMode: "sliding",
    extentPadding: 0,
    projection: "vertical",
    categoryAccessor: "category",
    valueAccessor: "value",
    oSort: false,
    transition: { duration: 1000, easing: "linear" },
    introAnimation,
    clock: () => time,
    ...overrides
  })
  store.ingest({ inserts: rows, bounded: true })
  store.computeScene(layout)
  return {
    store,
    advance: (to: number) => {
      time = to
      return store.advanceTransition(to)
    },
    rects: () => store.scene.filter((node): node is RectSceneNode => node.type === "rect"),
    opacities: () => store.scene.map((node) => node.style.opacity)
  }
}

/** The same chart with no animation: the state every intro must end in. */
const settled = (overrides: Partial<OrdinalPipelineConfig> = {}, rows: Datum[] = bars) =>
  build(false, { transition: undefined, ...overrides }, rows).store.scene
const geometry = (scene: OrdinalSceneNode[]) =>
  scene.map((node) => (node.type === "rect" ? [node.x, node.y, node.w, node.h] : null))

describe("OrdinalPipelineStore intro kinds", () => {
  it("skips a zero-duration intro with a positive update duration", () => {
    const { store, rects } = build(intro({ kind: "grow", duration: 0 }))
    expect(rects().every(rect => rect.h > 0)).toBe(true)
    expect(store.activeTransition).toBeNull()
  })

  it("keeps an overshooting grow intro drawable and lands at the settled geometry", () => {
    const easing = (t: number) => t + Math.sin(2 * Math.PI * t) * -0.75
    const { store, rects, advance } = build(intro(), { transition: { duration: 1000, easing } })
    advance(250)
    expect(rects().map(rect => rect.h)).toEqual([0, 0, 0])
    advance(750)
    expect(rects()[0].h).toBeGreaterThan((settled()[0] as RectSceneNode).h)
    advance(1000)
    expect(geometry(store.scene)).toEqual(geometry(settled()))
  })

  it("grows bars from the value baseline by default, keeping their opacity", () => {
    const { store, rects, advance } = build(intro())
    const baseline = store.scales!.r(0)
    for (const rect of rects()) {
      expect(rect.h).toBe(0)
      expect(rect.y).toBe(baseline)
      expect(rect.style.opacity ?? 1).toBe(1)
    }
    advance(1000)
    expect(geometry(store.scene)).toEqual(geometry(settled()))
    expect(store.activeTransition).toBeNull()
  })

  it("accepts the legacy `true` setting as the default intro", () => {
    expect(build(true).rects().map((rect) => rect.h)).toEqual([0, 0, 0])
  })

  it("fade keeps the geometry and starts transparent", () => {
    const { store, opacities, advance } = build(intro({ kind: "fade" }))
    expect(geometry(store.scene)).toEqual(geometry(settled()))
    expect(opacities()).toEqual([0, 0, 0])
    advance(500)
    expect(opacities()).toEqual([0.5, 0.5, 0.5])
    advance(1000)
    expect(opacities()).toEqual([1, 1, 1])
  })

  it("scale starts each bar at nine tenths about its own center, transparent", () => {
    const { rects, opacities, advance, store } = build(intro({ kind: "scale" }))
    const target = settled().filter((node): node is RectSceneNode => node.type === "rect")
    rects().forEach((rect, i) => {
      expect(rect.w).toBeCloseTo(target[i].w * 0.9)
      expect(rect.h).toBeCloseTo(target[i].h * 0.9)
      expect(rect.x + rect.w / 2).toBeCloseTo(target[i].x + target[i].w / 2)
      expect(rect.y + rect.h / 2).toBeCloseTo(target[i].y + target[i].h / 2)
    })
    expect(opacities()).toEqual([0, 0, 0])
    advance(1000)
    expect(geometry(store.scene)).toEqual(geometry(settled()))
  })

  it("grows funnel bars from the plot's center axis", () => {
    const steps = [
      { category: "Visit", value: 100 },
      { category: "Cart", value: 60 },
      { category: "Buy", value: 20 }
    ]
    const funnel = { chartType: "funnel" as const, projection: "horizontal" as const }
    const { rects, advance, store } = build(intro(), funnel, steps)
    expect(rects()).toHaveLength(3)
    for (const rect of rects()) {
      expect(rect.x).toBe(layout.width / 2)
      expect(rect.w).toBe(0)
    }
    advance(500)
    // Halfway, every bar is still centered on the axis.
    for (const rect of rects()) expect(rect.x + rect.w / 2).toBeCloseTo(layout.width / 2)
    advance(1000)
    expect(geometry(store.scene)).toEqual(geometry(settled(funnel, steps)))
  })

  it("grows timeline ranges from their own start, not from zero", () => {
    const ranges = [
      { category: "A", start: 20, end: 60 },
      { category: "B", start: 50, end: 90 }
    ]
    const timeline = {
      chartType: "timeline" as const,
      projection: "horizontal" as const,
      valueAccessor: ((d: Datum) => [d.start, d.end]) as unknown as OrdinalPipelineConfig["valueAccessor"]
    }
    const { rects } = build(intro(), timeline, ranges)
    const target = settled(timeline, ranges).filter((node): node is RectSceneNode => node.type === "rect")
    expect(rects()).toHaveLength(2)
    rects().forEach((rect, i) => {
      expect(rect.x).toBe(target[i].x)
      expect(rect.w).toBe(0)
    })
    // The second range starts mid-axis: it does not grow from the axis origin.
    expect(rects()[1].x).toBeGreaterThan(0)
  })

  it("sweeps a pie open even when asked for a reveal", () => {
    const { store } = build(intro({ kind: "reveal" }), { chartType: "pie", projection: "radial" })
    const wedges = store.scene.filter((node): node is WedgeSceneNode => node.type === "wedge")
    expect(wedges).toHaveLength(3)
    for (const wedge of wedges) expect(wedge.endAngle).toBe(wedge.startAngle)
    expect(store.introReveal).toBeNull()
  })

  it("fades a pie in place for `fade`", () => {
    const pie = { chartType: "pie" as const, projection: "radial" as const }
    const { store } = build(intro({ kind: "fade" }), pie)
    const target = settled(pie).filter((node): node is WedgeSceneNode => node.type === "wedge")
    const wedges = store.scene.filter((node): node is WedgeSceneNode => node.type === "wedge")
    wedges.forEach((wedge, i) => {
      expect(wedge.startAngle).toBe(target[i].startAngle)
      expect(wedge.endAngle).toBe(target[i].endAngle)
      expect(wedge.style.opacity).toBe(0)
    })
  })
})

describe("OrdinalPipelineStore intro fades for marks without identity", () => {
  const samples = ["A", "B"].flatMap((category, c) =>
    [1, 2, 3, 4, 5, 6, 7, 8].map((value) => ({ category, value: value * (c + 1) }))
  )

  it.each(["boxplot", "violin"] as const)("fades %s marks in and hands back their own style", (chartType) => {
    const authored = settled({ chartType }, samples).map((node) => node.style)
    const { store, advance, opacities } = build(intro(), { chartType }, samples)
    expect(store.scene.every((node) => node.type === chartType)).toBe(true)
    expect(opacities()).toEqual([0, 0])
    advance(500)
    expect(opacities()).toEqual(authored.map((style) => (style.opacity ?? 1) * 0.5))
    advance(1000)
    expect(store.activeTransition).toBeNull()
    expect(store.scene.map((node) => node.style)).toEqual(authored)
  })

  it("fades funnel connectors and restores their opacity", () => {
    const steps = [
      { category: "Visit", value: 100 },
      { category: "Cart", value: 60 }
    ]
    const funnel = { chartType: "funnel" as const, projection: "horizontal" as const }
    const { store, advance } = build(intro(), funnel, steps)
    const trapezoid = () => store.scene.find((node) => node.type === "trapezoid")!
    const authored = settled(funnel, steps).find((node) => node.type === "trapezoid")!.style.opacity!
    expect(authored).toBeGreaterThan(0)
    expect(trapezoid().style.opacity).toBe(0)
    advance(500)
    expect(trapezoid().style.opacity).toBeCloseTo(authored / 2)
    advance(1000)
    expect(trapezoid().style.opacity).toBe(authored)
  })

  it("keeps a connector's default stroke strength: no opacity is written once the intro ends", () => {
    const rows = [
      { category: "A", value: 1, series: "s" },
      { category: "B", value: 3, series: "s" }
    ]
    // A style with no `opacity`: the renderer paints its stroke at half strength.
    const connectorStyle: Style = { stroke: "#333", strokeWidth: 2 }
    const config = { chartType: "point" as const, connectorAccessor: "series", connectorStyle }
    const { store, advance } = build(intro(), config, rows)
    const connector = () => store.scene.find((node) => node.type === "connector")!
    expect(connector().style.opacity).toBe(0)
    advance(500)
    // Mid-fade the stroke is at half of its half-strength default.
    expect(connector().style.opacity! * connector().style.strokeOpacity!).toBeCloseTo(0.25)
    advance(1000)
    expect(connector().style).toBe(connectorStyle)
    expect(connector().style.opacity).toBeUndefined()
  })

  it("cancelling mid-intro restores faded marks at once", () => {
    const { store, advance } = build(intro(), { chartType: "boxplot" }, samples)
    const authored = settled({ chartType: "boxplot" }, samples).map((node) => node.style)
    advance(300)
    store.cancelIntroAnimation()
    expect(store.activeTransition).toBeNull()
    expect(store.scene.map((node) => node.style)).toEqual(authored)
  })

  it("a later data change does not animate marks that only fade in", () => {
    const { store, advance } = build(intro(), { chartType: "boxplot" }, samples)
    advance(1000)
    store.ingest({ inserts: [...samples, { category: "C", value: 4 }, { category: "C", value: 9 }], bounded: true })
    store.computeScene(layout)
    expect(store.activeTransition).toBeNull()
    expect(store.scene).toHaveLength(3)
  })
})

describe("OrdinalPipelineStore intro timing", () => {
  it("staggers vertical bars left to right", () => {
    const { rects, advance } = build(intro({ stagger: 0.5 }))
    advance(300)
    const [first, middle, last] = rects().map((rect) => rect.h / (rect._targetH ?? rect.h))
    expect(first).toBeGreaterThan(middle)
    expect(middle).toBeGreaterThan(last)
    expect(last).toBe(0)
  })

  it("staggers horizontal bars top to bottom", () => {
    const { rects, advance } = build(intro({ stagger: 0.5 }), { projection: "horizontal" })
    advance(300)
    const byRow = [...rects()].sort((a, b) => a.y - b.y).map((rect) => rect.w / (rect._targetW ?? rect.w))
    expect(byRow[0]).toBeGreaterThan(byRow[1])
    expect(byRow[1]).toBeGreaterThan(byRow[2])
  })

  it("moves the segments of one stacked column together", () => {
    const stacked = bars.flatMap((row) => [
      { ...row, part: "x" },
      { ...row, part: "y" }
    ])
    const { rects, advance } = build(intro({ stagger: 0.5 }), { stackBy: "part" }, stacked)
    advance(300)
    const progress = new Map<number, number[]>()
    for (const rect of rects()) {
      const share = rect.h / (rect._targetH ?? rect.h)
      progress.set(rect.x, [...(progress.get(rect.x) ?? []), share])
    }
    expect(progress.size).toBe(3)
    for (const shares of progress.values()) {
      expect(shares).toHaveLength(2)
      expect(shares[0]).toBeCloseTo(shares[1])
    }
  })

  it("fans wedges open in draw order", () => {
    const { store, advance } = build(intro({ stagger: 0.6 }), { chartType: "pie", projection: "radial" })
    advance(350)
    const shares = store.scene
      .filter((node): node is WedgeSceneNode => node.type === "wedge")
      .map((wedge) => (wedge.endAngle - wedge.startAngle) / (wedge._targetEndAngle! - wedge._targetStartAngle!))
    expect(shares[0]).toBeGreaterThan(shares[1])
    expect(shares[1]).toBeGreaterThan(shares[2])
  })

  it("honors the intro's own duration and delay", () => {
    const { rects, advance, store } = build(intro({ duration: 2000, delay: 500 }))
    expect(store.activeTransition).toMatchObject({ startTime: 500, duration: 2000, intro: true })
    advance(400)
    expect(rects().map((rect) => rect.h)).toEqual([0, 0, 0])
    advance(1500)
    const target = settled().filter((node): node is RectSceneNode => node.type === "rect")
    rects().forEach((rect, i) => expect(rect.h).toBeCloseTo(target[i].h / 2))
    advance(2500)
    expect(store.activeTransition).toBeNull()
  })

  it("lands on the final state at once when the duration is zero", () => {
    const { store } = build(intro({ stagger: 0.4 }), { transition: { duration: 0 } })
    expect(store.activeTransition).toBeNull()
    expect(geometry(store.scene)).toEqual(geometry(settled()))
    expect(store.scene.map((node) => node.style.opacity ?? 1)).toEqual([1, 1, 1])
  })

  it("exposes a reveal fraction that runs 0 to 1 and clears, with marks at their final state", () => {
    const { store, advance } = build(intro({ kind: "reveal" }))
    expect(geometry(store.scene)).toEqual(geometry(settled()))
    expect(store.introReveal).toBe(0)
    advance(250)
    expect(store.introReveal).toBeCloseTo(0.25)
    advance(1000)
    expect(store.introReveal).toBeNull()
    expect(store.activeTransition).toBeNull()
  })

  it("cancelling a reveal clears the clip at once", () => {
    const { store } = build(intro({ kind: "reveal" }))
    store.cancelIntroAnimation()
    expect(store.introReveal).toBeNull()
    expect(store.activeTransition).toBeNull()
  })
})

describe("OrdinalPipelineStore intro replay", () => {
  it("replayIntro re-arms the intro with the data kept", () => {
    const { store, advance, rects } = build(intro())
    advance(1000)
    expect(rects().every((rect) => rect.h > 0)).toBe(true)
    store.replayIntro()
    store.computeScene(layout)
    expect(store.getData()).toHaveLength(3)
    expect(rects().map((rect) => rect.h)).toEqual([0, 0, 0])
    expect(store.activeTransition).not.toBeNull()
  })

  it("replays when the replay key changes, and not when it stays the same", () => {
    const { store, advance, rects } = build(intro({ replayKey: 1 }))
    advance(1000)
    store.updateConfig({ introAnimation: intro({ replayKey: 1 }) })
    store.computeScene(layout)
    expect(rects().every((rect) => rect.h > 0)).toBe(true)

    store.updateConfig({ introAnimation: intro({ replayKey: 2 }) })
    store.computeScene(layout)
    expect(rects().map((rect) => rect.h)).toEqual([0, 0, 0])
  })

  it("does not replay when an unrelated config patch omits the intro", () => {
    const { store, advance, rects } = build(intro({ replayKey: 1 }))
    advance(1000)
    store.updateConfig({ barPadding: 20 })
    store.computeScene(layout)
    expect(rects().every((rect) => rect.h > 0)).toBe(true)
  })

  it("a replay mid-intro starts over from the beginning", () => {
    const { store, advance, rects } = build(intro({ replayKey: "a" }))
    advance(500)
    expect(rects().every((rect) => rect.h > 0)).toBe(true)
    store.updateConfig({ introAnimation: intro({ replayKey: "b" }) })
    store.computeScene(layout)
    expect(rects().map((rect) => rect.h)).toEqual([0, 0, 0])
  })

  it("is a no-op when the intro is off", () => {
    const { store, rects } = build(false)
    store.replayIntro()
    store.computeScene(layout)
    expect(rects().every((rect) => rect.h > 0)).toBe(true)
    expect(store.activeTransition).toBeNull()
  })
})
