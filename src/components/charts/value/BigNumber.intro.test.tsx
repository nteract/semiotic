import React from "react"
import { act, render } from "@testing-library/react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BigNumber } from "./BigNumber"

const card = (container: HTMLElement) => container.querySelector('[data-chart="BigNumber"]') as HTMLElement
const valueText = (container: HTMLElement) =>
  container.querySelector(".semiotic-bignumber__value-text")?.textContent ?? ""

function stubMotion(reduced: boolean) {
  const original = window.matchMedia
  window.matchMedia = ((query: string) => ({
    matches: reduced && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
    onchange: null
  })) as unknown as typeof window.matchMedia
  return () => {
    if (original) window.matchMedia = original
    else Reflect.deleteProperty(window, "matchMedia")
  }
}

describe("BigNumber intro kinds", () => {
  let restore: () => void
  beforeEach(() => {
    vi.useFakeTimers()
    restore = stubMotion(false)
  })
  afterEach(() => {
    vi.useRealTimers()
    restore()
  })

  it.each(["fade", "grow"] as const)("lands a zero-duration %s immediately and still tweens updates", (kind) => {
    const animate = { duration: 300, intro: { kind, duration: 0 } }
    const view = render(<BigNumber value={42} animate={animate} />)
    expect(valueText(view.container)).toBe("42")
    expect(card(view.container).style.opacity).not.toBe("0")
    view.rerender(<BigNumber value={84} animate={animate} />)
    expect(valueText(view.container)).toBe("42")
    act(() => { vi.advanceTimersByTime(350) })
    expect(valueText(view.container)).toBe("84")
  })

  it("fades the card in with the final value shown from the start", () => {
    const { container } = render(<BigNumber value={1284} animate={{ duration: 400, intro: "fade" }} />)
    expect(valueText(container)).toBe("1,284")
    expect(card(container).style.opacity).toBe("0")
    act(() => { vi.advanceTimersByTime(20) })
    expect(card(container).style.opacity).toBe("1")
    expect(card(container).style.transition).toContain("400ms")
    act(() => { vi.advanceTimersByTime(400) })
    // Done: the card's own styles are back; the intro's transition is gone.
    expect(card(container).style.transition).not.toContain("400ms")
    expect(card(container).style.opacity).not.toBe("0")
  })

  it("holds a fade back by its delay", () => {
    const { container } = render(<BigNumber value={7} animate={{ intro: { kind: "fade", delay: 500 } }} />)
    act(() => { vi.advanceTimersByTime(400) })
    expect(card(container).style.opacity).toBe("0")
    act(() => { vi.advanceTimersByTime(120) })
    expect(card(container).style.opacity).toBe("1")
  })

  it("holds a count-up at zero for its delay", () => {
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1)
    const { container } = render(<BigNumber value={500} animate={{ duration: 300, intro: { delay: 600 } }} />)
    act(() => { vi.advanceTimersByTime(300) })
    expect(valueText(container)).toBe("0")
    expect(card(container).style.opacity).not.toBe("0")
    raf.mockRestore()
  })

  it("treats a kind it cannot draw as a count-up", () => {
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1)
    const { container } = render(<BigNumber value={500} animate={{ intro: "grow" }} />)
    expect(valueText(container)).toBe("0")
    expect(card(container).style.opacity).not.toBe("0")
    raf.mockRestore()
  })

  it("shows the final card under reduced motion and with intro off", () => {
    restore()
    restore = stubMotion(true)
    const reduced = render(<BigNumber value={42} animate={{ intro: { kind: "fade", delay: 300 } }} />)
    expect(card(reduced.container).style.opacity).not.toBe("0")
    expect(valueText(reduced.container)).toBe("42")
    reduced.unmount()
    const off = render(<BigNumber value={42} animate={{ intro: false }} />)
    expect(card(off.container).style.opacity).not.toBe("0")
    expect(valueText(off.container)).toBe("42")
  })

  it("renders the final card on the server", () => {
    for (const intro of ["fade", { kind: "fade", delay: 900 }, true, { delay: 300 }] as const) {
      const markup = renderToStaticMarkup(<BigNumber value={42} animate={{ intro }} />)
      expect(markup).not.toContain("opacity:0")
      expect(markup).toContain(">42<")
    }
  })
})
