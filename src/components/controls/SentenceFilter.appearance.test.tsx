import * as React from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import {
  SentenceFilter,
  type SentenceFilterDefinition,
  type SentenceFilterProps,
} from "./SentenceFilter"

const horizon: SentenceFilterDefinition = { type: "number", label: "Horizon", min: 1, max: 12 }
const region: SentenceFilterDefinition = {
  type: "select",
  label: "Region",
  options: [{ value: "west", label: "West" }, { value: "east", label: "East" }],
}
const ACCENT = "var(--sentence-filter-accent, var(--semiotic-primary, #4e79a7))"

function renderSentence(props: Partial<SentenceFilterProps> = {}) {
  return render(
    <SentenceFilter
      sentence="Next {horizon} months in {region}"
      defaultFilters={{ horizon: 6, region: "west" }}
      definitions={{ horizon, region }}
      {...props}
    />,
  )
}

/** The inline style React writes for the first element matching `open`, e.g. `<button`. */
function serverStyle(element: React.ReactElement, key: string): string {
  const html = renderToString(element)
  const tag = html.split("<").find((part) => part.includes(`data-sentence-filter-key="${key}"`))
  const style = tag?.match(/style="([^"]*)"/)?.[1]
  if (style === undefined) throw new Error(`no styled element for ${key}`)
  return style.replace(/&#x27;/g, "'")
}

describe("SentenceFilter appearance", () => {
  it("keeps the default underline markup exactly as it was", () => {
    const element = (
      <SentenceFilter
        sentence="Next {horizon} months"
        filters={{ horizon: 6 }}
        definitions={{ horizon }}
        id="s"
      />
    )
    expect(renderToString(element)).toContain(
      "<button type=\"button\" aria-haspopup=\"dialog\" aria-expanded=\"false\"" +
      " aria-label=\"Horizon: 6. Activate to change.\" data-sentence-filter-key=\"horizon\"" +
      " data-sentence-filter-type=\"number\" style=\"appearance:none;display:inline;min-width:24px;" +
      "padding:0.35em 0.12em;margin:-0.35em 0;color:var(--sentence-filter-accent, var(--semiotic-primary, #4e79a7));" +
      "background-color:transparent;border:0;" +
      "border-bottom:var(--sentence-filter-underline-thickness, 0.09em) solid currentColor;border-radius:2px;" +
      "outline:2px solid transparent;outline-offset:2px;font:inherit;font-weight:600;line-height:inherit;" +
      "text-align:inherit;cursor:pointer;opacity:1\">6</button>",
    )
  })

  it("draws every value as a pill with a caret when appearance is pill", () => {
    renderSentence({ appearance: "pill" })
    const pill = screen.getByRole("button", { name: /Horizon: 6/ })
    expect(pill).toHaveAttribute("data-sentence-filter-appearance", "pill")
    expect(pill.style.display).toBe("inline-block")
    expect(pill.style.padding).toBe("0px 10px")
    expect(pill.style.margin).toBe("0px 1px")
    expect(pill.style.fontWeight).toBe("400")
    expect(pill.style.fontSize).toBe("0.88em")
    expect(pill.style.lineHeight).toBe("1.55")
    expect(pill.style.verticalAlign).toBe("1px")
    expect(pill.getAttribute("style")).not.toContain("border-bottom")
    const caret = pill.querySelector("[data-sentence-filter-caret]")
    expect(caret).toHaveTextContent("▾")
    expect(caret).toHaveAttribute("aria-hidden", "true")
    // The caret is decoration: the accessible name is still the label and value.
    expect(pill).toHaveAccessibleName("Horizon: 6. Activate to change.")
    expect(screen.getAllByRole("button").every((button) => button.dataset.sentenceFilterAppearance === "pill")).toBe(true)
  })

  it("writes the neutral pill surface in the sentence's own text color", () => {
    const style = serverStyle(
      <SentenceFilter sentence="{horizon}" filters={{ horizon: 6 }} definitions={{ horizon }} appearance="pill" />,
      "horizon",
    )
    expect(style).toBe(
      "appearance:none;display:inline-block;padding:0 10px;margin:0 1px;" +
      "color:var(--sentence-filter-pill-color, inherit);" +
      "background:var(--sentence-filter-pill-background, color-mix(in srgb, currentColor 9%, transparent));" +
      "border:0;border-radius:var(--sentence-filter-pill-radius, 14px);outline:2px solid transparent;" +
      "outline-offset:2px;font:inherit;font-size:0.88em;font-weight:400;line-height:1.55;vertical-align:1px;" +
      "text-align:inherit;cursor:pointer;opacity:1",
    )
  })

  it("lets one definition override the sentence appearance", () => {
    renderSentence({ definitions: { horizon: { ...horizon, appearance: "pill" }, region } })
    expect(screen.getByRole("button", { name: /Horizon: 6/ })).toHaveAttribute("data-sentence-filter-appearance", "pill")
    const underlined = screen.getByRole("button", { name: /Region: West/ })
    expect(underlined).not.toHaveAttribute("data-sentence-filter-appearance")
    expect(underlined.style.display).toBe("inline")
    expect(underlined.querySelector("[data-sentence-filter-caret]")).toBeNull()

    renderSentence({ appearance: "pill", definitions: { horizon, region: { ...region, appearance: "underline" } } })
    expect(screen.getAllByRole("button", { name: /Region: West/ })[1].style.display).toBe("inline")
  })

  it("keeps hover, open, and focus visible on a pill", () => {
    const element = (active: Partial<SentenceFilterProps>) => (
      <SentenceFilter sentence="{horizon}" filters={{ horizon: 6 }} definitions={{ horizon }} appearance="pill" {...active} />
    )
    renderSentence({ appearance: "pill" })
    const pill = screen.getByRole("button", { name: /Horizon: 6/ })
    const resting = pill.getAttribute("style")
    expect(serverStyle(element({}), "horizon")).toContain("--sentence-filter-pill-background")

    fireEvent.mouseEnter(pill)
    expect(pill.getAttribute("style")).not.toBe(resting)
    expect(pill.getAttribute("style")).toContain("--sentence-filter-pill-hover-background")
    fireEvent.mouseLeave(pill)
    expect(pill.getAttribute("style")).toBe(resting)

    fireEvent.click(pill)
    expect(pill).toHaveAttribute("aria-expanded", "true")
    expect(pill.getAttribute("style")).toContain("--sentence-filter-pill-hover-background")
    fireEvent.keyDown(document, { key: "Escape" })

    fireEvent.focus(pill)
    expect(pill.style.outline).toBe("2px solid var(--sentence-filter-focus-color, currentColor)")
    fireEvent.blur(pill)
    expect(pill.style.outline).toBe("2px solid transparent")
  })

  it("drops the caret from a read-only pill and dims a disabled one", () => {
    const { rerender } = renderSentence({ appearance: "pill", readOnly: true })
    expect(document.querySelector("[data-sentence-filter-caret]")).toBeNull()
    rerender(
      <SentenceFilter
        sentence="Next {horizon} months in {region}"
        defaultFilters={{ horizon: 6, region: "west" }}
        definitions={{ horizon, region }}
        appearance="pill"
        disabled
      />,
    )
    const pill = screen.getByRole("button", { name: /Horizon: 6/ })
    expect(pill).toBeDisabled()
    expect(pill.style.opacity).toBe("0.6")
    expect(pill.style.cursor).toBe("default")
  })

  it("restyles cleanly when the appearance changes on a mounted sentence", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const { rerender } = renderSentence({ appearance: "pill" })
    const props = {
      sentence: "Next {horizon} months in {region}",
      defaultFilters: { horizon: 6, region: "west" },
      definitions: { horizon, region },
    }
    rerender(<SentenceFilter {...props} appearance="underline" />)
    const underlined = screen.getByRole("button", { name: /Horizon: 6/ })
    // `font: inherit` is all that sets the size; the pill's 0.88em is gone.
    expect(underlined.style.fontSize).toBe("inherit")
    expect(underlined.style.fontWeight).toBe("600")
    expect(underlined.getAttribute("style")).toMatch(
      /border-bottom: var\(--sentence-filter-underline-thickness, 0\.09em\) solid currentcolor;/i,
    )
    rerender(<SentenceFilter {...props} appearance="pill" />)
    expect(screen.getByRole("button", { name: /Horizon: 6/ }).style.fontSize).toBe("0.88em")
    // React logs an error when a style update leaves shorthand and longhand in conflict.
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it("returns focus to a trigger that remounted while its editor was open", () => {
    const props = { sentence: "{horizon}", defaultFilters: { horizon: 6 }, definitions: { horizon } }
    const { rerender } = render(<SentenceFilter {...props} />)
    fireEvent.click(screen.getByRole("button", { name: /Horizon: 6/ }))
    expect(screen.getByRole("dialog", { name: "Horizon" })).toBeInTheDocument()
    rerender(<SentenceFilter {...props} appearance="pill" />)
    expect(screen.getByRole("dialog", { name: "Horizon" })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: "Escape" })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    const pill = screen.getByRole("button", { name: /Horizon: 6/ })
    expect(pill).toHaveAttribute("data-sentence-filter-appearance", "pill")
    expect(pill).toHaveFocus()
  })
})

describe("SentenceFilter data states", () => {
  const withState = (dataState: SentenceFilterDefinition["dataState"], extra: Partial<SentenceFilterProps> = {}) => (
    <SentenceFilter
      sentence="{horizon}"
      filters={{ horizon: 6 }}
      definitions={{ horizon: { ...horizon, dataState } }}
      appearance="pill"
      {...extra}
    />
  )

  it("tints a pending pill with the accent, through a CSS variable a page can override", () => {
    const style = serverStyle(withState("pending"), "horizon")
    expect(style).toContain(
      `background:var(--semiotic-data-state-pending-background, color-mix(in srgb, ${ACCENT} 13%, transparent));` +
      "border:var(--semiotic-data-state-pending-border, 0);"
    )
    expect(style).toContain("padding:0 10px;")
  })

  it("draws a projected pill as a lighter tint with a dashed outline in the accent", () => {
    const style = serverStyle(withState("projected"), "horizon")
    expect(style).toContain(
      `background:var(--semiotic-data-state-projected-background, color-mix(in srgb, ${ACCENT} 8%, transparent));` +
      `border:var(--semiotic-data-state-projected-border, 1px dashed ${ACCENT});`,
    )
    expect(style).toContain("padding:0 9px;")
  })

  it("uses the definition's accent for the tone and marks the state on the element", () => {
    const element = (
      <SentenceFilter
        sentence="{horizon}"
        filters={{ horizon: 6 }}
        definitions={{ horizon: { ...horizon, dataState: "projected", accent: "#b45309" } }}
        appearance="pill"
      />
    )
    expect(serverStyle(element, "horizon")).toContain("1px dashed #b45309)")
    render(element)
    expect(screen.getByRole("button", { name: /Horizon: 6/ })).toHaveAttribute("data-sentence-filter-data-state", "projected")
  })

  it("treats settled like an unset state", () => {
    expect(serverStyle(withState("settled"), "horizon")).toBe(serverStyle(withState(undefined), "horizon"))
  })

  it("dashes the underline of a projection in the underline appearance", () => {
    const projected = serverStyle(withState("projected", { appearance: "underline" }), "horizon")
    const pending = serverStyle(withState("pending", { appearance: "underline" }), "horizon")
    expect(projected).toContain("border-bottom:var(--sentence-filter-underline-thickness, 0.09em) dashed currentColor;")
    expect(pending).toContain("border-bottom:var(--sentence-filter-underline-thickness, 0.09em) solid currentColor;")
  })

  it("moves between states on a mounted pill without a style conflict", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const { rerender } = render(withState("projected"))
    const pill = screen.getByRole("button", { name: /Horizon: 6/ })
    expect(pill.getAttribute("style")).toContain("--semiotic-data-state-projected-border")
    expect(pill.style.padding).toBe("0px 9px")
    rerender(withState("pending"))
    const pending = pill.getAttribute("style")
    expect(pending).toContain("--semiotic-data-state-pending-background")
    expect(pending).not.toContain("projected")
    expect(pill.style.padding).toBe("0px 10px")
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })
})

describe("SentenceFilter computed values", () => {
  const projected: SentenceFilterDefinition = {
    type: "value",
    label: "Projected demand",
    dataState: "projected",
    formatValue: (value) => `${Number(value).toLocaleString("en-US")} MW`,
    getAccessibleValue: (value) => `${value} megawatts`,
  }
  const sentence = "Next {horizon} months: {projected}."

  it("renders a computed value as text, not a button, and includes it in the spoken sentence", () => {
    const onChange = vi.fn()
    const onObservation = vi.fn()
    render(
      <SentenceFilter
        sentence={sentence}
        defaultFilters={{ horizon: 6, projected: 1284 }}
        definitions={{ horizon, projected }}
        appearance="pill"
        onChange={onChange}
        onObservation={onObservation}
      />,
    )
    const value = document.querySelector<HTMLElement>("[data-sentence-filter-key='projected']")!
    expect(value.tagName).toBe("SPAN")
    expect(value).toHaveAttribute("data-sentence-filter-type", "value")
    expect(value).toHaveTextContent("1,284 MW")
    expect(value.style.cursor).toBe("default")
    expect(value.querySelector("[data-sentence-filter-caret]")).toBeNull()
    expect(screen.getAllByRole("button")).toHaveLength(1)
    expect(screen.getByRole("group")).toHaveAccessibleName("Next 6 months: 1284 megawatts.")

    fireEvent.click(value)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
    expect(onObservation).not.toHaveBeenCalled()
  })

  it("reads an authored spoken value in place of the visible one", () => {
    const { container } = render(
      <SentenceFilter as="p" sentence={sentence} filters={{ horizon: 6, projected: 1284 }} definitions={{ horizon, projected }} />,
    )
    const value = container.querySelector("[data-sentence-filter-key='projected']")!
    expect(value.querySelector("[aria-hidden='true']")).toHaveTextContent("1,284 MW")
    expect(value).toHaveTextContent("1,284 MW1284 megawatts")
  })

  it("is a button without a popup when it can be activated, from pointer and keyboard", () => {
    const onActivate = vi.fn()
    const onChange = vi.fn()
    const onOpenChange = vi.fn()
    render(
      <SentenceFilter
        sentence={sentence}
        filters={{ horizon: 6, projected: 1284 }}
        definitions={{ horizon, projected: { ...projected, onActivate, activateLabel: "Pin on the chart" } }}
        appearance="pill"
        onChange={onChange}
        onOpenChange={onOpenChange}
      />,
    )
    const button = screen.getByRole("button", { name: "Projected demand: 1284 megawatts. Pin on the chart" })
    expect(button.tagName).toBe("BUTTON")
    expect(button).toHaveAttribute("type", "button")
    expect(button).not.toHaveAttribute("aria-haspopup")
    expect(button).not.toHaveAttribute("aria-expanded")
    expect(button.querySelector("[data-sentence-filter-caret]")).toBeNull()

    fireEvent.click(button, { detail: 1 })
    expect(onActivate).toHaveBeenCalledTimes(1)
    // Enter and Space on a native button arrive as a click with detail 0.
    button.focus()
    expect(button).toHaveFocus()
    fireEvent.click(button, { detail: 0 })
    expect(onActivate).toHaveBeenCalledTimes(2)

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it("names an activatable value without an activate label by its label and value", () => {
    render(
      <SentenceFilter
        sentence="{projected}"
        filters={{ projected: 1284 }}
        definitions={{ projected: { ...projected, onActivate: () => undefined } }}
      />,
    )
    expect(screen.getByRole("button")).toHaveAccessibleName("Projected demand: 1284 megawatts")
  })

  it("ignores readOnly and respects disabled", () => {
    const onActivate = vi.fn()
    const definitions = { horizon, projected: { ...projected, onActivate } }
    const filters = { horizon: 6, projected: 1284 }
    const { rerender } = render(<SentenceFilter sentence={sentence} filters={filters} definitions={definitions} readOnly />)
    const button = screen.getByRole("button", { name: /Projected demand/ })
    expect(button).toBeEnabled()
    expect(screen.getByRole("button", { name: /Horizon: 6/ })).toBeDisabled()
    fireEvent.click(button)
    expect(onActivate).toHaveBeenCalledTimes(1)

    rerender(<SentenceFilter sentence={sentence} filters={filters} definitions={definitions} disabled />)
    expect(screen.getByRole("button", { name: /Projected demand/ })).toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: /Projected demand/ }))
    expect(onActivate).toHaveBeenCalledTimes(1)

    rerender(
      <SentenceFilter
        sentence={sentence}
        filters={filters}
        definitions={{ horizon, projected: { ...projected, onActivate, disabled: true } }}
      />,
    )
    expect(screen.getByRole("button", { name: /Projected demand/ })).toBeDisabled()
    expect(screen.getByRole("button", { name: /Horizon: 6/ })).toBeEnabled()
  })

  it("underlines a text value only when it is projected", () => {
    const element = (dataState: SentenceFilterDefinition["dataState"]) => (
      <SentenceFilter
        sentence="{projected}"
        filters={{ projected: 1284 }}
        definitions={{ projected: { type: "value", label: "Projected demand", dataState } }}
      />
    )
    expect(serverStyle(element("settled"), "projected")).toContain("border:0;border-bottom:0;")
    expect(serverStyle(element("projected"), "projected")).toContain(
      "border-bottom:var(--sentence-filter-underline-thickness, 0.09em) dashed currentColor;",
    )
  })

  it("closes an open editor when its definition becomes a computed value", () => {
    const onOpenChange = vi.fn()
    const props = { sentence: "{horizon}", filters: { horizon: 6 }, onOpenChange }
    const { rerender } = render(<SentenceFilter {...props} definitions={{ horizon }} />)
    fireEvent.click(screen.getByRole("button", { name: /Horizon: 6/ }))
    expect(screen.getByRole("dialog", { name: "Horizon" })).toBeInTheDocument()
    rerender(<SentenceFilter {...props} definitions={{ horizon: { type: "value", label: "Horizon" } }} />)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    expect(onOpenChange).toHaveBeenLastCalledWith(null)
  })

  it("shows a dash and says no value while a computed value is not ready", () => {
    render(
      <SentenceFilter
        sentence="Projected {projected}"
        filters={{ projected: null }}
        definitions={{ projected: { type: "value", label: "Projected demand" } }}
      />,
    )
    expect(document.querySelector("[data-sentence-filter-key='projected']")).toHaveTextContent("—")
    expect(screen.getByRole("group")).toHaveAccessibleName("Projected no value")
  })
})
