import { pixel } from "./scatter.mts"
import type { ScatterScene } from "./scatter.mts"

export interface ChartLabels {
  title: string
  xLabel: string
  yLabel: string
  seriesLabel: string
}

export const defaultLabels: Readonly<ChartLabels> = Object.freeze({
  title: "Scatterplot", xLabel: "X", yLabel: "Y", seriesLabel: "Records"
})

type LabelError = { error: "invalidInput" } | { error: "invalidLabel"; field: keyof ChartLabels }

/** Match the structural wire admission before checking authored label contents. */
export function validateLabels(input: unknown): LabelError | null {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return { error: "invalidInput" }
  const labels = input as Record<string, unknown>
  const fields = ["title", "xLabel", "yLabel", "seriesLabel"] as const
  for (const [key, value] of Object.entries(labels)) {
    if (!Object.hasOwn(defaultLabels, key) || typeof value !== "string" || /[\ud800-\udfff]/u.test(value)) {
      return { error: "invalidInput" }
    }
  }
  for (const field of fields) {
    if (!Object.hasOwn(labels, field)) continue
    const value = labels[field] as string
    if (/^ *$/.test(value) || Array.from(value).length > 120 ||
        /[\u0000-\u001f\u007f-\u009f\ufffe\uffff]/u.test(value)) {
      return { error: "invalidLabel", field }
    }
  }
  return null
}

function tickLabel(value: number): string {
  const abs = Math.abs(value)
  if (abs > 0 && (abs < 0.001 || abs >= 1e6)) return value.toExponential().replace("e+", "e")
  return value.toString()
}

interface Tick {
  value: number
  pixel: number
  label: string
}

const float = new Float64Array(1)
const bits = new BigUint64Array(float.buffer)
function ulp(value: number): number {
  float[0] = Math.abs(value)
  bits[0] += 1n
  return float[0] - Math.abs(value)
}

// The coarsest decimal within two units in the last place of the larger
// endpoint, strictly between the endpoints. See `settle` in chart-core.
function settle(mid: number, lo: number, hi: number): number {
  const tolerance = 2 * Math.max(ulp(lo), ulp(hi))
  if (!Number.isFinite(tolerance)) return mid
  const near = (c: number) => Math.abs(c - mid) <= tolerance && lo < c && c < hi
  const powers = [1]
  for (let i = 1; i <= 22; i++) powers.push(powers[i - 1] * 10)
  for (let i = 22; i >= 1; i--) {
    const c = Math.floor(mid / powers[i] + 0.5) * powers[i]
    if (near(c)) return c
  }
  for (const scale of powers) {
    const c = Math.floor(mid * scale + 0.5) / scale
    if (near(c)) return c
  }
  return mid
}

function axisTicks(domain: [number, number] | null, extent: number, vertical: boolean): Tick[] {
  if (domain === null) return []
  const [lo, hi] = domain
  const from = vertical ? hi : lo
  const to = vertical ? lo : hi
  const tick = (value: number): Tick => ({ value, pixel: pixel(value, from, to, extent), label: tickLabel(value) })
  const first = tick(lo)
  if (lo === hi) return [first]
  const last = tick(hi)
  const width = (t: Tick) => t.label.length * 7.5
  const minSpacing = vertical ? 20 : width(first) + width(last) + 12
  if (extent < minSpacing) return [first]
  const span = hi - lo
  const value = Number.isFinite(span) ? lo + span / 2 : lo / 2 + hi / 2
  if (value > lo && value < hi) {
    const settled = settle(value, lo, hi)
    const mid = { value: settled, pixel: pixel(value, from, to, extent), label: tickLabel(settled) }
    const half = width(mid) / 2 + 8
    const fits = vertical ? Math.min(mid.pixel, extent - mid.pixel) >= minSpacing
      : mid.pixel >= width(first) + half && extent - mid.pixel >= width(last) + half
    if (fits) return [first, mid, last]
  }
  return [first, last]
}

/** Derive display layers and accessible projections from a single committed scene. */
export function preparePresentation(scene: ScatterScene, selected: number | null, supplied: Partial<ChartLabels> = {}) {
  const bad = validateLabels(supplied)
  if (bad) throw new TypeError(bad.error, { cause: bad })
  const labels = { ...defaultLabels, ...supplied }
  const { width, height } = scene.plot
  // The live scatter size contract fits the default point and selection stroke to the shorter side.
  const short = Math.min(width, height)
  const pointRadius = Math.min(3, Math.max(1.5, short / 16), short / 4)
  const selectionWidth = Math.min(2, Math.max(1, short / 12), short / 4)
  const crowded = []
  if (pointRadius < 1.5) crowded.push("point")
  if (selectionWidth < 1) crowded.push("selection")
  const x = { field: "x", label: labels.xLabel, ticks: axisTicks(scene.xDomain, width, false) }
  const y = { field: "y", label: labels.yLabel, ticks: axisTicks(scene.yDomain, height, true) }
  const xTickWidth = 7.5 * Math.max(0, ...x.ticks.map(t => t.label.length))
  const left = Math.max(22 + 7.5 * Math.max(0, ...y.ticks.map(t => t.label.length)), 8 + (xTickWidth - width) / 2)
  const top = 68
  const textWidth = Math.max(Array.from(labels.title).length * 19, Array.from(labels.xLabel).length * 14,
    Array.from(labels.yLabel).length * 14, Array.from(labels.seriesLabel).length * 14 + 21)
  const diagnostics = []
  if (scene.marks.length === 0) diagnostics.push("emptyScene")
  if (scene.omissions.length > 0) diagnostics.push("missingCoordinates")
  return {
    title: labels.title,
    viewport: { width: left + Math.max(width, textWidth, xTickWidth) + 16, height: top + height + 82 },
    plotRect: { x: left, y: top, width, height },
    markClip: "plotRect",
    markBleed: pointRadius + selectionWidth / 2,
    ...(pointRadius !== 3 || selectionWidth !== 2 ? { sizes: { pointRadius, selectionWidth, crowded } } : {}),
    axes: { x, y },
    legend: { label: labels.seriesLabel, fill: "#2468ac", radius: pointRadius },
    selected, layers: ["axes", "marks", "labels", "legend"],
    accessibility: {
      navigation: scene.marks.map(([id]) => id),
      table: {
        columns: [{ field: "id", label: "Record ID" }, { field: "x", label: labels.xLabel },
          { field: "y", label: labels.yLabel }],
        rowIds: scene.rows.map(r => r.id)
      }
    },
    diagnostics,
    evidence: { retained: scene.rows.length, drawn: scene.marks.length, omitted: scene.omissions.length }
  }
}

export type Presentation = ReturnType<typeof preparePresentation>
