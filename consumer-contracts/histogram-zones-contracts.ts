/**
 * Coverage metadata for the time-binned bar props (zones, ladders, mean,
 * geometry), intro animation settings, and BigNumber's meter, fraction and
 * label row. Source-only (no test runtime), so the server prop inventory can
 * read it.
 */
import { fillPatternSeeds } from "./fill-pattern-seeds"

export const HISTOGRAMS = ["RealtimeHistogram", "TemporalHistogram"] as const

/** Histogram props a static render must draw. */
export const histogramBarPaths: readonly string[] = [
  "aggregation",
  "binSize",
  "binBoundaries",
  "minBarWidth",
  "barWidth",
  "barWidth.ratio",
  "barWidth.min",
  "barWidth.max",
  "roundedTop",
  "xZones",
  "xZones[].to",
  "xZones[].label",
  "xZones[].weight",
  "xZones[].minShare",
  "xZones[].focus",
  "xZones[].binSize",
  "xZones[].separator",
  "xZones[].separator.stroke",
  "xZones[].separator.strokeWidth",
  "xZones[].separator.strokeDasharray",
  "xZones[].separator.strokeOpacity",
  "xZones[].showLabel"
]

/** Every `animate` path a chart's schema carries. */
export const animatePaths: readonly string[] = [
  "animate",
  "animate.duration",
  "animate.easing",
  "animate.intro",
  "animate.intro.kind",
  "animate.intro.stagger",
  "animate.intro.order",
  "animate.intro.duration",
  "animate.intro.delay",
  "animate.intro.replayKey"
]

/**
 * Physics charts accept `animate` only as a React compatibility prop: it is
 * kept out of their wire schema, so there is no static path to cover.
 */
const ANIMATE_REACT_ONLY = new Set([
  "CollisionSwarmChart",
  "EventDropChart",
  "GaltonBoardChart",
  "ProcessFlowChart",
  "UnitPileChart"
])

/** Charts whose schema carries `animate`: every chart with styleRules but the physics charts. */
export const animateCharts: readonly string[] = Object.keys(fillPatternSeeds).filter(
  (component) => !ANIMATE_REACT_ONLY.has(component)
)

export const bigNumberPaths: readonly string[] = ["fraction", "meter", "labelPosition"]

/** BigNumber's own `animate` shape: timing plus a count-up or fade entrance. */
export const bigNumberAnimatePaths: readonly string[] = [
  "animate.duration",
  "animate.easing",
  "animate.intro",
  "animate.intro.kind",
  "animate.intro.duration",
  "animate.intro.delay"
]

export const histogramZonesContracts = [
  ...HISTOGRAMS.map((component) => ({
    id: `${component}-zoned-bars`,
    component,
    props: histogramBarPaths,
    observable:
      "Mean bins, bins between explicit boundaries, ladder sizes picked against minBarWidth, bar width ratio and pixel limits, rounded tips, and zones (spans, weights, floors, focus, per-zone bin size, separators and their style, labels) each change the static SVG as documented."
  })),
  ...animateCharts.map((component) => ({
    id: `${component}-animate`,
    component,
    props: animatePaths,
    observable:
      "A static render is the finished chart: every intro kind, stagger, order, duration, delay, easing and replay key serializes the same markup as no animation."
  })),
  {
    id: "BigNumber-animate",
    component: "BigNumber",
    props: bigNumberAnimatePaths,
    observable:
      "A static render is the finished card: a count-up, a fade, any delay, duration or easing serializes the same markup as no animation."
  },
  {
    id: "BigNumber-meter",
    component: "BigNumber",
    props: bigNumberPaths,
    observable:
      "A muted fraction is a tspan in the secondary color; a meter draws its track and fill (dashed when projected, an over-maximum cap past max); the bottom label row sits below the value."
  }
]

export const histogramZonesExclusions = HISTOGRAMS.flatMap((component) => [
  {
    component,
    prop: "brushExtent",
    status: "intentionally-client-only" as const,
    reason:
      "The brush is a pointer and keyboard overlay on a mounted frame; static SVG draws no brush, so there is no selection to place (src/components/server/brushStatic.test.tsx pins the unchanged SVG)."
  },
  {
    component,
    prop: "onBrushEnd",
    status: "runtime-callback-only" as const,
    reason:
      "A brush callback fires on a pointer or keyboard change to a mounted brush and cannot execute in a serialized static render."
  },
  {
    component,
    prop: "frameProps",
    status: "intentionally-client-only" as const,
    reason:
      "An open pass-through to StreamXYFrame for React-only control (foreground graphics, interactive controls). Its serializable members are each covered as frame props; the open object itself has no static contract."
  }
])
