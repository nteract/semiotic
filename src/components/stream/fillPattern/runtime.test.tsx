import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { createMockCanvasContext, type CanvasContextMock } from "../../../test-utils/canvasMock"

type MockContext = CanvasContextMock & CanvasRenderingContext2D
const calls = (ctx: MockContext, method: string) =>
  (ctx[method as keyof MockContext] as unknown as ReturnType<typeof vi.fn>).mock.calls

const bar = () => ({
  type: "rect" as const,
  x: 0,
  y: 0,
  w: 40,
  h: 20,
  style: { fill: "#3366ff", stroke: "#3366ff", fillPattern: { cell: "dot" as const, pitch: 4, size: 3 } },
  datum: { id: 1 }
})

/** A fresh module graph, so each test starts with the engine not yet loaded. */
async function freshModules() {
  vi.resetModules()
  const runtime = await import("./runtime")
  const backend = await import("../renderBackend")
  return { runtime, backend }
}

describe("the fill-pattern engine loads on first use", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("is not loaded until a chart asks for a pattern", async () => {
    const { runtime, backend } = await freshModules()
    const paintBuiltIn = vi.fn()
    const solid = { ...bar(), style: { fill: "#3366ff" } }
    backend.paintSceneWithBackend({
      context: createMockCanvasContext() as MockContext,
      nodes: [solid],
      renderMode: undefined,
      pixelRatio: 1,
      paintBuiltIn
    })
    expect(paintBuiltIn).toHaveBeenCalledWith([solid])
    // Nothing subscribed and nothing loading: an unsubscribe is all we get.
    const listener = vi.fn()
    runtime.subscribeToFillPatternEngine(listener)()
    expect(listener).not.toHaveBeenCalled()
  })

  it("draws an outline while loading, then cells once the engine is ready", async () => {
    const { runtime, backend } = await freshModules()
    const ready = vi.fn()
    runtime.subscribeToFillPatternEngine(ready)

    const node = bar()
    const paint = () => {
      const ctx = createMockCanvasContext() as MockContext
      const fills: unknown[] = []
      backend.paintSceneWithBackend({
        context: ctx,
        nodes: [node],
        renderMode: undefined,
        pixelRatio: 1,
        paintBuiltIn: (nodes) => fills.push(...nodes.map((n) => n.style.fill))
      })
      return { fills, cells: calls(ctx, "arc").length }
    }

    // First paint: the engine is not here yet. No solid stand-in, no cells.
    expect(paint()).toEqual({ fills: ["none"], cells: 0 })
    expect(node.style.fill).toBe("#3366ff")
    expect(ready).not.toHaveBeenCalled()

    // The paint above started the load; a frame repaints when told it landed.
    await runtime.preloadFillPatterns()
    expect(ready).toHaveBeenCalledTimes(1)
    const repaint = paint()
    expect(repaint.fills).toEqual(["none"])
    expect(repaint.cells).toBeGreaterThan(0)
  })

  it("leaves marks with no interior on their normal paint while loading", async () => {
    const { backend } = await freshModules()
    const line = {
      type: "line" as const,
      path: [[0, 0], [1, 1]],
      style: { stroke: "red", fillPattern: "grid" as const },
      datum: []
    }
    const paintBuiltIn = vi.fn()
    backend.paintSceneWithBackend({
      context: createMockCanvasContext() as MockContext,
      nodes: [line],
      renderMode: undefined,
      pixelRatio: 1,
      paintBuiltIn
    })
    expect(paintBuiltIn).toHaveBeenCalledWith([line])
  })

  it("serializes an outline before the engine loads and cells after", async () => {
    const { runtime, backend } = await freshModules()
    const node = bar()
    const markup = () =>
      renderToStaticMarkup(
        <svg>
          {backend.renderSceneWithBackend({
            node,
            index: 0,
            renderMode: undefined,
            fallback: (n) => <rect key="r" width={n.w} height={n.h} fill={String(n.style.fill)} />
          })}
        </svg>
      )
    expect(markup()).toBe('<svg><rect width="40" height="20" fill="none"></rect></svg>')
    await runtime.preloadFillPatterns()
    expect(markup()).toContain("data-semiotic-fill-pattern")
  })

  it("preloads once and resolves immediately afterwards", async () => {
    const { runtime } = await freshModules()
    const first = runtime.preloadFillPatterns()
    expect(runtime.preloadFillPatterns()).toBe(first)
    await first
    expect(runtime.fillPatternEngineOrLoad()).not.toBeNull()
    await expect(runtime.preloadFillPatterns()).resolves.toBeUndefined()
  })
})
