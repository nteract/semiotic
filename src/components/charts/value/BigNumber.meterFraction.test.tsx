import { afterEach, describe, expect, it, vi } from "vitest"
import React from "react"
import { renderToString } from "react-dom/server"
import { render } from "@testing-library/react"
import { BigNumber } from "./BigNumber"
import { decimalSeparator, findFraction } from "./fractionText"
import type { BigNumberProps } from "./types"

function mount(props: BigNumberProps) {
  const view = render(<BigNumber {...props} />)
  const root = view.container.querySelector<HTMLElement>("[data-chart='BigNumber']")!
  const find = (name: string) => view.container.querySelector<HTMLElement>(`.semiotic-bignumber__${name}`)
  return { ...view, root, find }
}

const SECONDARY = "var(--semiotic-text-secondary, #6b7280)"

describe("BigNumber fraction", () => {
  it("draws the value as one run of text by default", () => {
    const { find } = mount({ value: 1284.5, format: "currency" })
    expect(find("value-text")!.textContent).toBe("$1,284.50")
    expect(find("value-text")!.children).toHaveLength(0)
    expect(find("fraction")).toBeNull()
  })

  it("mutes the decimal separator and the digits after it, at the same size", () => {
    const { find } = mount({ value: 1284.5, format: "currency", fraction: "muted" })
    const fraction = find("fraction")!
    expect(fraction.textContent).toBe(".50")
    expect(fraction.style.color).toBe(SECONDARY)
    expect(fraction.style.fontSize).toBe("")
    expect(fraction.parentElement).toBe(find("value-text"))
    expect(find("value-text")!.textContent).toBe("$1,284.50")
  })

  it("leaves the accessible name unchanged", () => {
    const normal = mount({ value: 1284.5, format: "currency", label: "Spend" })
    const muted = mount({ value: 1284.5, format: "currency", label: "Spend", fraction: "muted" })
    expect(muted.root.getAttribute("aria-label")).toBe("Spend:, $1,284.50")
    expect(muted.root.getAttribute("aria-label")).toBe(normal.root.getAttribute("aria-label"))
  })

  it("does not mistake a grouping separator for a decimal part", () => {
    expect(mount({ value: 1284, fraction: "muted" }).find("fraction")).toBeNull()
    expect(mount({ value: 1284, locale: "de-DE", fraction: "muted" }).find("fraction")).toBeNull()
  })

  it("uses the locale's decimal separator", () => {
    const { find } = mount({ value: 1284.5, locale: "de-DE", precision: 2, fraction: "muted" })
    expect(find("value-text")!.textContent).toBe("1.284,5")
    expect(find("fraction")!.textContent).toBe(",5")
  })

  it("finds the decimal part in compact, percent, and custom formats", () => {
    expect(mount({ value: 1500, format: "compact", fraction: "muted" }).find("fraction")!.textContent).toBe(".5")
    expect(mount({ value: 0.825, format: "percent", fraction: "muted" }).find("fraction")!.textContent).toBe(".5")
    const custom = mount({ value: 3.14159, format: (value) => `${value.toFixed(2)} GB`, fraction: "muted" })
    expect(custom.find("fraction")!.textContent).toBe(".14")
    expect(custom.find("value-text")!.textContent).toBe("3.14 GB")
  })

  it("never searches the prefix or suffix", () => {
    const { find } = mount({ value: 3.75, precision: 2, prefix: "v1.2 ", suffix: " of 9.5", fraction: "muted" })
    expect(find("value-text")!.textContent).toBe("v1.2 3.75 of 9.5")
    expect(find("value-text")!.querySelectorAll(".semiotic-bignumber__fraction")).toHaveLength(1)
    expect(find("fraction")!.textContent).toBe(".75")
  })

  it("does nothing with a custom valueSlot", () => {
    const { find, getByTestId } = mount({
      value: 1284.5,
      format: "currency",
      fraction: "muted",
      valueSlot: (ctx) => <strong data-testid="custom-value">{ctx.formattedValue}</strong>,
    })
    expect(getByTestId("custom-value").textContent).toBe("$1,284.50")
    expect(find("fraction")).toBeNull()
    expect(find("value-text")).toBeNull()
  })

  it("locates fractions on plain strings", () => {
    expect(decimalSeparator("en-US")).toBe(".")
    expect(decimalSeparator("de-DE")).toBe(",")
    expect(decimalSeparator("not a locale")).toBe(".")
    expect(findFraction("$1,284.50", ".")).toEqual({ start: 6, end: 9 })
    expect(findFraction("1.284,50 €", ",")).toEqual({ start: 5, end: 8 })
    expect(findFraction("1,284", ".")).toBeNull()
    expect(findFraction("Total.", ".")).toBeNull()
    expect(findFraction(".5", ".")).toBeNull()
    expect(findFraction("1h 23m", ".")).toBeNull()
  })
})

describe("BigNumber value weight", () => {
  it("reads the value's font weight from a custom property, 600 by default", () => {
    expect(renderToString(<BigNumber value={12} />)).toContain(
      "font-weight:var(--semiotic-bignumber-value-weight, 600)",
    )
  })
})

describe("BigNumber meter", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("draws no meter unless asked", () => {
    expect(mount({ value: 315, target: { value: 500 } }).find("meter")).toBeNull()
  })

  it("takes its own fill color when the meter sets one", () => {
    const { container } = render(
      <BigNumber value={250} color="#111827" meter={{ max: 500, color: "#2563eb" }} />
    )
    const fill = container.querySelector(".semiotic-bignumber__meter-fill") as HTMLElement
    expect(fill.style.backgroundColor).toBe("rgb(37, 99, 235)")
  })

  it("fills toward the target under the value, in the value's color", () => {
    const { find, root } = mount({ value: 315, target: { value: 500 }, meter: true, color: "#0a7" })
    const meter = find("meter")!
    const fill = find("meter-fill")!
    expect(meter).toHaveAttribute("aria-hidden", "true")
    expect(meter).toHaveAttribute("data-meter-state", "settled")
    expect(meter).not.toHaveAttribute("data-meter-over")
    expect(meter.style.height).toBe("2px")
    expect(meter.style.background).toBe("var(--semiotic-border, #e2e2e2)")
    expect(fill.style.width).toBe("63%")
    expect(fill.style.backgroundColor).toBe("rgb(0, 170, 119)")
    expect(find("meter-over")).toBeNull()
    // Value, then meter, then the delta row that carries the target.
    const order = [...root.children].map((child) => child.className.split(" ")[0])
    expect(order).toEqual(["semiotic-bignumber__value", "semiotic-bignumber__meter", "semiotic-bignumber__delta"])
  })

  it("keeps the existing sentence when the target already gives the share", () => {
    const plain = mount({ value: 315, label: "Seats", target: { value: 500, label: "plan" } })
    const metered = mount({ value: 315, label: "Seats", target: { value: 500, label: "plan" }, meter: true })
    expect(metered.root.getAttribute("aria-label")).toBe("Seats:, 315, 63% of plan (500)")
    expect(metered.root.getAttribute("aria-label")).toBe(plain.root.getAttribute("aria-label"))
  })

  it("speaks the meter when there is no target", () => {
    const { root, find } = mount({ value: 315, label: "Seats", meter: { max: 500 } })
    expect(find("meter-fill")!.style.width).toBe("63%")
    expect(root.getAttribute("aria-label")).toBe("Seats:, 315, 63% of 500")
  })

  it("keeps an authored description over the generated sentence", () => {
    const { root } = mount({ value: 315, meter: { max: 500 }, description: "315 of 500 seats are taken" })
    expect(root.getAttribute("aria-label")).toBe("315 of 500 seats are taken")
  })

  it("measures from min and clamps below it", () => {
    const ranged = mount({ value: 300, meter: { min: 100, max: 500 } })
    expect(ranged.find("meter-fill")!.style.width).toBe("50%")
    expect(ranged.root.getAttribute("aria-label")).toBe("300, 50% of the range 100 to 500")
    expect(mount({ value: 40, meter: { min: 100, max: 500 } }).find("meter-fill")!.style.width).toBe("0%")
  })

  it("fills the bar and caps its last 12% in the danger color past max", () => {
    const { find, root } = mount({ value: 620, meter: { max: 500 } })
    expect(find("meter")).toHaveAttribute("data-meter-over", "true")
    expect(find("meter-fill")!.style.width).toBe("100%")
    const cap = find("meter-over")!
    expect(cap.style.width).toBe("12%")
    expect(cap.style.right).toBe("0px")
    expect(cap.style.background).toBe("var(--semiotic-danger, #dc2626)")
    expect(cap.parentElement).toBe(find("meter"))
    expect(root.getAttribute("aria-label")).toBe("620, 124% of 500")
  })

  it("is exactly full at max, with no cap", () => {
    const { find } = mount({ value: 500, meter: { max: 500 } })
    expect(find("meter-fill")!.style.width).toBe("100%")
    expect(find("meter-over")).toBeNull()
  })

  it("draws a projected fill dashed and a pending fill lighter, each through a CSS variable", () => {
    const html = (dataState: "projected" | "pending") =>
      renderToString(<BigNumber value={315} color="#0a7" meter={{ max: 500, dataState }} />)
    expect(html("projected")).toContain("data-meter-state=\"projected\"")
    expect(html("projected")).toContain(
      "width:63%;height:100%;background:var(--semiotic-data-state-projected-ink, " +
      "repeating-linear-gradient(90deg, #0a7 0 4px, transparent 4px 8px))",
    )
    expect(html("pending")).toContain(
      "background:var(--semiotic-data-state-pending-ink, color-mix(in srgb, #0a7 50%, transparent))"
    )
  })

  it("takes the threshold color for the fill and borderColor for the track", () => {
    const { find } = mount({
      value: 315,
      meter: { max: 500, height: 6 },
      borderColor: "rgb(1, 2, 3)",
      thresholds: [{ at: 0, level: "warning" }],
    })
    expect(find("meter")!.style.background).toBe("rgb(1, 2, 3)")
    expect(find("meter")!.style.height).toBe("6px")
    expect(find("meter")!.style.borderRadius).toBe("3px")
    expect(find("meter-fill")!.getAttribute("style")).toContain("background: var(--semiotic-warning, currentColor)")
  })

  it("transitions the fill width over 300 ms", () => {
    const { find, rerender } = mount({ value: 100, meter: { max: 500 } })
    expect(find("meter-fill")!.style.transition).toBe("width 300ms ease-out")
    rerender(<BigNumber value={400} meter={{ max: 500 }} />)
    expect(find("meter-fill")!.style.width).toBe("80%")
  })

  it("adds the transition after mount, so server markup carries none", () => {
    const html = renderToString(<BigNumber value={100} meter={{ max: 500 }} />)
    expect(html).toContain("semiotic-bignumber__meter-fill")
    expect(html).not.toContain("transition:width")
  })

  it("drops the transition under prefers-reduced-motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }))
    const { find } = mount({ value: 100, meter: { max: 500 } })
    expect(find("meter-fill")!.style.width).toBe("20%")
    expect(find("meter-fill")!.style.transition).toBe("")
  })

  it("draws in tile and presentation modes only", () => {
    const props = { value: 315, meter: { max: 500 } }
    expect(mount({ ...props, mode: "tile" }).find("meter")).not.toBeNull()
    expect(mount({ ...props, mode: "presentation" }).find("meter")).not.toBeNull()
    const inline = mount({ ...props, mode: "inline" })
    expect(inline.find("meter")).toBeNull()
    expect(inline.root.getAttribute("aria-label")).toBe("315")
    expect(mount({ ...props, mode: "thumbnail" }).find("meter")).toBeNull()
  })

  it("draws nothing and warns once without a usable maximum", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const { find, root, rerender } = mount({ value: 315, label: "Seats", meter: true })
    expect(find("meter")).toBeNull()
    expect(root.getAttribute("aria-label")).toBe("Seats:, 315")
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("`meter` needs a maximum"))
    rerender(<BigNumber value={320} label="Seats" meter />)
    rerender(<BigNumber value={320} label="Seats" meter={{ max: 0 }} />)
    expect(find("meter")).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it("does not warn in a mode that ignores the meter, or when the meter is usable", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    mount({ value: 315, meter: true, mode: "inline" })
    mount({ value: 315, meter: true, target: { value: 500 } })
    mount({ value: 315, meter: { max: 500 } })
    expect(warn).not.toHaveBeenCalled()
  })
})

describe("BigNumber labelPosition", () => {
  const order = (root: HTMLElement) => [...root.children].map((child) => child.className.split(" ")[0])

  it("stacks the label and caption above the value by default", () => {
    const { root, find } = mount({ value: 315, label: "Seats", caption: "This week", meter: { max: 500 } })
    expect(order(root)).toEqual(["semiotic-bignumber__header", "semiotic-bignumber__value", "semiotic-bignumber__meter"])
    expect(find("header")!.className).toBe("semiotic-bignumber__header")
    expect(find("header")!.style.flexDirection).toBe("column")
  })

  it("puts the label and caption in one row below the value and meter", () => {
    const { root, find } = mount({
      value: 315,
      label: "Seats",
      caption: "This week",
      meter: { max: 500 },
      comparison: { value: 300, label: "vs last week" },
      labelPosition: "bottom",
    })
    expect(order(root)).toEqual([
      "semiotic-bignumber__value",
      "semiotic-bignumber__meter",
      "semiotic-bignumber__header",
      "semiotic-bignumber__delta",
    ])
    const header = find("header")!
    expect(header.className).toBe("semiotic-bignumber__header semiotic-bignumber__header--bottom")
    expect(header.style.flexDirection).toBe("")
    expect(header.style.justifyContent).toBe("space-between")
    expect(header.style.alignSelf).toBe("stretch")
    expect([...header.children].map((child) => child.textContent)).toEqual(["Seats", "This week"])
    expect(find("caption")!.style.marginLeft).toBe("auto")
    // The label still leads the accessible sentence.
    expect(root.getAttribute("aria-label")).toMatch(/^Seats:, 315/)
  })

  it("keeps a lone caption at the right of the bottom row", () => {
    const { find } = mount({ value: 315, caption: "This week", labelPosition: "bottom" })
    expect(find("label")).toBeNull()
    expect(find("caption")!.style.marginLeft).toBe("auto")
  })

  it("moves a headerSlot with it", () => {
    const { root, getByTestId } = mount({
      value: 315,
      labelPosition: "bottom",
      headerSlot: <em data-testid="custom-header">Seats in use</em>,
    })
    expect(order(root)).toEqual(["semiotic-bignumber__value", "semiotic-bignumber__header"])
    expect(getByTestId("custom-header").parentElement!.className).toContain("semiotic-bignumber__header--bottom")
  })

  it("leaves inline and thumbnail modes without a header", () => {
    expect(mount({ value: 315, label: "Seats", labelPosition: "bottom", mode: "inline" }).find("header")).toBeNull()
    expect(mount({ value: 315, label: "Seats", labelPosition: "bottom", mode: "thumbnail" }).find("header")).toBeNull()
  })
})

describe("BigNumber default markup", () => {
  it("is unchanged apart from the value's themable weight", () => {
    const html = renderToString(
      <BigNumber value={1284.5} format="currency" label="Spend" caption="This week" target={{ value: 2000 }} />,
    )
    expect(html).toContain(
      "<div class=\"semiotic-bignumber__header\" style=\"display:flex;flex-direction:column;gap:2px;" +
      "margin-bottom:6px;padding-right:0\"><span class=\"semiotic-bignumber__label\" style=\"font-size:13px;" +
      "color:var(--semiotic-text-secondary, #6b7280);font-weight:500;letter-spacing:0.2px\">Spend</span>" +
      "<span class=\"semiotic-bignumber__caption\" style=\"font-size:11px;" +
      "color:var(--semiotic-text-secondary, #9ca3af)\">This week</span></div>",
    )
    expect(html).toContain("<span class=\"semiotic-bignumber__value-text\">$1,284.50</span>")
    expect(html).not.toContain("semiotic-bignumber__meter")
  })
})
