import { describe, expect, it } from "vitest"
import { renderChart, renderChartWithEvidence } from "./renderToStaticSVG"

const base = { value: 313.4, label: "Past peak", caption: "at 08:39", width: 320, height: 140 }
const render = (props: Record<string, unknown>) => renderChart("BigNumber", { ...base, ...props })
const attr = (markup: string, pattern: RegExp) => Number(pattern.exec(markup)?.[1])

describe("BigNumber fraction in static SVG", () => {
  it("draws the decimal part in the secondary color, inside the one value mark", () => {
    const svg = render({ fraction: "muted", precision: 1 })
    expect(svg).toMatch(/data-mark-type="value"[^>]*>313<tspan fill="[^"]+" data-part="fraction">\.4<\/tspan><\/text>/)
    expect(renderChartWithEvidence("BigNumber", { ...base, fraction: "muted", precision: 1 }).evidence.markCount).toBe(1)
  })

  it("leaves the prefix, suffix and grouping separators alone", () => {
    const svg = render({ value: 1284.5, fraction: "muted", precision: 2, prefix: "$", suffix: " MB/s" })
    expect(svg).toContain('>$1,284<tspan')
    expect(svg).toMatch(/data-part="fraction">\.5<\/tspan> MB\/s<\/text>/)
  })

  it("follows the locale's separator", () => {
    const svg = render({ value: 1284.5, fraction: "muted", precision: 1, locale: "de-DE" })
    expect(svg).toMatch(/data-part="fraction">,5<\/tspan>/)
  })

  it("is plain text without the prop, or for a whole number", () => {
    expect(render({ precision: 1 })).not.toContain("<tspan")
    expect(render({ value: 313, fraction: "muted", precision: 0 })).not.toContain("<tspan")
  })
})

describe("BigNumber meter in static SVG", () => {
  it("draws a track and a fill for the share of the maximum", () => {
    const svg = render({ value: 250, meter: { max: 500 } })
    expect(svg).toContain('data-part="meter"')
    // 320 wide with 16 px padding: a 288 px track, half filled.
    expect(svg).toMatch(/<rect x="16" y="[\d.]+" width="288" height="2" rx="1"/)
    expect(svg).toMatch(/<rect x="16" y="[\d.]+" width="144" height="2" rx="1"/)
    expect(svg).not.toContain('data-part="meter-over"')
  })

  it("fills toward the target when no maximum is given, and says so once", () => {
    const svg = render({ value: 250, meter: true, target: { value: 1000 } })
    expect(svg).toMatch(/<rect x="16" y="[\d.]+" width="72" height="2"/)
    // The target sentence is there once; the meter does not repeat it.
    expect(svg.match(/25% of 1,000/g)).toHaveLength(2) // aria-label and the detail row
  })

  it("speaks the meter's reading when there is no target", () => {
    const svg = render({ value: 315, meter: { max: 500 } })
    expect(svg).toMatch(/aria-label="[^"]*63% of 500/)
  })

  it("fills the bar and caps it in the danger color past the maximum", () => {
    const svg = render({ value: 620, meter: { max: 500 } })
    // Track and fill are both the full 288 px.
    expect(svg.match(/<rect x="16" y="[\d.]+" width="288" height="2" rx="1"/g)).toHaveLength(2)
    expect(svg).toContain('data-part="meter-over"')
    expect(svg).toMatch(/124% of 500/)
  })

  it("draws a projected fill dashed and a pending one at half strength", () => {
    const projected = render({ value: 250, meter: { max: 500, dataState: "projected" } })
    expect(projected).toContain('data-meter-state="projected"')
    expect(projected).toContain('stroke-dasharray="4 4"')
    const pending = render({ value: 250, meter: { max: 500, dataState: "pending" } })
    expect(pending).toContain('fill-opacity="0.5"')
  })

  it("takes its own fill color, leaving the value's color alone", () => {
    const svg = render({ value: 250, color: "#111827", meter: { max: 500, color: "#2563eb" } })
    expect(svg).toMatch(/<rect x="16" y="[\d.]+" width="144" height="2" rx="1" fill="#2563eb"/)
    expect(svg).toMatch(/fill="#111827" data-mark-type="value"/)
  })

  it("honors height, and a minimum", () => {
    const svg = render({ value: 300, meter: { min: 100, max: 500, height: 4 } })
    expect(svg).toMatch(/<rect x="16" y="[\d.]+" width="144" height="4" rx="2"/)
    expect(svg).toMatch(/50% of the range 100 to 500/)
  })

  it("draws nothing without a usable maximum, or in the compact modes", () => {
    expect(render({ value: 250, meter: true })).not.toContain('data-part="meter"')
    expect(render({ value: 250, meter: { max: 0 } })).not.toContain('data-part="meter"')
    expect(render({ value: 250, meter: { max: 500 }, mode: "inline" })).not.toContain('data-part="meter"')
    expect(render({ value: 250, meter: { max: 500 }, mode: "thumbnail" })).not.toContain('data-part="meter"')
  })
})

describe("BigNumber labelPosition in static SVG", () => {
  const yOf = (svg: string, text: string) => attr(svg, new RegExp(`<text[^>]* y="([\\d.]+)"[^>]*>${text}<`))
  const valueY = (svg: string) => attr(svg, /<text[^>]* y="([\d.]+)"[^>]*data-mark-type="value"/)

  it("puts the label and caption above the value by default", () => {
    const svg = render({})
    expect(yOf(svg, "Past peak")).toBeLessThan(valueY(svg))
    expect(yOf(svg, "at 08:39")).toBeLessThan(valueY(svg))
  })

  it("puts them in one row below the value, label left and caption right", () => {
    const svg = render({ labelPosition: "bottom" })
    expect(yOf(svg, "Past peak")).toBeGreaterThan(valueY(svg))
    expect(yOf(svg, "at 08:39")).toBe(yOf(svg, "Past peak"))
    expect(svg).toMatch(/<text x="16" y="[\d.]+" text-anchor="start"[^>]*>Past peak</)
    expect(svg).toMatch(/<text x="304" y="[\d.]+" text-anchor="end"[^>]*>at 08:39</)
  })

  it("stacks value, meter, label row and detail without overlap", () => {
    const svg = render({ labelPosition: "bottom", meter: { max: 500 }, comparison: { value: 300, label: "yesterday" } })
    const meterY = attr(svg, /data-part="meter"[^>]*><rect x="16" y="([\d.]+)"/)
    const labelY = yOf(svg, "Past peak")
    const detailY = attr(svg, /<text[^>]* y="([\d.]+)"[^>]*>[^<]*yesterday/)
    expect(meterY).toBeGreaterThan(valueY(svg))
    expect(labelY).toBeGreaterThan(meterY + 2)
    expect(detailY).toBeGreaterThan(labelY)
    expect(detailY).toBeLessThanOrEqual(140 - 16)
  })
})
