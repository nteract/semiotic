import * as React from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { act, render } from "@testing-library/react"
import StreamNetworkFrame from "./StreamNetworkFrame"
import { setupCanvasMock } from "../../test-utils/canvasMock"
import type { NetworkCustomLayout } from "./networkCustomLayout"
import { registerNetworkPerspective } from "./networkPerspectiveRuntime"
import { getNetworkPerspectiveExtras, preloadNetworkPerspectiveExtras } from "./networkPerspectiveLoader"

// The extras chunk arrives only when the test lets it.
const extrasGate = vi.hoisted(() => {
  let release = () => {}
  const opened = new Promise<void>((resolve) => {
    release = resolve
  })
  return { opened, release: () => release() }
})
vi.mock("./networkPerspectiveExtras", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./networkPerspectiveExtras")>()
  await extrasGate.opened
  return actual
})

const NO_MARGIN = { top: 0, right: 0, bottom: 0, left: 0 }
const nodes = [{ id: "a" }, { id: "b" }]
const noEdges: never[] = []
const layout: NetworkCustomLayout = (ctx) => ({
  sceneNodes: ctx.nodes.map((node, i) => ({
    type: "rect" as const,
    x: 40 + i * 160,
    y: 60,
    w: 80,
    h: 40,
    style: { fill: "#4e79a7" },
    datum: node,
    id: String(node.id)
  })),
  sceneEdges: [],
  labels: [{ x: 80, y: 80, text: "block a", anchorPoint: [80, 80] }],
  perspective: "manual",
  overlays: <g data-testid="face-overlay" />
})

let restoreCanvas: (() => void) | null = null
beforeEach(() => {
  vi.useFakeTimers()
  restoreCanvas = setupCanvasMock({ stubRaf: false })
  registerNetworkPerspective()
})
afterEach(() => {
  restoreCanvas?.()
  restoreCanvas = null
  vi.useRealTimers()
})

it("holds the first paint and the decorations until extrusion loads, then paints the blocks standing", async () => {
  const { container, queryByTestId } = render(
    <StreamNetworkFrame
      chartType="force"
      customNetworkLayout={layout}
      nodes={nodes}
      edges={noEdges}
      size={[400, 300]}
      margin={NO_MARGIN}
      animate={false}
      perspective={{ type: "isometric", marks: "extrude", extrude: 30 }}
    />
  )
  await act(async () => vi.advanceTimersToNextFrame())
  await act(async () => vi.advanceTimersToNextFrame())
  const context = container.querySelector("canvas")!.getContext("2d") as unknown as { fill: { mock: { calls: unknown[] } } }
  expect(getNetworkPerspectiveExtras()).toBeNull()
  expect(context.fill.mock.calls).toHaveLength(0)
  expect(queryByTestId("face-overlay")).toBeNull()
  expect(container.textContent).not.toContain("block a")

  await act(async () => {
    extrasGate.release()
    await preloadNetworkPerspectiveExtras()
  })
  await act(async () => vi.advanceTimersToNextFrame())
  expect(context.fill.mock.calls.length).toBeGreaterThan(0)
  expect(queryByTestId("face-overlay")).not.toBeNull()
  expect(container.textContent).toContain("block a")
})
