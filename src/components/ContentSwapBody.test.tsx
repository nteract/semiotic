import React from "react"
import { act, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ChartContainer } from "./ChartContainer"

type FakeAnimation = { onfinish: (() => void) | null; cancel: ReturnType<typeof vi.fn>; keyframes: Keyframe[] }

/** Stand in for the Web Animations API, which jsdom does not provide. */
function stubAnimate() {
  const animations: FakeAnimation[] = []
  const original = (Element.prototype as { animate?: unknown }).animate
  ;(Element.prototype as { animate?: unknown }).animate = function animate(keyframes: Keyframe[]) {
    const animation: FakeAnimation = { onfinish: null, cancel: vi.fn(), keyframes }
    animations.push(animation)
    return animation
  }
  return {
    animations,
    restore() {
      if (original) (Element.prototype as { animate?: unknown }).animate = original
      else delete (Element.prototype as { animate?: unknown }).animate
    }
  }
}

let mounts = 0
function Chart({ label }: { label: string }) {
  React.useEffect(() => { mounts++ }, [])
  return <div data-testid="chart">{label}</div>
}

const opacities = (animation: FakeAnimation) => animation.keyframes.map((frame) => frame.opacity)

describe("ChartContainer contentSwap", () => {
  let animate: ReturnType<typeof stubAnimate>
  beforeEach(() => {
    mounts = 0
    animate = stubAnimate()
  })
  afterEach(() => {
    animate.restore()
    vi.unstubAllGlobals()
  })

  const body = (container: HTMLElement) => container.querySelector<HTMLElement>(".semiotic-chart-swap")!
  const phase = (container: HTMLElement) => body(container).getAttribute("data-semiotic-content-swap")

  it("adds no wrapper and swaps at once without the prop", () => {
    const { container, rerender, queryByTestId } = render(
      <ChartContainer loading><Chart label="a" /></ChartContainer>
    )
    expect(container.querySelector(".semiotic-chart-swap")).toBeNull()
    rerender(<ChartContainer><Chart label="a" /></ChartContainer>)
    expect(queryByTestId("chart")?.textContent).toBe("a")
    expect(animate.animations).toHaveLength(0)
  })

  it("lets the skeleton leave fully before the chart arrives", () => {
    const { container, rerender, queryByTestId } = render(
      <ChartContainer contentSwap loading><Chart label="a" /></ChartContainer>
    )
    expect(phase(container)).toBe("settled")
    expect(animate.animations).toHaveLength(0)

    rerender(<ChartContainer contentSwap><Chart label="a" /></ChartContainer>)
    // The skeleton is still on screen, fading out; the chart has not mounted.
    expect(phase(container)).toBe("leaving")
    expect(container.querySelector(".semiotic-container-skeleton")).not.toBeNull()
    expect(queryByTestId("chart")).toBeNull()
    expect(animate.animations).toHaveLength(1)
    expect(opacities(animate.animations[0])).toEqual([1, 0])

    act(() => animate.animations[0].onfinish?.())
    expect(phase(container)).toBe("settled")
    expect(container.querySelector(".semiotic-container-skeleton")).toBeNull()
    expect(queryByTestId("chart")?.textContent).toBe("a")
    // The fade-out is released and the arrival takes over.
    expect(animate.animations[0].cancel).toHaveBeenCalled()
    expect(animate.animations).toHaveLength(2)
    expect(opacities(animate.animations[1])).toEqual([0, 1])
  })

  it("keeps the old chart while it leaves and mounts the new one fresh on a swapKey change", () => {
    const { container, rerender, getByTestId } = render(
      <ChartContainer contentSwap swapKey="one"><Chart label="one" /></ChartContainer>
    )
    expect(mounts).toBe(1)
    // The same key is an ordinary update: no swap, no remount.
    rerender(<ChartContainer contentSwap swapKey="one"><Chart label="one, updated" /></ChartContainer>)
    expect(getByTestId("chart").textContent).toBe("one, updated")
    expect(mounts).toBe(1)
    expect(animate.animations).toHaveLength(0)

    rerender(<ChartContainer contentSwap swapKey="two"><Chart label="two" /></ChartContainer>)
    expect(phase(container)).toBe("leaving")
    expect(getByTestId("chart").textContent).toBe("one, updated")
    act(() => animate.animations[0].onfinish?.())
    expect(getByTestId("chart").textContent).toBe("two")
    // A fresh mount, so a chart with `animate` plays its intro.
    expect(mounts).toBe(2)
  })

  it("arrives with the latest content when the key changes again mid-swap", () => {
    const { rerender, getByTestId } = render(
      <ChartContainer contentSwap swapKey="one"><Chart label="one" /></ChartContainer>
    )
    rerender(<ChartContainer contentSwap swapKey="two"><Chart label="two" /></ChartContainer>)
    rerender(<ChartContainer contentSwap swapKey="three"><Chart label="three" /></ChartContainer>)
    // One fade-out covers both changes.
    expect(animate.animations).toHaveLength(1)
    expect(getByTestId("chart").textContent).toBe("one")
    act(() => animate.animations[0].onfinish?.())
    expect(getByTestId("chart").textContent).toBe("three")
  })

  it("treats empty, numeric and string keys as distinct content", () => {
    const content = (key?: string | number) =>
      <ChartContainer contentSwap swapKey={key}><Chart label={String(key)} /></ChartContainer>
    const { rerender, getByTestId } = render(content())
    for (const key of ["", 1, "1"]) {
      rerender(content(key))
      const leave = animate.animations.at(-1)!
      expect(opacities(leave)).toEqual([1, 0])
      act(() => leave.onfinish?.())
      expect(getByTestId("chart").textContent).toBe(String(key))
    }
    expect(mounts).toBe(4)
  })

  it("shows the incoming content when a browser rejects the timing", () => {
    vi.spyOn(Element.prototype, "animate").mockImplementation(() => { throw new TypeError("Invalid easing") })
    const { rerender, getByTestId } = render(<ChartContainer loading contentSwap><Chart label="waiting" /></ChartContainer>)
    rerender(<ChartContainer contentSwap={{ easing: "invalid" }}><Chart label="ready" /></ChartContainer>)
    expect(getByTestId("chart").textContent).toBe("ready")
  })

  it("calls the swap off when the content goes back to what is on screen", () => {
    const { container, rerender, getByTestId } = render(
      <ChartContainer contentSwap swapKey="one"><Chart label="one" /></ChartContainer>
    )
    rerender(<ChartContainer contentSwap swapKey="two"><Chart label="two" /></ChartContainer>)
    rerender(<ChartContainer contentSwap swapKey="one"><Chart label="one again" /></ChartContainer>)
    expect(phase(container)).toBe("settled")
    expect(animate.animations[0].cancel).toHaveBeenCalled()
    expect(getByTestId("chart").textContent).toBe("one again")
    expect(mounts).toBe(1)
  })

  it("passes the configured timing to both halves", () => {
    const calls: unknown[] = []
    ;(Element.prototype as { animate?: unknown }).animate = function animate(_frames: Keyframe[], options: unknown) {
      calls.push(options)
      return { onfinish: null, cancel: vi.fn() }
    }
    const swap = { duration: 80, easing: "linear" }
    const { rerender } = render(<ChartContainer contentSwap={swap} loading><Chart label="a" /></ChartContainer>)
    rerender(<ChartContainer contentSwap={swap}><Chart label="a" /></ChartContainer>)
    expect(calls).toEqual([{ duration: 80, easing: "linear", fill: "forwards" }])
  })

  it("swaps at once under reduced motion and without the Web Animations API", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
    }))
    const reduced = render(<ChartContainer contentSwap loading><Chart label="a" /></ChartContainer>)
    reduced.rerender(<ChartContainer contentSwap><Chart label="a" /></ChartContainer>)
    expect(reduced.getByTestId("chart").textContent).toBe("a")
    expect(animate.animations).toHaveLength(0)
    reduced.unmount()

    vi.unstubAllGlobals()
    animate.restore()
    const plain = render(<ChartContainer contentSwap loading><Chart label="b" /></ChartContainer>)
    plain.rerender(<ChartContainer contentSwap><Chart label="b" /></ChartContainer>)
    expect(plain.getByTestId("chart").textContent).toBe("b")
  })
})
