import type { StaticScene } from "./types.js"
import { filterAnnotationsByStatus, packEnclose } from "./annotation-math.mjs"
import { statisticalSubject } from "./annotation-statistics.js"
import { answerOrigin } from "./answer-notes.js"
import type { MarkShape } from "@semiotic-experiment/host-core/core/marks.js"

export type AnnotationPoint = { x: number; y: number }

export type AnnotationShape = (
  | MarkShape
  | { kind: "path"; d: string; polyline?: readonly AnnotationPoint[] }
) & {
  fill?: string
  stroke?: string
  strokeWidth?: number
  strokeDasharray?: string
  fillOpacity?: number
}

export interface ProjectedAnnotation extends AnnotationPoint {
  id: string
  kind?: string
  origin?: "authored" | "answer" | "motion"
  pointId?: string | number
  text: string
  lines?: string[]
  shapes?: AnnotationShape[]
  description?: string
  priority?: number
  allowedDataOverlap?: number
  color?: string
  dx?: number
  dy?: number
  connector?: boolean
  leader?: { type?: "line" | "curve"; end?: "arrow" | "none" }
  layer?: "under" | "over"
  wrap?: number
  noWrap?: boolean
  fixed?: {
    horizontal: "start" | "middle" | "end"
    vertical: "top" | "middle" | "bottom"
  }
  widget?: { width: number; height: number; render: (doc: Document) => Element }
}

type Anchor = "fixed" | "latest" | "semantic" | "sticky"
type Position =
  | "top-left"
  | "top-center"
  | "top-right"
  | "middle-left"
  | "center"
  | "middle-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right"
type SourceId = string | number
type Target = {
  pointId?: SourceId
  x?: number | string
  y?: number
  category?: string
  value?: number | string
}
type SceneRow =
  | StaticScene["rows"][number]
  | { id: SourceId; x: number | null; y: number | null }
export interface AnnotationScene extends Pick<
  StaticScene,
  "plot" | "xDomain" | "yDomain" | "categories" | "bars" | "orientation"
> {
  lastRetainedId?: SourceId
  chart: "line" | "bar" | "scatter"
  rows: SceneRow[]
  points?: Array<AnnotationPoint & { id: SourceId }>
  segments?: StaticScene["segments"]
}
interface Note extends Target {
  id?: string
  anchor?: Anchor
  lifecycle?: {
    anchor?: Anchor
    status?: "proposed" | "accepted" | "disputed" | "retracted"
    supersedes?: string
  }
  stableId?: string
  provenance?: {
    stableId?: string
    description?: string
    author?: string
    source?: string
    basis?: string
    confidence?: number
  }
  label?: string | number
  title?: string
  description?: string
  layer?: "under" | "over"
  wrap?: number
  noWrap?: boolean
  placement?: "auto" | "fixed"
  allowedDataOverlap?: number
  priority?: number | "high" | "low" | "normal"
  color?: string
  dx?: number
  dy?: number
  disable?: readonly ("connector" | "subject" | "note")[]
  connector?: boolean | { end?: "arrow" | "none"; type?: "line" | "curve" }
}
export type StatisticalAnnotation = Note &
  (
    | {
        type: "trend"
        strokeWidth?: number
        strokeDasharray?: string
        method?: "linear" | "polynomial" | "loess"
        order?: number
        bandwidth?: number
      }
    | {
        type: "forecast"
        method?: "linear" | "polynomial" | "loess"
        order?: number
        bandwidth?: number
        steps?: number
        confidence?: number
        fill?: string
        fillOpacity?: number
        strokeColor?: string
      }
    | {
        type: "anomaly-band"
        threshold?: number
        showBand?: boolean
        fill?: string
        fillOpacity?: number
        anomalyColor?: string
        anomalyRadius?: number
      }
    | { type: "envelope"; fill?: string; fillOpacity?: number }
  )
export type ChartAnnotation =
  | StatisticalAnnotation
  | (Note &
      (
        | {
            type:
              "label" | "text" | "callout" | "callout-circle" | "callout-rect"
            radius?: number
            radiusPadding?: number
            width?: number
            height?: number
          }
        | {
            type: "widget"
            width?: number
            height?: number
            px?: number
            py?: number
            content?: string | ((doc: Document) => Element)
          }
        | {
            type: "frame-text"
            position?: Position
            text?: string | number
            textAnchor?: "start" | "middle" | "end"
            dominantBaseline?: "auto" | "middle" | "hanging"
          }
        | { type: "x-threshold" | "y-threshold" }
        | {
            type: "band" | "x-band"
            x0?: number | string
            x1?: number | string
            y0?: number
            y1?: number
            fill?: string
            fillOpacity?: number
          }
        | { type: "category-highlight"; fill?: string; opacity?: number }
        | {
            type: "highlight"
            field?: keyof SceneRow | "x" | "y" | "category" | "value"
            filter?: (row: SceneRow) => boolean
            r?: number
          }
        | {
            type: "enclose" | "rect-enclose"
            coordinates: readonly Target[]
            padding?: number
            fill?: string
            fillOpacity?: number
          }
        | {
            type: "bracket"
            width?: number
            height?: number
            depth?: number
            bracketType?: "curly" | "square" | "straight"
          }
        | { type: "difference"; from: SourceId; to: SourceId }
      ))

export interface Subject {
  anchor: AnnotationPoint
  shapes?: AnnotationShape[]
  text?: string
}
const isNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v)
export function scaled(
  value: unknown,
  domain: readonly number[] | null,
  pixels: number,
  reverse = false
) {
  if (!domain || !isNumber(value)) return NaN
  const from = domain[reverse ? 1 : 0],
    to = domain[reverse ? 0 : 1]
  if (from === to) return pixels / 2
  const span = to - from
  const fraction = Number.isFinite(span)
    ? (value - from) / span
    : (value / 2 - from / 2) / (to / 2 - from / 2)
  return fraction * pixels
}
const circle = (p: AnnotationPoint, r: number): AnnotationShape => ({
  kind: "circle",
  cx: p.x,
  cy: p.y,
  r
})
const rect = (
  x: number,
  y: number,
  width: number,
  height: number
): AnnotationShape => ({ kind: "rect", x, y, width, height })
const line = (a: AnnotationPoint, b: AnnotationPoint): AnnotationShape => ({
  kind: "line",
  x1: a.x,
  y1: a.y,
  x2: b.x,
  y2: b.y
})
const point = (x: number, y: number) => ({ x, y })
const valid = (p: AnnotationPoint) => isNumber(p.x) && isNumber(p.y)
const filled = (
  shape: AnnotationShape,
  fill: string,
  fillOpacity: number
): AnnotationShape => ({ ...shape, fill, fillOpacity, stroke: "none" })

function geometry(scene: AnnotationScene) {
  const { width, height } = scene.plot
  const marks = new Map<SourceId, AnnotationPoint>()
  for (const p of scene.points ?? []) marks.set(p.id, p)
  for (const segment of scene.segments ?? [])
    for (const p of segment) marks.set(p.id, p)
  // Ordinal targets keep their category and measure roles when the axes swap.
  const horizontal = scene.orientation === "horizontal"
  for (const b of scene.bars)
    marks.set(
      b.id,
      horizontal
        ? point(b.value < 0 ? b.x : b.x + b.width, b.y + b.height / 2)
        : point(b.x + b.width / 2, b.value < 0 ? b.y + b.height : b.y)
    )
  const band = scene.categories.length ? (horizontal ? height : width) / scene.categories.length : 0
  const categories = new Map(
    scene.categories.map((name, i) => [name, band * (i + 0.5)])
  )
  function x(v: unknown) {
    return scene.chart === "bar"
      ? (categories.get(String(v)) ?? NaN)
      : scaled(v, scene.xDomain, width)
  }
  function y(v: unknown) {
    return horizontal ? scaled(v, scene.xDomain, width) : scaled(v, scene.yDomain, height, true)
  }
  function position(t: Target): AnnotationPoint | undefined {
    const mark = t.pointId === undefined ? undefined : marks.get(t.pointId)
    if (mark) return mark
    const a = x(t.x ?? t.category), b = y(t.y ?? t.value)
    const p = horizontal ? point(b, a) : point(a, b)
    return valid(p) ? p : undefined
  }
  return { width, height, marks, band, categories, x, y, position, horizontal }
}
type Geometry = ReturnType<typeof geometry>

function subject(
  a: ChartAnnotation,
  scene: AnnotationScene,
  g: Geometry,
  anchor: AnnotationPoint | undefined
): Subject | undefined {
  const { width: w, height: h, x, y } = g
  switch (a.type) {
    case "frame-text": {
      const pos = a.position ?? "bottom-left"
      return {
        anchor: point(
          pos.endsWith("left") ? 0 : pos.endsWith("right") ? w : w / 2,
          pos.startsWith("top") ? 0 : pos.startsWith("bottom") ? h : h / 2
        ),
        text: String(a.label ?? a.text ?? "")
      }
    }
    case "x-threshold":
    case "y-threshold": {
      const categoryAxis = a.type === "x-threshold"
      const vertical = categoryAxis !== g.horizontal
      const v = categoryAxis ? x(a.value ?? a.x) : y(a.value ?? a.y)
      if (!isNumber(v) || v < 0 || v > (vertical ? w : h)) return
      const start = vertical ? point(v, 0) : point(0, v)
      const end = vertical ? point(v, h) : point(w, v)
      return { anchor: vertical ? start : end, shapes: [line(start, end)] }
    }
    case "x-band":
    case "band": {
      const vertical = (a.type === "x-band") !== g.horizontal
      const [first, last, scale] = a.type === "x-band" ? [a.x0, a.x1, x] as const : [a.y0, a.y1, y] as const
      const from = first == null ? 0 : scale(first)
      const to = last == null ? (vertical ? w : h) : scale(last)
      if (!isNumber(from) || !isNumber(to)) return
      const lo = Math.max(0, Math.min(from, to)),
        hi = Math.min(vertical ? w : h, Math.max(from, to))
      if (hi <= lo) return
      const shape = vertical ? rect(lo, 0, hi - lo, h) : rect(0, lo, w, hi - lo)
      return {
        anchor: vertical ? point((lo + hi) / 2, 0) : point(w, (lo + hi) / 2),
        shapes: [
          filled(shape, a.fill ?? a.color ?? "#526bad", a.fillOpacity ?? 0.14)
        ]
      }
    }
    case "category-highlight": {
      const mid = g.categories.get(a.category ?? "")
      if (mid === undefined) return
      return {
        anchor: g.horizontal ? point(0, mid) : point(mid, 0),
        shapes: [
          filled(
            g.horizontal ? rect(0, mid - g.band / 2, w, g.band) : rect(mid - g.band / 2, 0, g.band, h),
            a.fill ?? a.color ?? "#526bad",
            a.opacity ?? 0.15
          )
        ]
      }
    }
    case "enclose":
    case "rect-enclose": {
      const points = a.coordinates
        .map(g.position)
        .filter((p): p is AnnotationPoint => !!p)
      if (points.length < 2) return
      const pad = a.padding ?? 10
      let shape: AnnotationShape, at: AnnotationPoint
      if (a.type === "enclose") {
        const c = packEnclose(points.map((p) => ({ ...p, r: 1 })))!
        shape = circle(c, c.r + pad)
        at = point(c.x, c.y - c.r - pad)
      } else {
        let left = Infinity,
          top = Infinity,
          right = -Infinity,
          bottom = -Infinity
        for (const p of points) {
          left = Math.min(left, p.x - pad)
          right = Math.max(right, p.x + pad)
          top = Math.min(top, p.y - pad)
          bottom = Math.max(bottom, p.y + pad)
        }
        shape = rect(left, top, right - left, bottom - top)
        at = point((left + right) / 2, top)
      }
      return {
        anchor: at,
        shapes: [
          {
            ...shape,
            fill: a.fill ?? "none",
            fillOpacity: a.fillOpacity ?? 0.1
          }
        ]
      }
    }
    case "highlight": {
      const points = scene.rows
        .filter((row) =>
          a.filter
            ? a.filter(row)
            : a.pointId !== undefined
              ? row.id === a.pointId
              : a.field !== undefined &&
                a.value != null &&
                Reflect.get(row, a.field) === a.value
        )
        .map((row) => g.marks.get(row.id))
        .filter((p): p is AnnotationPoint => !!p)
      if (points.length)
        return {
          anchor: points[0],
          shapes: points.map((p) => circle(p, a.r ?? 6))
        }
      return
    }
    case "difference": {
      const first = g.marks.get(a.from),
        last = g.marks.get(a.to)
      if (!first || !last) return
      const value = (id: SourceId) => {
        const row = scene.rows.find((r) => r.id === id)!
        return ("value" in row ? row.value : row.y)!
      }
      const delta = value(a.to) - value(a.from)
      if (!Number.isFinite(delta)) return
      return {
        anchor: point((first.x + last.x) / 2, (first.y + last.y) / 2),
        text:
          "Δ " + (delta > 0 ? "+" : "") + String(Number(delta.toPrecision(8))),
        shapes: [line(first, last), circle(first, 4), circle(last, 4)]
      }
    }
    case "trend":
    case "forecast":
    case "anomaly-band":
    case "envelope":
      return statisticalSubject(a, scene, g)
    case "widget": {
      if (isNumber(a.px) && isNumber(a.py)) anchor = point(a.px, a.py)
      return (
        anchor && {
          anchor,
          text: String(
            a.label ?? (typeof a.content === "string" ? a.content : "Info")
          )
        }
      )
    }
    case "bracket": {
      if (!anchor) return
      const vertical = a.width === undefined
      const span = a.width ?? a.height
      if (span === undefined) return
      const d = a.depth ?? 30
      const origin = anchor
      const at = (along: number, across: number) =>
        point(
          origin.x + (vertical ? across : along),
          origin.y + (vertical ? along : across)
        )
      const pos = (along: number, across: number) => {
        const p = at(along, across)
        return p.x + "," + p.y
      }
      const path =
        a.bracketType === undefined || a.bracketType === "curly"
          ? "M" +
            pos(0, 0) +
            " C" +
            pos(0, d * 0.6) +
            " " +
            pos(span / 2, d * 0.4) +
            " " +
            pos(span / 2, d) +
            " C" +
            pos(span / 2, d * 0.4) +
            " " +
            pos(span, d * 0.6) +
            " " +
            pos(span, 0)
          : "M" +
            pos(0, 0) +
            " L" +
            pos(0, d) +
            " L" +
            pos(span, d) +
            " L" +
            pos(span, 0)
      return { anchor: at(span / 2, d), shapes: [{ kind: "path", d: path }] }
    }
    case "callout":
    case "callout-circle":
    case "callout-rect":
    case "label":
    case "text": {
      if (
        !anchor ||
        anchor.x < 0 ||
        anchor.x > w ||
        anchor.y < 0 ||
        anchor.y > h
      )
        return
      const shapes: AnnotationShape[] = []
      if (a.type === "callout" || a.type === "callout-circle")
        shapes.push(circle(anchor, (a.radius ?? 12) + (a.radiusPadding ?? 0)))
      if (a.type === "callout-rect")
        shapes.push(rect(anchor.x, anchor.y, a.width ?? 12, a.height ?? 12))
      return { anchor, shapes }
    }
    default:
      throw new Error(
        "Unknown annotation type: " + String((a as { type: unknown }).type)
      )
  }
}

export function resolveAnnotations(
  scene: AnnotationScene,
  specs: readonly ChartAnnotation[],
  sticky = new Map<string, AnnotationPoint>()
): ProjectedAnnotation[] {
  const g = geometry(scene)
  const ids = new Set<string>()
  const result: ProjectedAnnotation[] = []
  const visible = new Set(filterAnnotationsByStatus(specs))
  const lastId = scene.lastRetainedId ?? scene.rows.at(-1)?.id
  for (const [index, a] of specs.entries()) {
    if (!visible.has(a)) continue
    const id = a.id ?? "annotation-" + index
    if (!id || ids.has(id))
      throw new Error("Annotation IDs must be nonempty and unique")
    ids.add(id)
    const mode = a.anchor ?? a.lifecycle?.anchor ?? "fixed"
    const stable = a.provenance?.stableId ?? a.stableId
    const semantic =
      mode === "semantic" && stable !== undefined
        ? g.marks.get(stable)
        : undefined
    const latest = mode === "latest" && lastId !== undefined ? g.marks.get(lastId) : undefined
    const anchor =
      semantic ??
      (a.pointId !== undefined ? g.marks.get(a.pointId) : undefined) ??
      (mode === "latest" ? latest : g.position(a))
    if (mode === "sticky" && anchor) sticky.set(id, anchor)
    const s = subject(
      a,
      scene,
      g,
      anchor ?? (mode === "sticky" ? sticky.get(id) : undefined)
    )
    if (!s || !valid(s.anchor)) continue
    const label = a.label ?? s.text
    const lines = a.disable?.includes("note")
      ? []
      : [a.title, label].filter((t) => t != null && t !== "").map(String)
    const priority =
      typeof a.priority === "number"
        ? a.priority
        : a.priority === "high"
          ? 50
          : a.priority === "low"
            ? -15
            : 0
    const widget =
      a.type === "widget" &&
      typeof a.content === "function" &&
      !a.disable?.includes("note")
        ? { width: a.width ?? 32, height: a.height ?? 32, render: a.content }
        : undefined
    const shapes = a.disable?.includes("subject") ? [] : s.shapes
    if (!shapes?.length && !lines.length && !widget) continue
    const description =
      [
        a.description ??
          a.provenance?.description ??
          (lines.length ? undefined : describeSubject(a)),
        a.provenance?.author && "Author " + a.provenance.author,
        a.provenance?.basis && "Basis " + a.provenance.basis,
        a.provenance?.source && "Source " + a.provenance.source,
        a.lifecycle?.status && "Status " + a.lifecycle.status
      ]
        .filter(Boolean)
        .join(". ") || undefined
    const pinned =
      a.placement === "fixed" ||
      (a.type === "frame-text" && a.placement !== "auto")
    result.push({
      id,
      kind: a.type,
      origin: answerOrigin in a ? "answer" : "authored",
      pointId: semantic ? stable : a.pointId !== undefined && g.marks.has(a.pointId) ? a.pointId
        : latest ? lastId : undefined,
      fixed: pinned ? fixedAlignment(a) : undefined,
      x: s.anchor.x,
      y: s.anchor.y,
      shapes,
      lines,
      text: lines.join("\n"),
      priority,
      allowedDataOverlap: a.allowedDataOverlap,
      color: a.color,
      dx: a.dx,
      dy: a.dy,
      widget,
      description,
      layer: a.layer,
      wrap: a.wrap,
      noWrap: a.noWrap,
      leader:
        typeof a.connector === "object"
          ? a.connector
          : ["callout", "callout-circle", "callout-rect", "label"].includes(
                a.type
              )
            ? { end: "arrow" }
            : undefined,
      connector:
        a.connector !== false &&
        !a.disable?.includes("connector") &&
        !["frame-text", "text"].includes(a.type)
    })
  }
  return result
}

function describeSubject(a: ChartAnnotation) {
  switch (a.type) {
    case "x-threshold":
      return "X threshold at " + (a.value ?? a.x)
    case "y-threshold":
      return "Y threshold at " + (a.value ?? a.y)
    case "x-band":
      return (
        "X band from " + (a.x0 ?? "plot edge") + " to " + (a.x1 ?? "plot edge")
      )
    case "band":
      return (
        "Y band from " + (a.y0 ?? "plot edge") + " to " + (a.y1 ?? "plot edge")
      )
    case "trend":
      return a.method === "polynomial" ? "Polynomial trend" : a.method === "loess" ? "LOESS trend" : "Linear trend"
    case "category-highlight":
      return "Highlighted category " + a.category
    case "enclose":
    case "rect-enclose":
      return "Enclosure of " + a.coordinates.length + " specified locations"
    default:
      return a.type + (a.pointId ? " on " + a.pointId : " annotation")
  }
}

function fixedAlignment(
  a: ChartAnnotation
): NonNullable<ProjectedAnnotation["fixed"]> {
  if (a.type !== "frame-text") return { horizontal: "start", vertical: "top" }
  const position = a.position ?? "bottom-left"
  return {
    horizontal:
      a.textAnchor ??
      (position.endsWith("left")
        ? "start"
        : position.endsWith("right")
          ? "end"
          : "middle"),
    vertical:
      a.dominantBaseline === "middle"
        ? "middle"
        : a.dominantBaseline === "auto"
          ? "bottom"
          : a.dominantBaseline === "hanging"
            ? "top"
            : position.startsWith("bottom")
              ? "bottom"
              : position.startsWith("top")
                ? "top"
                : "middle"
  }
}
