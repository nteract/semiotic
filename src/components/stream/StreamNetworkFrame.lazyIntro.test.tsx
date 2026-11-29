import React from "react"
import { renderToString } from "react-dom/server"
import { act, cleanup, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { setupCanvasMock, type CanvasContextMock } from "../../test-utils/canvasMock"
import { createFrameScheduler } from "./test-utils/frameScheduler"
import { registerBuiltInNetworkLayouts } from "./layouts/registerBuiltIn"
import { networkIntros } from "./networkIntroEngine"
import { networkIntroEngine } from "./networkIntro"
import { NetworkPipelineStore } from "./NetworkPipelineStore"
import StreamNetworkFrame from "./StreamNetworkFrame"
import type { StreamNetworkFrameHandle } from "./networkTypes"

registerBuiltInNetworkLayouts()

vi.mock("./networkIntroEngine", () => {
  const get = vi.fn()
  return {
    getNetworkIntroEngine: get,
    networkIntros: { get, load: vi.fn(), provide: vi.fn() }
  }
})

const hierarchy = {
  name: "root",
  children: [
    { name: "a", value: 5 },
    { name: "b", value: 10 }
  ]
}
const frameProps = {
  chartType: "treemap" as const,
  data: hierarchy,
  nodeIDAccessor: "name",
  size: [400, 300] as [number, number],
  margin: { top: 0, right: 0, bottom: 0, left: 0 }
}

/** Every store a frame creates, in creation order. */
function captureStores() {
  const stores: NetworkPipelineStore[] = []
  const original = NetworkPipelineStore.prototype.runLayout
  vi.spyOn(NetworkPipelineStore.prototype, "runLayout").mockImplementation(function (this: NetworkPipelineStore, size) {
    if (!stores.includes(this)) stores.push(this)
    original.call(this, size)
  })
  return stores
}

describe("StreamNetworkFrame lazy intros", () => {
  let restoreCanvas: () => void
  let resolveEngine: () => void
  let ctx: CanvasContextMock
  const paints = () => (ctx.clearRect as ReturnType<typeof vi.fn>).mock.calls.length
  beforeEach(() => {
    restoreCanvas = setupCanvasMock({ stubRaf: "noop" })
    ctx = document.createElement("canvas").getContext("2d") as unknown as CanvasContextMock
    vi.mocked(networkIntros.get).mockReturnValue(null)
    vi.mocked(networkIntros.load).mockImplementation(() => new Promise((resolve) => {
      resolveEngine = () => {
        vi.mocked(networkIntros.get).mockReturnValue(networkIntroEngine)
        resolve(networkIntroEngine)
      }
    }))
  })
  afterEach(() => {
    cleanup()
    restoreCanvas()
    vi.restoreAllMocks()
    vi.mocked(networkIntros.load).mockReset()
    vi.useRealTimers()
  })

  it("skips the data paint until the engine arrives, then starts the intro", async () => {
    const scheduler = createFrameScheduler()
    const stores = captureStores()
    const { container } = render(<StreamNetworkFrame {...frameProps} animate={{ duration: 100 }} frameScheduler={scheduler.scheduler} clock={() => 0} />)
    act(() => scheduler.flush(0))
    const store = stores[0]
    const labels = () => container.querySelectorAll("svg text").length
    // The layout is settled, but nothing has been drawn and no intro is armed.
    expect(store.nodes.size).toBeGreaterThan(0)
    expect(store.transition).toBeNull()
    expect(paints()).toBe(0)
    // Labels are React overlays: they wait too, rather than sit on a blank plot.
    expect(store.labels.length).toBeGreaterThan(0)
    expect(labels()).toBe(0)

    await act(async () => resolveEngine())
    expect(store.transition).toMatchObject({ intro: true })
    act(() => scheduler.flush(0))
    expect(paints()).toBeGreaterThan(0)
    expect(labels()).toBe(store.labels.length)
    // The first painted frame is the intro's start, not the finished chart.
    for (const node of store.nodes.values()) expect([node.x0, node.y0]).toEqual([200, 150])
  })

  it.each([
    ["without animate", undefined],
    ["with the intro switched off", { intro: false }]
  ] as const)("never loads the engine %s, and paints at once", (_name, animate) => {
    const scheduler = createFrameScheduler()
    const stores = captureStores()
    render(<StreamNetworkFrame {...frameProps} animate={animate} frameScheduler={scheduler.scheduler} />)
    act(() => scheduler.flush(0))
    expect(networkIntros.load).not.toHaveBeenCalled()
    expect(paints()).toBeGreaterThan(0)
    expect(stores[0].sceneNodes.length).toBeGreaterThan(0)
  })

  it("paints the finished chart, with no intro, when taking over from server markup", async () => {
    const scheduler = createFrameScheduler()
    const stores = captureStores()
    const element = <StreamNetworkFrame {...frameProps} animate={{ duration: 100 }} frameScheduler={scheduler.scheduler} />
    const container = document.createElement("div")
    document.body.appendChild(container)
    container.innerHTML = renderToString(element)
    render(element, { container, hydrate: true })
    act(() => scheduler.flush(0))
    expect(paints()).toBeGreaterThan(0)
    await act(async () => resolveEngine())
    act(() => scheduler.flush(0))
    const store = stores.at(-1)!
    expect(store.transition).toBeNull()
    expect(store.sceneNodes.every((node) => (node.style.opacity ?? 1) > 0)).toBe(true)
  })

  it("replays the intro from the handle", () => {
    vi.mocked(networkIntros.get).mockReturnValue(networkIntroEngine)
    const scheduler = createFrameScheduler()
    let now = 0
    const stores = captureStores()
    const ref = React.createRef<StreamNetworkFrameHandle>()
    render(
      <StreamNetworkFrame
        {...frameProps} ref={ref} animate={{ duration: 100, intro: "fade" }}
        frameScheduler={scheduler.scheduler} clock={() => now}
      />
    )
    act(() => scheduler.flush(now))
    const store = stores[0]
    expect(store.sceneNodes.every((node) => node.style.opacity === 0)).toBe(true)
    now = 200
    act(() => scheduler.flush(now))
    act(() => scheduler.flush(now))
    expect(store.transition).toBeNull()
    expect(store.sceneNodes.every((node) => (node.style.opacity ?? 1) > 0)).toBe(true)

    const version = store.layoutVersion
    act(() => ref.current!.replayIntro())
    act(() => scheduler.flush(now))
    expect(store.transition).toMatchObject({ intro: true })
    expect(store.layoutVersion).toBe(version)
    expect(store.sceneNodes.every((node) => node.style.opacity === 0)).toBe(true)
  })

  it("paints without an intro after repeated chunk failure", async () => {
    vi.useFakeTimers()
    vi.mocked(networkIntros.load).mockRejectedValue(new Error("offline"))
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    const scheduler = createFrameScheduler()
    const stores = captureStores()
    render(<StreamNetworkFrame {...frameProps} animate={{ duration: 100 }} frameScheduler={scheduler.scheduler} />)
    act(() => scheduler.flush(0))
    expect(paints()).toBe(0)
    await act(async () => { await vi.advanceTimersByTimeAsync(250) })
    act(() => scheduler.flush(300))
    expect(paints()).toBeGreaterThan(0)
    expect(stores[0].transition).toBeNull()
    expect(error).toHaveBeenCalledWith(expect.stringContaining("network intro engine"), expect.any(Error))
  })
})
