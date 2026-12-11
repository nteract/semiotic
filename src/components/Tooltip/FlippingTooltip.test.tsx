/**
 * Regression coverage for the two defensive behaviors `FlippingTooltip`
 * applies on top of its flip-positioning logic:
 *
 *   1. Chrome auto-apply when user `tooltipContent` returns a node
 *      WITHOUT `.semiotic-tooltip` on its root.
 *   2. Non-finite position guard (returns null so React doesn't throw
 *      `'NaN' is an invalid value for the 'top' css style property`).
 *
 * Both fixes ship in `FlippingTooltip.tsx`; per-chart `tooltipContent`
 * implementations stay untouched.
 */
import * as React from "react"
import { act, render, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest"
import { containTooltip, FlippingTooltip } from "./FlippingTooltip"
import { placeBesideTooltip } from "./besideTooltipPlacement"
import { defaultTooltipStyle, TooltipRoot } from "./Tooltip"
import { ThemeProvider } from "../ThemeProvider"

// The string `FlippingTooltip` assigns to `wrapper.style.background`
// when it auto-applies chrome. jsdom keeps `var(...)` declarations
// verbatim on inline `style.background`, so this is the literal value
// the assertions below pin against — matching it proves the wrapper
// painted the canonical chrome rather than letting through whatever
// the user inlined.
const EXPECTED_CHROME_BACKGROUND = String(defaultTooltipStyle.background)

const baseProps = {
  x: 100,
  y: 50,
  containerWidth: 400,
  containerHeight: 300,
  margin: { top: 10, right: 10, bottom: 10, left: 20 }
}

describe("FlippingTooltip — chrome auto-apply", () => {
  it("applies default chrome when the user content lacks .semiotic-tooltip", () => {
    // Mimics the ProcessSankey / earlier-DifferenceChart regression:
    // a tooltipContent function that returns a bare div with no
    // chrome class. The wrapper should paint the chrome instead.
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <div style={{ minWidth: 160 }}>Plain content</div>
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.className).toContain("semiotic-tooltip")
    // Chrome background pinned to the canonical value from
    // `defaultTooltipStyle` — proves the wrapper painted the right
    // chrome and not just any non-empty background string.
    expect(wrapper.style.background).toBe(EXPECTED_CHROME_BACKGROUND)
    // `padding` is set via the `padding` shorthand in defaultTooltipStyle;
    // jsdom expands it onto paddingTop. Either form is acceptable evidence.
    const style = wrapper.style
    const hasPadding = style.padding !== "" || style.paddingTop !== ""
    expect(hasPadding).toBe(true)
  })

  it("does NOT double-apply chrome when content has an inline background", () => {
    // Shared helpers that truly own chrome pass an opaque background
    // (often via defaultTooltipStyle). Class alone is not enough.
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <div
          className="semiotic-tooltip"
          style={{ background: "red", padding: 99 }}
        >
          Pre-styled
        </div>
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    // Wrapper should NOT have its own background since chrome is owned
    // by the inner element; the user's "background: red" stays on the
    // inner div alone, with no double-wrap from defaultTooltipStyle.
    expect(wrapper.style.background).toBe("")
  })

  it("applies chrome when content only has .semiotic-tooltip class (no background)", () => {
    // Regression: Gauntlet / merge-pressure / custom tooltips return
    // `<div className="semiotic-tooltip">` without a fill. Class alone
    // must NOT suppress auto-chrome or the tooltip is transparent.
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <div className="my-custom semiotic-tooltip extra">Class only</div>
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.background).toBe(EXPECTED_CHROME_BACKGROUND)
  })

  it("treats transparent background as missing chrome", () => {
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <div className="semiotic-tooltip" style={{ background: "transparent" }}>
          Transparent
        </div>
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.background).toBe(EXPECTED_CHROME_BACKGROUND)
  })

  it("treats zero-alpha rgba background as missing chrome", () => {
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <div style={{ background: "rgba(12, 24, 36, 0)" }}>
          Transparent rgba
        </div>
      </FlippingTooltip>
    )
    expect((container.firstChild as HTMLElement).style.background).toBe(
      EXPECTED_CHROME_BACKGROUND
    )
  })

  it("respects TooltipRoot in CSS-owned mode without a second box", () => {
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <TooltipRoot chrome="css" className="consumer-tooltip">
          CSS owned
        </TooltipRoot>
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.background).toBe("")
    expect(container.querySelectorAll(".semiotic-tooltip")).toHaveLength(1)
    expect(container.querySelector(".consumer-tooltip")?.textContent).toBe(
      "CSS owned"
    )
  })

  it("respects an inline `background` style as chrome ownership (no double-wrap)", () => {
    // Regression: Landing-page gallery tooltips paint their own chrome
    // via `style={{ background: "white", padding: ... }}` without
    // adding the `.semiotic-tooltip` class. The auto-chrome path was
    // wrapping those in a dark `defaultTooltipStyle` outer box,
    // visible as a black strip around the user's tooltip.
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <div
          style={{ background: "white", padding: "8px 12px", color: "#333" }}
        >
          Custom-styled
        </div>
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    // Wrapper should NOT have its own background — chrome ownership
    // detected via the inline style.
    expect(wrapper.style.background).toBe("")
  })

  it("respects an inline `backgroundColor` style as chrome ownership", () => {
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <div style={{ backgroundColor: "#222", color: "white", padding: 8 }}>
          Pre-styled via backgroundColor
        </div>
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.background).toBe("")
  })

  it("still applies chrome when style is set but background is not", () => {
    // A user div with only padding / fontSize (no class, no background)
    // is still chrome-less; wrap it. Pinning so the detection doesn't
    // over-fire on style-only declarations.
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <div style={{ padding: 8, fontSize: 12 }}>plain</div>
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.background).toBe(EXPECTED_CHROME_BACKGROUND)
  })

  it("does not treat className alone as chrome ownership", () => {
    // Classed custom tooltip content is often just internal layout.
    // Requiring explicit chrome ownership prevents transparent boxes
    // when a callback returns a classed div without background styles.
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <div className="tooltip-content">Classed content</div>
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.background).toBe(EXPECTED_CHROME_BACKGROUND)
  })

  it("respects explicit CSS-class chrome ownership", () => {
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <div className="tooltip-content" data-semiotic-tooltip-chrome>
          CSS-styled
        </div>
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.background).toBe("")
  })

  it("empty className is not enough to claim chrome", () => {
    // `className=""` carries no intent — wrap it.
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <div className="">no real class</div>
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.background).toBe(EXPECTED_CHROME_BACKGROUND)
  })

  it("auto-applies chrome when content is a plain text node", () => {
    const { container } = render(
      <FlippingTooltip {...baseProps}>just a string</FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.background).toBe(EXPECTED_CHROME_BACKGROUND)
  })

  it("respects a component-level `ownsChrome` flag (DefaultNetworkTooltip pattern)", () => {
    // Regression: the inline prop checks below only see the React
    // element's props at JSX time, not its rendered output. The
    // Default*Tooltip components paint chrome internally via the
    // semiotic-tooltip className. Without the flag, FlippingTooltip
    // would double-wrap them — visible on a Carbon-light theme as
    // a white box around the tooltip.
    function ChromedTooltip() {
      return (
        <div className="semiotic-tooltip" style={{ background: "white" }}>
          chrome
        </div>
      )
    }
    ;(ChromedTooltip as unknown as { ownsChrome: boolean }).ownsChrome = true

    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <ChromedTooltip />
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.background).toBe("")
  })
})

describe("FlippingTooltip — non-finite position guard", () => {
  it("returns null when x is NaN", () => {
    const { container } = render(
      <FlippingTooltip {...baseProps} x={NaN}>
        <div>content</div>
      </FlippingTooltip>
    )
    expect(container.firstChild).toBeNull()
  })

  it("returns null when y is NaN", () => {
    const { container } = render(
      <FlippingTooltip {...baseProps} y={NaN}>
        <div>content</div>
      </FlippingTooltip>
    )
    expect(container.firstChild).toBeNull()
  })

  it("returns null when y is Infinity", () => {
    const { container } = render(
      <FlippingTooltip {...baseProps} y={Infinity}>
        <div>content</div>
      </FlippingTooltip>
    )
    expect(container.firstChild).toBeNull()
  })

  it("renders normally when both x and y are finite (regression for the guard not over-firing)", () => {
    const { container } = render(
      <FlippingTooltip {...baseProps} x={50} y={75}>
        <div>content</div>
      </FlippingTooltip>
    )
    // After measurement, left/top include the pointer offsets previously
    // applied by CSS transform: x=50 + margin.left=20 + 12 → 82px,
    // y=75 + margin.top=10 + 4 → 89px. The final screen position is unchanged.
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.left).toBe("82px")
    expect(wrapper.style.top).toBe("89px")
  })

  it("transitioning between finite ↔ NaN positions does not throw the React hook-order error", () => {
    // Regression: an earlier shape of this guard did `if (!finite)
    // return null` BEFORE the hooks, so when y oscillated between NaN
    // and a finite number across re-renders, React's static-hook-flag
    // check fired ("Expected static flag was missing"). The fix
    // routes the guard through a render-time decision so all hooks
    // run in stable order.
    const errors: unknown[] = []
    const origError = console.error
    console.error = (msg: unknown, ...rest: unknown[]) => {
      errors.push(msg)
      origError(msg, ...rest)
    }
    try {
      const { rerender, container } = render(
        <FlippingTooltip {...baseProps} x={50} y={75}>
          <div>content</div>
        </FlippingTooltip>
      )
      // Same position pinning as the standalone finite-render test:
      // y=75 + margin.top=10 + pointer offset=4 → 89px.
      expect((container.firstChild as HTMLElement)?.style.top).toBe("89px")
      // Transition to NaN — bails out.
      rerender(
        <FlippingTooltip {...baseProps} x={50} y={NaN}>
          <div>content</div>
        </FlippingTooltip>
      )
      expect(container.firstChild).toBeNull()
      // Back to finite — re-renders at the same position.
      rerender(
        <FlippingTooltip {...baseProps} x={50} y={75}>
          <div>content</div>
        </FlippingTooltip>
      )
      expect((container.firstChild as HTMLElement)?.style.top).toBe("89px")
      // And back to NaN again — bails again, no hook-order complaint.
      rerender(
        <FlippingTooltip {...baseProps} x={NaN} y={75}>
          <div>content</div>
        </FlippingTooltip>
      )
      expect(container.firstChild).toBeNull()
    } finally {
      console.error = origError
    }
    // No React hook-order or "static flag" complaints captured.
    const reactErrors = errors.filter(
      (e) => String(e).includes("static flag") || String(e).includes("hook")
    )
    expect(reactErrors).toEqual([])
  })
})

describe("FlippingTooltip — stable measurement", () => {
  it.each([0.5, 1.5])(
    "flips using logical border-box dimensions at CSS scale %s",
    (scale) => {
      const getStyle = window.getComputedStyle.bind(window)
      const style = vi
        .spyOn(window, "getComputedStyle")
        .mockImplementation((element) => {
          const computed = getStyle(element)
          if (element.classList.contains("stream-frame-tooltip")) {
            Object.defineProperties(computed, {
              width: { value: "120.5px" },
              height: { value: "40.5px" }
            })
          }
          return computed
        })
      const rect = vi
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockReturnValue(new DOMRect(0, 0, 120.5 * scale, 40.5 * scale))
      try {
        const { container } = render(
          <FlippingTooltip {...baseProps} x={380} y={280}>
            <span>Scaled tooltip</span>
          </FlippingTooltip>
        )
        const tooltip = container.firstChild as HTMLElement
        expect(tooltip.style.left).toBe(`${20 + 380 - 120.5 - 12}px`)
        expect(tooltip.style.top).toBe(`${10 + 280 - 40.5 - 4}px`)
        // Computed border-box dimensions are already logical chart pixels;
        // reading the viewport rectangle adds work and cannot improve them.
        expect(rect).not.toHaveBeenCalled()
      } finally {
        style.mockRestore()
        rect.mockRestore()
      }
    }
  )

  it("does not synchronously remeasure when a hover parent recreates equivalent children", () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        x: 0,
        y: 0,
        width: 184.25,
        height: 52.5,
        top: 0,
        right: 184.25,
        bottom: 52.5,
        left: 0,
        toJSON: () => ({})
      })

    try {
      const { rerender } = render(
        <FlippingTooltip {...baseProps}>
          <div data-hover-render="0">Equivalent telemetry tooltip</div>
        </FlippingTooltip>
      )

      for (let index = 1; index <= 25; index += 1) {
        rerender(
          <FlippingTooltip {...baseProps}>
            <div data-hover-render={index}>Equivalent telemetry tooltip</div>
          </FlippingTooltip>
        )
      }

      // A ResizeObserver handles real size changes. Referential child churn
      // alone must not restart the synchronous layout measurement effect.
      expect(rect).toHaveBeenCalledTimes(1)
    } finally {
      rect.mockRestore()
    }
  })
})

describe("FlippingTooltip — rendered root chrome", () => {
  // Chrome lives in a class inside a component, so only the rendered root's
  // marker can tell FlippingTooltip about it.
  const Card = () => (
    <div className="card-surface" data-semiotic-tooltip-chrome>
      Owned
    </div>
  )

  it("drops its chrome for a marked rendered root and measures the final box", () => {
    const widths = [220, 196]
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(() => {
        const width = widths.shift() ?? 196
        return {
          x: 0,
          y: 0,
          width,
          height: 40,
          top: 0,
          right: width,
          bottom: 40,
          left: 0,
          toJSON: () => ({})
        }
      })

    try {
      const { container, rerender } = render(
        <FlippingTooltip {...baseProps} x={380}>
          <Card />
        </FlippingTooltip>
      )
      const wrapper = container.firstChild as HTMLElement
      expect(wrapper.style.background).toBe("")
      expect(wrapper.style.padding).toBe("")
      expect(wrapper.classList.contains("semiotic-tooltip")).toBe(false)
      expect(wrapper.style.maxWidth).toBe("400px")
      // Measured with chrome, then again without it, before paint.
      expect(rect).toHaveBeenCalledTimes(2)
      // Flipped left of the pointer by the final 196px width, as a first
      // placement: a CSS transition must not ease it from the chrome'd size.
      expect(wrapper.style.left).toBe(`${20 + 380 - 196 - 12}px`)
      expect(wrapper.dataset.placement).toBe("placed")
      expect(wrapper.style.transition).toBe("none")

      for (let index = 0; index < 10; index += 1) {
        rerender(
          <FlippingTooltip {...baseProps} x={380}>
            <Card />
          </FlippingTooltip>
        )
      }
      expect(rect).toHaveBeenCalledTimes(2)
    } finally {
      rect.mockRestore()
    }
  })

  it("keeps chrome for an unmarked rendered root", () => {
    const Plain = () => <div className="card-surface">Plain</div>
    const { container } = render(
      <FlippingTooltip {...baseProps}>
        <Plain />
      </FlippingTooltip>
    )
    const wrapper = container.firstChild as HTMLElement
    expect(wrapper.style.background).toBe(EXPECTED_CHROME_BACKGROUND)
    expect(wrapper.classList.contains("semiotic-tooltip")).toBe(true)
  })
})

describe("FlippingTooltip — plot bounds", () => {
  it.each([
    [20, 15],
    [100, 60], // neither side has room: flipping alone clips the opposite edge
    [190, 110],
    [-50, -30], // a camera can project a large mark's center outside the plot
    [250, 170]
  ])("keeps measured content in a narrow plot at (%s, %s)", (x, y) => {
    const width = 180
    const height = 96
    const measure = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: width,
        bottom: height,
        width,
        height,
        toJSON: () => ({})
      })
    try {
      const { container } = render(
        <FlippingTooltip
          {...baseProps}
          x={x}
          y={y}
          containerWidth={200}
          containerHeight={120}
        >
          <TooltipRoot>Orders · Source: 24,816 rows</TooltipRoot>
        </FlippingTooltip>
      )
      const wrapper = container.firstChild as HTMLElement
      const left = Number.parseFloat(wrapper.style.left)
      const top = Number.parseFloat(wrapper.style.top)
      expect(wrapper.style.transform).toBe("none")
      expect(left).toBeGreaterThanOrEqual(baseProps.margin.left)
      expect(left + width).toBeLessThanOrEqual(baseProps.margin.left + 200)
      expect(top).toBeGreaterThanOrEqual(baseProps.margin.top)
      expect(top + height).toBeLessThanOrEqual(baseProps.margin.top + 120)
    } finally {
      measure.mockRestore()
    }
  })
})

describe("measured tooltip placement", () => {
  const margin = { top: 6, right: 12, bottom: 28, left: 40 }
  const narrow = { containerWidth: 300, containerHeight: 126, margin, overflowsFrame: true }

  it("keeps the contain placement inside the plot, over the pointer when it must", () => {
    const placed = containTooltip({ ...narrow, x: 150, y: 70, width: 275, height: 246 })
    expect(placed).toEqual({ left: 0, top: 0, flipX: true, flipY: true })
  })

  it("keeps a beside tooltip wider than either side clear of the pointer, past the plot", () => {
    const placed = placeBesideTooltip({ ...narrow, x: 150, y: 70, width: 275, height: 246 })
    expect(placed.flipX, "190px of room on the left, with its margin, against 162px on the right").toBe(true)
    expect(placed.left, "beside the pointer, not clamped back over it").toBe(150 - 12 - 275)
    expect(placed.left + 275).toBeLessThan(150)
    expect(placed.top, "taller than the frame: aligned to the frame's top").toBe(-margin.top)
  })

  it("places a tooltip that fits beside the pointer in the plot as contain does", () => {
    for (const [x, y, width, height] of [[250, 70, 220, 60], [20, 15, 100, 40], [280, 110, 120, 90], [150, 60, 80, 120]]) {
      const shared = { ...narrow, x, y, width, height }
      expect(placeBesideTooltip({ ...shared }), `${width}×${height} at (${x}, ${y})`).toEqual(
        containTooltip({ ...shared })
      )
    }
  })

  it("uses the frame's margins for a tooltip taller than the plot", () => {
    const placed = placeBesideTooltip({ ...narrow, x: 20, y: 70, width: 100, height: 140 })
    expect(placed.left, "it fits right of the pointer in the plot").toBe(32)
    expect(placed.top).toBe(-margin.top)
    expect(placed.top + 140, "inside the frame box's 126 + 28").toBeLessThanOrEqual(126 + margin.bottom)
  })

  it("uses the frame's margins before extending past the frame", () => {
    const placed = placeBesideTooltip({ ...narrow, x: 270, y: 70, width: 260, height: 60 })
    expect(placed.flipX, "no room on either side in the plot; the left fits with the left margin").toBe(true)
    expect(placed.left).toBe(270 - 12 - 260)
    expect(placed.left).toBeGreaterThanOrEqual(-margin.left)
  })

  it("stays inside the frame box when the frame clips its overflow", () => {
    const placed = placeBesideTooltip({ ...narrow, x: 150, y: 70, width: 275, height: 246, overflowsFrame: false })
    expect(placed.left).toBeGreaterThanOrEqual(-margin.left)
    expect(placed.left + 275).toBeLessThanOrEqual(300 + margin.right)
  })

  it("chooses the visible side of a scrolled chart and keeps a tall tooltip on screen", () => {
    const input = { ...narrow, x: 130, y: 80, width: 275, height: 210 }
    const left = placeBesideTooltip(input, { left: -550, right: 280, top: -90, bottom: 125 })
    expect(left.left + input.width).toBe(input.x - 12)
    expect(left.top + input.height).toBe(125)
    const right = placeBesideTooltip(input, { left: 0, right: 800, top: 0, bottom: 600 })
    expect(right.left).toBe(input.x + 12)
  })

  it("uses the visible part of a clipped geo frame after the page scrolls", () => {
    const input = { ...narrow, x: 20, y: 85, width: 80, height: 45, overflowsFrame: false }
    const placed = placeBesideTooltip(input, { left: 0, right: 400, top: 75, bottom: 270 })
    expect(placed.top).toBeGreaterThanOrEqual(75)
    expect(placed.top + input.height).toBeLessThanOrEqual(input.containerHeight)
  })
})

describe("FlippingTooltip — beside placement", () => {
  const measure = () =>
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 275, height: 246, x: 0, y: 0, top: 0, left: 0, right: 275, bottom: 246, toJSON: () => ({})
    } as DOMRect)
  const props = { x: 150, y: 70, containerWidth: 300, containerHeight: 126, margin: { top: 6, right: 12, bottom: 28, left: 40 } }

  it("takes the placement from the theme, and an explicit placement wins", async () => {
    const rect = measure()
    try {
      const { container } = render(
        <ThemeProvider theme={{ tooltip: { placement: "beside" } }}>
          <FlippingTooltip {...props}><TooltipRoot>Read requests</TooltipRoot></FlippingTooltip>
          <FlippingTooltip {...props} placement="contain"><TooltipRoot>Read requests</TooltipRoot></FlippingTooltip>
        </ThemeProvider>
      )
      await waitFor(() => expect(container.querySelectorAll(".stream-frame-tooltip[data-placement=placed]")).toHaveLength(2))
      const [beside, contained] = Array.from(container.querySelectorAll<HTMLElement>(".stream-frame-tooltip"))
      expect(beside.style.left, "40px margin + 150px pointer - 12px offset - 275px width").toBe("-97px")
      expect(beside.style.top).toBe("0px")
      expect(beside.dataset.flipX).toBe("true")
      expect(contained.style.left).toBe("40px")
      expect(contained.style.top).toBe("6px")
      expect(contained.dataset.flipX).toBe("true")
    } finally {
      rect.mockRestore()
    }
  })

  it("keeps the contain placement without a theme or prop", () => {
    const rect = measure()
    try {
      const { container } = render(<FlippingTooltip {...props}><TooltipRoot>Read requests</TooltipRoot></FlippingTooltip>)
      const wrapper = container.firstChild as HTMLElement
      expect(wrapper.style.left).toBe("40px")
      expect(wrapper.style.top).toBe("6px")
    } finally {
      rect.mockRestore()
    }
  })
})

describe("FlippingTooltip — placement state", () => {
  const measure = () =>
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 100, height: 40, x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 40, toJSON: () => ({})
    } as DOMRect)

  it("exposes flip state and lets a CSS transition ease only same-side moves", () => {
    const rect = measure()
    try {
      const tooltip = (x: number) => (
        <FlippingTooltip {...baseProps} x={x}>
          <div>Value</div>
        </FlippingTooltip>
      )
      const { container, rerender } = render(tooltip(100))
      const wrapper = () => container.firstChild as HTMLElement

      // First measured placement jumps into place.
      expect(wrapper().dataset.placement).toBe("placed")
      expect(wrapper().dataset.flipX).toBe("false")
      expect(wrapper().style.transition).toBe("none")

      // A move on the same side leaves the consumer's transition in charge.
      rerender(tooltip(140))
      expect(wrapper().style.transition).toBe("")

      // Crossing to the other side of the pointer is a flip: instant.
      rerender(tooltip(350))
      expect(wrapper().dataset.flipX).toBe("true")
      expect(wrapper().style.transition).toBe("none")
      expect(wrapper().style.left).toBe(`${baseProps.margin.left + 350 - 100 - 12}px`)

      rerender(tooltip(360))
      expect(wrapper().dataset.flipX).toBe("true")
      expect(wrapper().style.transition).toBe("")
    } finally {
      rect.mockRestore()
    }
  })

  it("remounts as a first placement", () => {
    const rect = measure()
    try {
      const { container, unmount } = render(
        <FlippingTooltip {...baseProps}><div>First</div></FlippingTooltip>
      )
      unmount()
      const again = render(
        <FlippingTooltip {...baseProps} x={120}><div>Again</div></FlippingTooltip>
      )
      expect(container.firstChild).toBeNull()
      expect((again.container.firstChild as HTMLElement).style.transition).toBe("none")
    } finally {
      rect.mockRestore()
    }
  })
})

describe("FlippingTooltip — resize observer", () => {
  let notifications: Set<() => void>
  beforeEach(() => {
    notifications = new Set()
    vi.stubGlobal(
      "ResizeObserver",
      class {
        notify: () => void
        constructor(callback: ResizeObserverCallback) {
          this.notify = () => callback([], this as unknown as ResizeObserver)
        }
        observe() {
          notifications.add(this.notify)
        }
        disconnect() {
          notifications.delete(this.notify)
        }
        unobserve() {
          this.disconnect()
        }
      }
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it("commits a size change reported by the observer before the callback returns", () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ width: 100, height: 40 } as DOMRect)
    try {
      const view = render(
        <FlippingTooltip {...baseProps} x={350}><div>Value</div></FlippingTooltip>
      )
      const wrapper = view.container.firstChild as HTMLElement
      expect(wrapper.dataset.placement).toBe("placed")
      expect(wrapper.style.left).toBe(`${baseProps.margin.left + 350 - 100 - 12}px`)
      expect(notifications.size).toBe(1)

      rect.mockReturnValue({ width: 180, height: 60 } as DOMRect)
      act(() => {
        for (const notify of notifications) notify()
        // Inspect before act flushes its batch: the observer callback runs
        // before paint, so the re-placement must already be committed.
        expect(wrapper.style.left).toBe(`${baseProps.margin.left + 350 - 180 - 12}px`)
      })
      view.unmount()
      expect(notifications.size).toBe(0)
    } finally {
      rect.mockRestore()
    }
  })

  it("uses computed dimensions for observer placement without reading a viewport rectangle", () => {
    let width = 100
    const getStyle = window.getComputedStyle.bind(window)
    const style = vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
      const computed = getStyle(element)
      Object.defineProperties(computed, {
        width: { value: `${width}px` },
        height: { value: "40px" }
      })
      return computed
    })
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
    try {
      const { container } = render(
        <FlippingTooltip {...baseProps} x={350}><div>Value</div></FlippingTooltip>
      )
      const wrapper = container.firstChild as HTMLElement
      expect(wrapper.style.left).toBe(`${baseProps.margin.left + 350 - 100 - 12}px`)
      width = 180
      act(() => {
        for (const notify of notifications) notify()
        expect(wrapper.style.left).toBe(`${baseProps.margin.left + 350 - 180 - 12}px`)
      })
      expect(rect).not.toHaveBeenCalled()
    } finally {
      style.mockRestore()
      rect.mockRestore()
    }
  })

  it("places synchronously when ResizeObserver is unavailable", () => {
    vi.stubGlobal("ResizeObserver", undefined)
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ width: 100, height: 40 } as DOMRect)
    try {
      const { container } = render(
        <FlippingTooltip {...baseProps} x={350}><div>Value</div></FlippingTooltip>
      )
      const wrapper = container.firstChild as HTMLElement
      expect(wrapper.dataset.placement).toBe("placed")
      expect(wrapper.style.left).toBe(`${baseProps.margin.left + 350 - 100 - 12}px`)
    } finally {
      rect.mockRestore()
    }
  })
})
