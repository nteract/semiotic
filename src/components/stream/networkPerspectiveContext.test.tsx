import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as React from "react"
import * as ReactDOMServer from "react-dom/server"
import { NetworkPerspectiveLayer } from "./networkPerspectiveContext"
import { NetworkPerspectiveGround } from "./networkPerspectivePlacement"
import { buildNetworkPerspectiveFrame } from "./networkPerspective"
import { NetworkPerspectiveState } from "./networkPerspectiveState"
import { setupCanvasMock } from "../../test-utils/canvasMock"
import type { NetworkRectNode } from "./networkTypes"
import type { Style } from "./types"

const frame = buildNetworkPerspectiveFrame("isometric", [0.8, 0.4, -0.8, 0.4, 100, 20], 0.9)

describe("NetworkPerspectiveGround", () => {
  it("renders children untouched on a flat chart", () => {
    const html = ReactDOMServer.renderToStaticMarkup(
      <svg><NetworkPerspectiveGround><rect width={4} height={4} /></NetworkPerspectiveGround></svg>
    )
    expect(html).toBe('<svg><rect width="4" height="4"></rect></svg>')
  })

  it("maps children onto the projected ground, lifted by z", () => {
    const render = (z?: number) =>
      ReactDOMServer.renderToStaticMarkup(
        <svg>
          <NetworkPerspectiveLayer frame={frame}>
            <NetworkPerspectiveGround z={z}><rect width={4} height={4} /></NetworkPerspectiveGround>
          </NetworkPerspectiveLayer>
        </svg>
      )
    expect(render()).toContain('data-perspective="ground" transform="matrix(0.8 0.4 -0.8 0.4 100 20)"')
    // 10 layout px up is 9 screen px (lift 0.9).
    expect(render(10)).toContain('transform="matrix(0.8 0.4 -0.8 0.4 100 11)"')
    // A matching point projects to the same place the frame does.
    const [, y] = frame.project(0, 0, 10)
    expect(y).toBeCloseTo(11, 9)
  })
})

describe("NetworkPerspectiveGround on a mark", () => {
  const marked = {
    ...frame,
    bounds: { x: 0, y: 0, width: 300, height: 200 },
    topOf: (id: string) => (id === "a" ? 20 : undefined),
    occluders: (id: string) => (id === "a" ? "M10 10L40 10L40 40Z" : undefined)
  }
  const render = (mark: string, z?: number) =>
    ReactDOMServer.renderToStaticMarkup(
      <svg>
        <NetworkPerspectiveLayer frame={marked}>
          <NetworkPerspectiveGround mark={mark} z={z}><rect width={4} height={4} /></NetworkPerspectiveGround>
        </NetworkPerspectiveLayer>
      </svg>
    )

  it("lies on the mark's top and masks out the marks covering it", () => {
    const html = render("a")
    const lifted = 20 - 0.9 * 20
    expect(html).toContain(`transform="matrix(0.8 0.4 -0.8 0.4 100 ${lifted})"`)
    const id = /<mask id="([^"]+)"/.exec(html)?.[1]
    expect(id).toMatch(/^semiotic-mark-face-[\w-]+$/)
    expect(html).toContain('<rect x="0" y="0" width="300" height="200" fill="#fff"></rect>')
    expect(html).toContain('<path d="M10 10L40 10L40 40Z" fill="#000"></path>')
    expect(html).toContain(`<g mask="url(#${id})">`)
  })

  it("draws unmasked on an uncovered mark, and an explicit z wins over the mark's top", () => {
    const html = render("b", 5)
    expect(html).not.toContain("<mask")
    expect(html).toContain(`transform="matrix(0.8 0.4 -0.8 0.4 100 ${20 - 0.9 * 5})"`)
  })
})

describe("flat decoration warning", () => {
  it("warns once when a projected layout leaves decorations in plot space", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const state = new NetworkPerspectiveState()
    state.warnFlatDecorations({ backgrounds: null, overlays: [false, null] })
    expect(warn).not.toHaveBeenCalled()
    state.warnFlatDecorations({ backgrounds: "x", perspective: "ground" })
    state.warnFlatDecorations({ overlays: "x", perspective: "manual" })
    expect(warn).not.toHaveBeenCalled()
    state.warnFlatDecorations({ overlays: ["x"] })
    state.warnFlatDecorations({ backgrounds: "y" })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0][0])).toContain('perspective: "ground"')
    warn.mockRestore()
  })
})

describe("invisible pieces have no walls", () => {
  const faces = [{ pathD: "M0 0L10 0L10 4L0 4Z", shade: -0.2 }]
  let restoreCanvas: () => void
  beforeEach(() => { restoreCanvas = setupCanvasMock({ stubRaf: "noop" }) })
  afterEach(() => restoreCanvas())
  const rect = (fill: string, extra: Style = {}): NetworkRectNode => ({
    type: "rect" as const, x: 0, y: 0, w: 10, h: 10, pathD: "M0 0L10 0L10 10Z", faces,
    style: { fill, ...extra }, datum: { id: "piece" }, id: "piece"
  })

  it("SVG skips walls for transparent, none, zero-alpha and zero-opacity fills", async () => {
    const { networkSceneNodeToSVG } = await import("./SceneToSVG")
    const walls = (node: ReturnType<typeof rect>) =>
      (ReactDOMServer.renderToStaticMarkup(<svg>{networkSceneNodeToSVG(node, 0)}</svg>).match(/<path/g) ?? []).length - 1
    for (const fill of ["transparent", "none", "rgba(0,0,0,0)", "#0000", "#11223300"]) {
      expect(walls(rect(fill)), fill).toBe(0)
    }
    expect(walls(rect("#123456", { fillOpacity: 0 }))).toBe(0)
    expect(walls(rect("#123456", { opacity: 0 }))).toBe(0)
    expect(walls(rect("#123456"))).toBe(1)
    expect(walls(rect("rgba(0,0,0,0.5)"))).toBe(1)
  })

  it("canvas skips walls for invisible fills", async () => {
    const { paintPerspectiveFaces } = await import("./renderers/networkPerspectivePaint")
    const ctx = document.createElement("canvas").getContext("2d")!
    for (const fill of ["transparent", "none", "rgba(0, 0, 0, 0)"]) {
      paintPerspectiveFaces(ctx, { fill }, faces, "#007bff")
    }
    paintPerspectiveFaces(ctx, { fill: "#123456", fillOpacity: 0 }, faces, "#007bff")
    expect(ctx.fill).not.toHaveBeenCalled()
    paintPerspectiveFaces(ctx, { fill: "#123456" }, faces, "#007bff")
    expect(ctx.fill).toHaveBeenCalledTimes(1)
  })
})
