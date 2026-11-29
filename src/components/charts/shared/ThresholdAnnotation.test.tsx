import { describe, expect, it } from "vitest"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { scaleLinear } from "d3-scale"
import { ThresholdAnnotation } from "./ThresholdAnnotation"
import { AnnotationLabel, estimateLabelWidth, labelBackgroundPadding } from "./AnnotationLabel"
import { createDefaultAnnotationRules } from "./annotationRules"
import { findAnnotationFieldTypos } from "./annotationFieldKeys"
import { renderChart } from "../../server/renderToStaticSVG"
import type { AnnotationContext } from "../../realtime/types"
import type { Datum } from "./datumTypes"

const WIDTH = 300
const HEIGHT = 200
const ORANGE = "#f97316"

/** Render one threshold the way the browser rules call it and read its parts. */
function draw(ann: Datum, position: number, vertical: boolean, props: Partial<Parameters<typeof ThresholdAnnotation>[0]> = {}) {
  const markup = renderToStaticMarkup(
    <svg>
      <ThresholdAnnotation ann={ann} position={position} vertical={vertical} width={WIDTH} height={HEIGHT} color={ORANGE} bold {...props} />
    </svg>,
  )
  const svg = new DOMParser().parseFromString(markup, "image/svg+xml")
  const number = (element: Element | null, name: string) => Number(element?.getAttribute(name))
  const line = svg.querySelector("line")!
  const text = svg.querySelector("text")
  const rect = svg.querySelector("rect")
  return {
    markup,
    line: { x1: number(line, "x1"), y1: number(line, "y1"), x2: number(line, "x2"), y2: number(line, "y2") },
    text,
    textAt: { x: number(text, "x"), y: number(text, "y") },
    rect,
    box: { x: number(rect, "x"), y: number(rect, "y"), width: number(rect, "width"), height: number(rect, "height"), rx: number(rect, "rx") },
  }
}

describe("ThresholdAnnotation defaults", () => {
  it("draws a y-threshold exactly as before", () => {
    expect(draw({ type: "y-threshold", label: "Capacity 42" }, 120, false).markup).toBe(
      "<svg><g><line x1=\"0\" y1=\"120\" x2=\"300\" y2=\"120\" stroke=\"#f97316\" stroke-width=\"1.5\" stroke-dasharray=\"6,3\"></line>" +
      "<text x=\"296\" y=\"116\" text-anchor=\"end\" fill=\"#f97316\" font-size=\"12\" font-weight=\"bold\" " +
      "style=\"stroke:var(--semiotic-bg, #ffffff);stroke-width:3;paint-order:stroke\">Capacity 42</text></g></svg>",
    )
  })

  it("draws an x-threshold exactly as before", () => {
    expect(draw({ type: "x-threshold", label: "Capacity 42" }, 120, true).markup).toBe(
      "<svg><g><line x1=\"120\" y1=\"0\" x2=\"120\" y2=\"200\" stroke=\"#f97316\" stroke-width=\"1.5\" stroke-dasharray=\"6,3\"></line>" +
      "<text x=\"124\" y=\"16\" text-anchor=\"start\" fill=\"#f97316\" font-size=\"12\" font-weight=\"bold\" " +
      "style=\"stroke:var(--semiotic-bg, #ffffff);stroke-width:3;paint-order:stroke\">Capacity 42</text></g></svg>",
    )
  })

  it("draws a boxed label exactly as before", () => {
    expect(draw({ type: "x-threshold", label: "Capacity 42", labelPosition: "bottom", labelBackground: "box" }, 290, true).markup).toBe(
      "<svg><g><line x1=\"290\" y1=\"0\" x2=\"290\" y2=\"200\" stroke=\"#f97316\" stroke-width=\"1.5\" stroke-dasharray=\"6,3\"></line>" +
      "<g><rect x=\"200.8\" y=\"183.4\" width=\"91.2\" height=\"18\" rx=\"3\" ry=\"3\" fill=\"#ffffff\" fill-opacity=\"0.85\" " +
      "style=\"fill:var(--semiotic-bg, #ffffff)\"></rect><text x=\"286\" y=\"196\" text-anchor=\"end\" fill=\"#f97316\" " +
      "font-size=\"12\" font-weight=\"bold\">Capacity 42</text></g></g></svg>",
    )
  })

  it("keeps the server caller's label size and halo when the annotation sets neither", () => {
    const { text } = draw({ type: "y-threshold", label: "Capacity" }, 120, false, {
      fontSize: 11, background: { type: "halo", fill: "#101010" }, labelGap: 6,
    })
    expect(text!.getAttribute("font-size")).toBe("11")
    expect(text!.getAttribute("style")).toBe("stroke:#101010;stroke-width:3;paint-order:stroke")
    expect(text!.getAttribute("y")).toBe("114")
  })
})

describe("ThresholdAnnotation labelPosition end", () => {
  it("starts a y-threshold label 5 px past the right edge, centered on the line", () => {
    const { text, textAt, line, rect } = draw({ type: "y-threshold", label: "Capacity", labelPosition: "end" }, 120, false)
    expect(textAt).toEqual({ x: WIDTH + 5, y: 120 })
    expect(text!.getAttribute("text-anchor")).toBe("start")
    expect(text!.getAttribute("dominant-baseline")).toBe("central")
    expect(line).toEqual({ x1: 0, y1: 120, x2: WIDTH, y2: 120 })
    expect(rect).toBeNull()
  })

  it("centers an x-threshold label on the line 22 px above the plot and raises the line 8 px", () => {
    const { text, textAt, line } = draw({ type: "x-threshold", label: "Now", labelPosition: "end" }, 120, true)
    expect(textAt).toEqual({ x: 120, y: -22 })
    expect(text!.getAttribute("text-anchor")).toBe("middle")
    expect(text!.getAttribute("dominant-baseline")).toBe("central")
    expect(line).toEqual({ x1: 120, y1: -8, x2: 120, y2: HEIGHT })
  })

  it("keeps an x-threshold end label within the plot's horizontal span", () => {
    const half = estimateLabelWidth("Deploy freeze", 12) / 2
    expect(draw({ type: "x-threshold", label: "Deploy freeze", labelPosition: "end" }, 3, true).textAt.x).toBe(half)
    expect(draw({ type: "x-threshold", label: "Deploy freeze", labelPosition: "end" }, 299, true).textAt.x).toBe(WIDTH - half)
    // The line itself stays on the value.
    expect(draw({ type: "x-threshold", label: "Deploy freeze", labelPosition: "end" }, 299, true).line.x1).toBe(299)
  })

  it("centers a label wider than the plot", () => {
    const { textAt } = draw({ type: "x-threshold", label: "A label much longer than this narrow plot can hold", labelPosition: "end" }, 20, true)
    expect(textAt.x).toBe(WIDTH / 2)
  })

  it("leaves the line alone when there is no label to meet", () => {
    const { line, text } = draw({ type: "x-threshold", labelPosition: "end" }, 120, true)
    expect(text).toBeNull()
    expect(line.y1).toBe(0)
  })

  it("keeps an end cap on the plot edge", () => {
    const { markup } = draw({ type: "x-threshold", label: "Now", labelPosition: "end", endCap: true }, 120, true)
    expect(markup).toContain("<circle class=\"semiotic-threshold-end-cap\" cx=\"120\" cy=\"0\"")
  })
})

describe("ThresholdAnnotation labelBackground tag", () => {
  const textWidth = estimateLabelWidth("Capacity", 12)

  it("draws a pill in the line color with the text in the plot background", () => {
    const { rect, box, text, textAt } = draw({ type: "y-threshold", label: "Capacity", labelBackground: "tag" }, 120, false)
    expect(textAt.x).toBeCloseTo(box.x + box.width / 2, 6)
    expect(text!.getAttribute("text-anchor")).toBe("middle")
    expect(rect!.getAttribute("fill")).toBe(ORANGE)
    expect(rect!.getAttribute("fill-opacity")).toBe("1")
    expect(box.height).toBe(18)
    expect(box.rx).toBe(9)
    expect(rect!.getAttribute("ry")).toBe("9")
    expect(box.width).toBeCloseTo(textWidth + 14, 6)
    // The CSS variable resolves through `style`; the attribute is its literal fallback.
    expect(text!.getAttribute("fill")).toBe("#fff")
    expect(text!.getAttribute("style")).toBe("fill:var(--semiotic-bg, #fff)")
    expect(text!.getAttribute("font-size")).toBe("12")
  })

  it("uses labelColor for the text when it is set", () => {
    const { text, rect } = draw({ type: "y-threshold", label: "Capacity", labelBackground: "tag", labelColor: "#1f2937" }, 120, false)
    expect(text!.getAttribute("fill")).toBe("#1f2937")
    expect(text!.hasAttribute("style")).toBe(false)
    expect(rect!.getAttribute("fill")).toBe(ORANGE)
  })

  it("takes the plot background a standalone renderer resolved", () => {
    // The server passes its theme background as the resolved halo fill.
    const { text } = draw({ type: "y-threshold", label: "Capacity", labelBackground: "tag" }, 120, false, {
      background: { type: "halo", fill: "#0b1220" },
    })
    expect(text!.getAttribute("fill")).toBe("#0b1220")
    expect(text!.hasAttribute("style")).toBe(false)
  })

  it.each([
    ["right", undefined],
    ["left", "left"],
    ["center", "center"],
  ])("keeps a y-threshold tag inside the plot and clear of the line on the %s", (_name, labelPosition) => {
    const { box } = draw({ type: "y-threshold", label: "Capacity", labelBackground: "tag", labelPosition }, 120, false)
    expect(box.x).toBeGreaterThanOrEqual(4 - 1e-9)
    expect(box.x + box.width).toBeLessThanOrEqual(WIDTH - 4 + 1e-9)
    expect(box.y + box.height).toBeLessThan(120)
  })

  it.each([
    ["top", undefined, 60],
    ["bottom", "bottom", 60],
    ["center", "center", 60],
    ["top, near the right edge", undefined, 280],
  ])("keeps an x-threshold tag inside the plot and beside the line at the %s", (_name, labelPosition, position) => {
    const { box } = draw({ type: "x-threshold", label: "Now", labelBackground: "tag", labelPosition }, position, true)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(HEIGHT)
    if (position > WIDTH * 0.6) expect(box.x + box.width).toBeCloseTo(position - 4, 6)
    else expect(box.x).toBeCloseTo(position + 4, 6)
  })

  it("accepts tag settings as an object", () => {
    const { box, rect, text } = draw(
      { type: "y-threshold", label: "Capacity", labelBackground: { type: "tag", fill: "#111827", padding: { x: 10, y: 5 } } },
      120,
      false,
    )
    expect(rect!.getAttribute("fill")).toBe("#111827")
    expect(box.height).toBe(22)
    expect(box.rx).toBe(11)
    expect(box.width).toBeCloseTo(textWidth + 20, 6)
    expect(text!.getAttribute("style")).toBe("fill:var(--semiotic-bg, #fff)")
  })
})

describe("ThresholdAnnotation end tags", () => {
  it("starts a y-threshold tag 5 px past the right edge, centered on the line", () => {
    const tagged = draw({ type: "y-threshold", label: "Capacity", labelPosition: "end", labelBackground: "tag" }, 120, false)
    const { box, textAt, text } = tagged
    expect(box.x).toBe(WIDTH + 5)
    expect(box.y + box.height / 2).toBe(120)
    // The text is centered in the pill, so both ends carry the same padding.
    expect(textAt.x).toBeCloseTo(box.x + box.width / 2, 6)
    expect(textAt.y).toBe(120)
    expect(text!.getAttribute("text-anchor")).toBe("middle")
  })

  it("centers an x-threshold tag above the plot, 5 px clear of the raised line", () => {
    const { box, line, textAt } = draw({ type: "x-threshold", label: "Now", labelPosition: "end", labelBackground: "tag" }, 120, true)
    expect(box.x + box.width / 2).toBeCloseTo(120, 6)
    expect(box.y + box.height / 2).toBe(-22)
    expect(line.y1 - (box.y + box.height)).toBe(5)
    expect(textAt.x).toBeCloseTo(120, 6)
    expect(textAt.y).toBe(-22)
  })

  it("clamps the whole tag, not only its text, to the plot span", () => {
    const left = draw({ type: "x-threshold", label: "Now", labelPosition: "end", labelBackground: "tag" }, 1, true)
    expect(left.box.x).toBeCloseTo(0, 6)
    const right = draw({ type: "x-threshold", label: "Now", labelPosition: "end", labelBackground: "tag" }, 299, true)
    expect(right.box.x + right.box.width).toBeCloseTo(WIDTH, 6)
  })
})

describe("ThresholdAnnotation labelFontSize", () => {
  it("sizes the label and its tag", () => {
    const { text, box } = draw({ type: "y-threshold", label: "Capacity", labelFontSize: 10, labelBackground: "tag" }, 120, false)
    expect(text!.getAttribute("font-size")).toBe("10")
    expect(box.height).toBe(16)
    expect(box.rx).toBe(8)
    expect(box.width).toBeCloseTo(estimateLabelWidth("Capacity", 10) + 14, 6)
  })

  it("overrides a caller's size and ignores a value that is not a positive number", () => {
    expect(draw({ type: "y-threshold", label: "Capacity", labelFontSize: 15 }, 120, false, { fontSize: 11 }).text!.getAttribute("font-size")).toBe("15")
    expect(draw({ type: "y-threshold", label: "Capacity", labelFontSize: 0 }, 120, false).text!.getAttribute("font-size")).toBe("12")
    expect(draw({ type: "y-threshold", label: "Capacity", labelFontSize: "big" }, 120, false).text!.getAttribute("font-size")).toBe("12")
  })

  it("is a known annotation field", () => {
    expect(findAnnotationFieldTypos([{ type: "y-threshold", value: 1, labelFontSize: 10 }])).toEqual([])
  })
})

describe("AnnotationLabel tag", () => {
  it("draws an opaque pill in the plot background when it has no fill of its own", () => {
    const markup = renderToStaticMarkup(
      <svg><AnnotationLabel x={50} y={40} text="Note" fill="#333" background={{ type: "tag" }} /></svg>,
    )
    expect(markup).toContain("rx=\"9\" ry=\"9\" fill=\"#ffffff\" fill-opacity=\"1\" style=\"fill:var(--semiotic-bg, #ffffff)\"")
    // Anchored at x=50 with 7 px of padding, the pill spans 43 to 85.8; its text is centered.
    expect(markup).toContain("<rect x=\"43\" ")
    expect(markup).toContain("<text x=\"64.4\" y=\"40\" text-anchor=\"middle\" fill=\"#333\" font-size=\"12\">Note</text>")
  })

  it("reports the padding of each backdrop", () => {
    expect(labelBackgroundPadding("halo")).toEqual({ x: 0, y: 0 })
    expect(labelBackgroundPadding("none")).toEqual({ x: 0, y: 0 })
    expect(labelBackgroundPadding("box")).toEqual({ x: 6, y: 3 })
    expect(labelBackgroundPadding({ type: "tag" })).toEqual({ x: 7, y: 3 })
    expect(labelBackgroundPadding({ type: "box", padding: 4 })).toEqual({ x: 4, y: 4 })
  })
})

describe("threshold end tags through the browser rules", () => {
  const rules = createDefaultAnnotationRules("xy")
  const context: AnnotationContext = {
    frameType: "xy",
    width: 400,
    height: 200,
    scales: {
      x: scaleLinear().domain([0, 100]).range([0, 400]),
      y: scaleLinear().domain([0, 100]).range([200, 0]),
    },
  }

  it("tags a y-threshold at its end", () => {
    const markup = renderToStaticMarkup(
      <svg>{rules({ type: "y-threshold", value: 75, label: "Capacity", color: "#dc2626", labelPosition: "end", labelBackground: "tag" }, 0, context)}</svg>,
    )
    expect(markup).toContain("<rect x=\"405\" y=\"41\" ")
    expect(markup).toContain("height=\"18\" rx=\"9\" ry=\"9\" fill=\"#dc2626\" fill-opacity=\"1\"")
    expect(markup).toContain("<text x=\"440.8\" y=\"50\" text-anchor=\"middle\" dominant-baseline=\"central\" fill=\"#fff\" font-size=\"12\" font-weight=\"bold\" style=\"fill:var(--semiotic-bg, #fff)\">Capacity</text>")
  })

  it("tags an x-threshold above the plot", () => {
    const markup = renderToStaticMarkup(
      <svg>{rules({ type: "x-threshold", value: 50, label: "Now", labelPosition: "end", labelBackground: "tag" }, 0, context)}</svg>,
    )
    expect(markup).toContain("<line x1=\"200\" y1=\"-8\" x2=\"200\" y2=\"200\"")
    expect(markup).toContain("<text x=\"200\" y=\"-22\" text-anchor=\"middle\" dominant-baseline=\"central\"")
    expect(markup).toContain(" y=\"-31\" ")
  })
})

describe("threshold end tags through renderChart", () => {
  const data = [{ x: 1, y: 10 }, { x: 2, y: 30 }, { x: 3, y: 20 }, { x: 4, y: 45 }]
  const annotations = [
    { type: "y-threshold", value: 40, label: "Capacity", color: "#dc2626", labelPosition: "end", labelBackground: "tag" },
    { type: "x-threshold", value: 3, label: "Now", color: "#2563eb", labelPosition: "end", labelBackground: "tag", labelFontSize: 11 },
  ]

  /** The annotation groups of a server-rendered chart, plus the plot they are drawn against. */
  function serverThresholds(theme?: string) {
    const svgText = renderChart("LineChart", {
      data,
      xAccessor: "x",
      yAccessor: "y",
      width: 480,
      height: 300,
      margin: { top: 48, right: 96, bottom: 40, left: 48 },
      annotations,
      ...(theme ? { theme } : {}),
    })
    const svg = new DOMParser().parseFromString(svgText, "image/svg+xml")
    const layer = svg.querySelector(".semiotic-annotations")!
    const clip = svg.querySelector("clipPath rect")!
    const plot = { width: Number(clip.getAttribute("width")), height: Number(clip.getAttribute("height")) }
    // Annotations share the plot's coordinate space: both sit under one translated group.
    const origin = layer.closest("g[transform]")
    const read = (group: Element) => {
      const line = group.querySelector("line")!
      const rect = group.querySelector("rect")!
      const text = group.querySelector("text")!
      const attr = (element: Element, name: string) => Number(element.getAttribute(name))
      return {
        line: { x1: attr(line, "x1"), y1: attr(line, "y1"), x2: attr(line, "x2"), y2: attr(line, "y2") },
        rect: { x: attr(rect, "x"), y: attr(rect, "y"), width: attr(rect, "width"), height: attr(rect, "height"), rx: attr(rect, "rx"), fill: rect.getAttribute("fill") },
        text: { x: attr(text, "x"), y: attr(text, "y"), anchor: text.getAttribute("text-anchor"), baseline: text.getAttribute("dominant-baseline"), fill: text.getAttribute("fill"), size: text.getAttribute("font-size"), content: text.textContent },
      }
    }
    const [capacity, now] = [...layer.children].map(read)
    return { plot, origin, clipOrigin: clip.closest("g[transform]"), capacity, now, svgText }
  }

  it("leaves the caller's margin as the room for the tags", () => {
    const { plot, origin, clipOrigin } = serverThresholds()
    expect(plot).toEqual({ width: 480 - 48 - 96, height: 300 - 48 - 40 })
    expect(origin).not.toBeNull()
    expect(origin).toBe(clipOrigin)
    expect(origin!.getAttribute("transform")).toBe("translate(48,48)")
  })

  it("places the y-threshold tag past the plot's right edge, centered on its line", () => {
    const { plot, capacity } = serverThresholds()
    expect(capacity.line.x1).toBe(0)
    expect(capacity.line.x2).toBe(plot.width)
    expect(capacity.line.y1).toBeGreaterThan(0)
    expect(capacity.line.y1).toBeLessThan(plot.height)
    expect(capacity.rect.x).toBe(plot.width + 5)
    expect(capacity.rect.y + capacity.rect.height / 2).toBeCloseTo(capacity.line.y1, 6)
    expect(capacity.rect.rx).toBe(capacity.rect.height / 2)
    expect(capacity.rect.fill).toBe("#dc2626")
    expect(capacity.rect.width).toBeCloseTo(estimateLabelWidth("Capacity", Number(capacity.text.size)) + 14, 6)
    expect(capacity.text).toMatchObject({ anchor: "middle", baseline: "central", content: "Capacity" })
    expect(capacity.text.x).toBeCloseTo(capacity.rect.x + capacity.rect.width / 2, 6)
    expect(capacity.text.y).toBeCloseTo(capacity.line.y1, 6)
    // The tag fits in the 96 px right margin.
    expect(capacity.rect.x + capacity.rect.width).toBeLessThanOrEqual(plot.width + 96)
  })

  it("places the x-threshold tag above the plot, centered on its raised line", () => {
    const { plot, now } = serverThresholds()
    expect(now.line.x1).toBeGreaterThan(0)
    expect(now.line.x1).toBeLessThan(plot.width)
    expect(now.line.y1).toBe(-8)
    expect(now.line.y2).toBe(plot.height)
    expect(now.rect.x + now.rect.width / 2).toBeCloseTo(now.line.x1, 6)
    expect(now.rect.y + now.rect.height / 2).toBe(-22)
    expect(now.rect.height).toBe(17)
    expect(now.rect.rx).toBe(8.5)
    expect(now.rect.fill).toBe("#2563eb")
    expect(now.text).toMatchObject({ y: -22, anchor: "middle", baseline: "central", size: "11", content: "Now" })
    expect(now.text.x).toBeCloseTo(now.line.x1, 6)
    // The tag stays inside the 48 px top margin.
    expect(now.rect.y).toBeGreaterThanOrEqual(-48)
  })

  it("writes the tag text in the theme's own background, with no CSS variable", () => {
    const light = serverThresholds()
    const dark = serverThresholds("dark")
    expect(light.capacity.text.fill).toMatch(/^#/)
    expect(dark.capacity.text.fill).toMatch(/^#/)
    expect(dark.capacity.text.fill).not.toBe(light.capacity.text.fill)
    expect(dark.svgText).toContain(`fill="${dark.capacity.text.fill}"`)
    expect(light.svgText.slice(light.svgText.indexOf("semiotic-annotations"))).not.toContain("var(")
  })
})
