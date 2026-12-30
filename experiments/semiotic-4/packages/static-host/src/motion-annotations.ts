import type { ProjectedAnnotation } from "./annotation-spec.js"
import type { AnnotationRect } from "./annotation-obstacles.js"
import { arrowPath, type Arrow, type MarkShape } from "@semiotic-experiment/host-core/core/marks.js"
import { motionQuestions, chevron, type MotionQuestion, type MotionEvidence,
  type FrontierPoint, type TaskMask } from "./motion-questions.js"
import { motionGrid } from "./motion-grid.js"

type Key = string | number
type Point = { x: number; y: number }
export type MotionSample = Point & { atMs: number }
export type MotionEncoding = "trajectory" | "speed" | "velocity"
export type MotionItem = {
  id: Key
  label?: string
  /** Reserve a square around the source mark, in plot units. */
  radius?: number
  /** Utility of showing this reading, from 1 to 255. */
  priority?: number
} & (
  | { kind: MotionEncoding; samples: readonly MotionSample[] }
  | { kind: "arrow"; from: Point; to: Point }
  | { kind: "rotation"; at: Point; degreesPerSecond: number }
  | { kind: "torque"; at: Point; armMetres: Point; forceNewtons: Point }
)

export interface MotionOptions {
  /** Optimize complete answers instead of individual marks. Opts into heading-only alternatives. */
  questions?: readonly MotionQuestion[]
  /** With questions, minimize newly occupied grid cells (default) or stroke length at equal utility. */
  minimize?: "footprint" | "ink"
  /** One common time scale for the lengths of velocity arrows and speed bars. */
  horizonMs?: number
  /** Uniform CSS pixels per plot unit after responsive scaling. */
  pixelsPerUnit?: number
  limit?: number
  /** Maximum total stroke length in plot pixels, rounded up per glyph. */
  ink?: number
  /** Previously shown identities break utility ties, e.g. between consecutive updates. */
  retained?: readonly Key[]
  /** Reserve labels, line segments, nodes or any other protected geometry. */
  obstacles?: readonly AnnotationRect[]
}
export interface MotionRequest extends MotionOptions {
  width: number
  height: number
  items: readonly MotionItem[]
}
export type MotionReason = "stationary" | "too-small" | "outside" | "obstacle" | "shortlist" |
  "collision" | "ink" | "limit" | "shown" | "unasked" | "incomplete"
export interface MotionReading {
  id: Key
  kind: MotionItem["kind"]
  label: string
  description: string
  priority: number
  status: MotionReason
  /** Absent on withheld cues. A heading alone never encodes speed. */
  glyph?: MotionItem["kind"] | "heading"
  /** Visible neighbors that would conflict with this withheld stroke. */
  conflictsWith?: Key[]
  /** The anchored subject in plot space, also present for withheld cues. */
  anchor: Point
  from?: Point
  armMetres?: Point
  forceNewtons?: Point
  /** Measured between the latest two observations, in plot pixels per second, y down. */
  velocity?: Point
  speed?: number
  /** Distance along the whole sampled path divided by its duration. */
  meanSpeed?: number
  /** Last heading change in degrees, positive counterclockwise. */
  turn?: number
  /** Signed angular speed. Positive turns counterclockwise. */
  degreesPerSecond?: number
  torqueNm?: number
  samples?: MotionSample[]
}
export interface MotionScene {
  width: number
  height: number
  horizonMs: number
  annotations: ProjectedAnnotation[]
  /** Shared label-placement obstacles covering the marks and selected strokes. */
  obstacles: readonly AnnotationRect[]
  readings: MotionReading[]
  visible: Key[]
  summary: string
  evidence?: MotionEvidence
  selection: { shortlistedOut: number; considered: number; utility: number; limit: number; ink: number; used: number
    addedCells: number; cellSize: number }
}

type Candidate = [number, number, number, boolean]
export interface MotionSelector {
  select(items: Candidate[], limit: number, budget: number): number
  frontier(items: Candidate[], tasks: TaskMask[], limit: number, cells: number[], budget: number):
    { frontier: FrontierPoint[]; selected: number }
}
const length = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
const arrow = (a: Point, b: Point): Arrow => ({ kind: "arrow", x1: a.x, y1: a.y, x2: b.x, y2: b.y })
const line = (a: Point, b: Point): MarkShape => ({ ...arrow(a, b), kind: "line" })
const format = (x: number) => String(Number(x.toPrecision(4)))
function point(p: Point): Point {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) throw RangeError("Expected finite coordinates")
  return { x: p.x, y: p.y }
}
function checked(n: number) {
  if (!Number.isFinite(n)) throw RangeError("Motion measurement out of range")
  return n
}
function interval(a: MotionSample, b: MotionSample) {
  const ms = checked(b.atMs - a.atMs)
  if (!(ms > 0)) throw RangeError("Motion samples need strictly increasing event times")
  return ms / 1000
}
function measure(item: MotionItem, horizon: number) {
  const { id, kind, priority = 1, label = String(id), radius = 0 } = item
  if (!Number.isFinite(radius) || radius < 0) throw RangeError("Invalid subject radius")
  if (!(typeof id === "string" ? id.trim() : Number.isSafeInteger(id)) || typeof label !== "string" ||
      !label.trim() || !Number.isInteger(priority) || priority < 1 || priority > 255)
    throw TypeError("Expected a motion identity, label and priority from 1 to 255")
  const reading: MotionReading = { id, label, kind, priority, status: "stationary", description: label, anchor: { x: 0, y: 0 } }
  const shapes: MarkShape[] = []
  let anchor: Point
  let span = 0
  if (item.kind === "arrow") {
    anchor = point(item.to)
    reading.from = point(item.from)
    span = checked(length(reading.from, anchor))
    shapes.push(arrow(item.from, anchor))
    reading.description += " · authored arrow"
  } else if (item.kind === "torque" || item.kind === "rotation") {
    anchor = point(item.at)
    let signed: number
    if (item.kind === "rotation") {
      signed = reading.degreesPerSecond = checked(item.degreesPerSecond)
      reading.description += " · " + format(signed) + "°/s"
    } else {
      const r = point(item.armMetres), f = point(item.forceNewtons)
      reading.armMetres = r
      reading.forceNewtons = f
      signed = reading.torqueNm = checked(r.x * f.y - r.y * f.x)
      reading.description += " · " + format(signed) + " N·m"
    }
    // The circular arrow encodes sign only. Never infer force from a curve.
    if (signed !== 0) {
      reading.description += signed > 0 ? " counterclockwise" : " clockwise"
      const arc = (i: number) => {
        const angle = i * Math.PI / 8
        return { x: anchor.x + 14 * Math.cos(angle), y: anchor.y - Math.sign(signed) * 14 * Math.sin(angle) }
      }
      for (let i = 0; i < 10; i++) shapes.push(line(arc(i), arc(i + 1)))
      shapes.push(arrow(arc(10), arc(12)))
      span = 14
    }
  } else {
    if (!["trajectory", "speed", "velocity"].includes(kind) || !Array.isArray(item.samples) ||
        item.samples.length < 2 || item.samples.length > 16) throw TypeError("Expected 2 to 16 timed observations")
    const samples = reading.samples = Array.from(item.samples, p => ({ ...point(p), atMs: checked(p.atMs) }))
    let distance = 0
    for (let i = 1; i < samples.length; i++) {
      interval(samples[i - 1], samples[i])
      distance += length(samples[i - 1], samples[i])
    }
    const a = samples[samples.length - 2], b = samples[samples.length - 1]
    anchor = b
    const seconds = interval(a, b)
    const dx = b.x - a.x, dy = b.y - a.y
    const v = reading.velocity = { x: checked(dx / seconds), y: checked(dy / seconds) }
    const speed = reading.speed = checked(Math.hypot(v.x, v.y))
    reading.meanSpeed = checked(distance / interval(samples[0], b))
    if (samples.length > 2 && speed) {
      const p = samples[samples.length - 3], u = length(p, a)
      if (u) {
        const x = (a.x - p.x) / u, y = (a.y - p.y) / u
        const cross = y * (v.x / speed) - x * (v.y / speed)
        const dot = x * (v.x / speed) + y * (v.y / speed)
        // A reversal alone cannot establish which way the subject turned.
        if (cross || dot > 0) reading.turn = Math.atan2(cross, dot) * 180 / Math.PI
      }
    }
    reading.description += " · " + kind + " · " + format(speed) + " plot px/s"
    if (speed) {
      const heading = []
      if (v.x) heading.push(format(Math.abs(v.x)) + (v.x < 0 ? " left" : " right"))
      if (v.y) heading.push(format(Math.abs(v.y)) + (v.y < 0 ? " up" : " down"))
      reading.description += " · " + heading.join(", ") + " per second"
    }
    reading.description += " over " + format(seconds) + " s"
    if (reading.turn) reading.description += " · turn " + format(reading.turn) + "°"
    if (kind === "trajectory") {
      reading.description += " · path in plot units " + samples.map(p =>
        "(" + format(p.x) + ", " + format(p.y) + ") at +" + format(p.atMs - samples[0].atMs) + " ms").join(", ")
      // Preserve the trace through a pause, including its duration in replay.
      let end = samples.length - 1
      while (end && !length(samples[end - 1], b)) end--
      if (end) {
        for (let i = 1; i < end; i++) shapes.push(line(samples[i - 1], samples[i]))
        shapes.push(arrow(samples[end - 1], b))
        span = length(samples[end - 1], b)
      }
    } else {
      span = checked(speed * horizon)
      if (kind === "velocity") shapes.push(arrow({ x: b.x - v.x * horizon, y: b.y - v.y * horizon }, b))
      else {
        // The cap at both ends distinguishes a scalar ruler from a heading.
        const left = { x: b.x - span, y: b.y }
        shapes.push(line(left, b))
        for (const { x, y } of [left, b]) shapes.push(line({ x, y: y - 3 }, { x, y: y + 3 }))
      }
    }
  }
  reading.anchor = point(anchor)
  const annotation: ProjectedAnnotation = {
    id: "motion:" + JSON.stringify(id), pointId: id, origin: kind === "arrow" ? "authored" : "motion",
    kind, x: anchor.x, y: anchor.y, text: "", description: reading.description, shapes
  }
  return { reading, annotation, shapes, span }
}

// Use numeric and text IDs as distinct stable identities, even across sort changes.
const order = (a: Key, b: Key) => typeof a === typeof b ? (a < b ? -1 : a > b ? 1 : 0) : typeof a === "number" ? -1 : 1

export function planMotion(select: MotionSelector, request: MotionRequest, subjects?: Map<Key, AnnotationRect[]>): MotionScene {
  const { width, height, items, horizonMs = 1000, pixelsPerUnit = 1, limit = 6, ink = Math.ceil(width + height),
    retained = [], obstacles = [] } = request
  if (![width, height].every(n => Number.isFinite(n) && n > 0 && n <= 16384) ||
      !Number.isFinite(pixelsPerUnit) || pixelsPerUnit <= 0 || pixelsPerUnit > 1024 || !Number.isInteger(limit) || limit < 0 || limit > 16 || !Number.isInteger(ink) || ink < 0 ||
      ink > 1_000_000 || !Number.isFinite(horizonMs) || horizonMs < 1 || horizonMs > 86_400_000 ||
      !Array.isArray(items) || items.length > 4096 || !Array.isArray(obstacles) || obstacles.length > 100_000)
    throw RangeError("Invalid motion request or budget")
  if (request.minimize !== undefined && (!request.questions || !["ink", "footprint"].includes(request.minimize)))
    throw TypeError("Choose ink or footprint for a motion question")
  const seen = new Set<Key>(), prior = new Set(retained)
  const readings: MotionReading[] = []
  const ranked = items.map(item => {
    const candidate = measure(item, horizonMs / 1000)
    if (seen.has(item.id)) throw TypeError("Duplicate motion identity")
    seen.add(item.id)
    readings.push(candidate.reading)
    return candidate
  })
  // A withheld arrow never makes its underlying observation expendable.
  if (!subjects) {
    subjects = new Map()
    for (const [index, { id, anchor }] of readings.entries()) {
      const r = items[index].radius ?? 0
      subjects.set(id, [{ x: anchor.x - r, y: anchor.y - r, width: 2 * r, height: 2 * r }])
    }
  }
  const protectedBoxes = [...subjects.values()].flat().concat(obstacles)
  const grid = motionGrid(width, height, protectedBoxes, pixelsPerUnit)
  const goals = request.questions === undefined ? undefined : motionQuestions(request.questions, readings)
  const rank = (id: Key) => goals?.importance.get(id) ?? 0
  ranked.sort(({ reading: a }, { reading: b }) => rank(b.id) - rank(a.id) || b.priority - a.priority ||
    Number(prior.has(b.id)) - Number(prior.has(a.id)) || order(a.id, b.id))

  type Stroke = { reading: MotionReading; annotation: ProjectedAnnotation; cost: number; cells: Set<number>; added: number }
  const pool: (Omit<Stroke, "cells"> & { conflicts: number })[] = []
  const occupants = new Map<number, number>()
  const alternatives: Stroke[] = []
  let shortlistedOut = 0
  function add({ reading, annotation, cost, cells, added }: Stroke) {
    const bit = 1 << pool.length
    let conflicts = 0
    for (const cell of cells) {
      const priorMask = occupants.get(cell) ?? 0
      conflicts |= priorMask
      occupants.set(cell, priorMask | bit)
    }
    pool.forEach((other, i) => {
      if (other.reading === reading) conflicts |= 1 << i
      if (conflicts & (1 << i)) other.conflicts |= bit
    })
    pool.push({ reading, annotation, cost, added, conflicts })
  }
  for (const { reading, span, shapes, annotation } of ranked) {
    if (goals && !rank(reading.id)) { reading.status = "unasked"; continue }
    // A speed-scaled arrow can be unreadable while a fixed-depth heading
    // still answers direction. Only a moving subject can offer a heading.
    const canShowHeading = goals?.compact.has(reading.id)
    const tooSmall = span * pixelsPerUnit < 8
    if (tooSmall && !canShowHeading) { reading.status = span === 0 ? "stationary" : "too-small"; continue }
    if (pool.length === 16) { reading.status = "shortlist"; shortlistedOut++; continue }
    const boxes = subjects.get(reading.id)
    const full = tooSmall ? "too-small" : grid.cover(shapes, boxes)
    const choices: Stroke[] = []
    if (typeof full === "string") reading.status = full
    else if (!goals && full.cost > ink) reading.status = "ink"
    else choices.push({ reading, annotation, ...full })
    if (goals && canShowHeading) {
      const small = chevron(reading, pixelsPerUnit)
      const compact = grid.cover(small.shapes, boxes)
      if (typeof compact === "string") {
        if (tooSmall) reading.status = compact
      } else choices.push({ reading, ...compact, annotation: {
        ...annotation, kind: "heading", shapes: small.shapes,
        description: "Heading only. Source reading · " + reading.description
      } })
      if (!goals.original.has(reading.id)) choices.sort((a, b) => a.cost - b.cost)
    }
    // Give each subject one chance before filling remaining slots with alternatives.
    if (choices.length) add(choices[0])
    if (choices[1]) alternatives.push(choices[1])
  }
  for (const candidate of alternatives) {
    if (pool.length === 16) { shortlistedOut++; continue }
    add(candidate)
  }
  const candidates: Candidate[] = pool.map(({ reading: r, cost, conflicts }) =>
    [r.priority, cost, conflicts, prior.has(r.id)])
  let mask: number, utility = 0, used = 0, addedCells = 0
  let evidence: MotionEvidence | undefined
  if (goals) {
    const tasks: TaskMask[] = goals.answers.map(({ weight, subjects, requires }) => [weight,
      subjects.map(id => pool.reduce((bits, glyph, i) =>
        glyph.reading.id === id && requires !== "unavailable" &&
          (requires === "heading" || glyph.annotation.kind !== "heading") ? bits | (1 << i) : bits, 0))])
    const { frontier: points, selected } = select.frontier(candidates, tasks, limit,
      pool.map(g => request.minimize === "ink" ? 0 : g.added), ink)
    mask = selected
    goals.answers.forEach((a, i) => {
      a.covered = tasks[i][1].every(bits => (mask & bits) !== 0)
      if (a.covered) utility += a.weight
    })
    evidence = { answers: goals.answers, total: goals.total,
      frontier: points.map(([ink, utility, bits]) => ({
        ink, utility, cues: pool.filter((_, i) => bits & (1 << i)).length
      })) }
  } else mask = select.select(candidates, limit, ink)
  const visible: Key[] = [], annotations: ProjectedAnnotation[] = []
  pool.forEach(({ reading, cost, annotation, added }, i) => {
    if (mask & (1 << i)) {
      reading.status = "shown"
      reading.glyph = annotation.kind === "heading" ? "heading" : reading.kind
      annotations.push(annotation)
      visible.push(reading.id)
      used += cost
      addedCells += added
      if (!goals) utility += reading.priority
    }
  })
  // Explain the best available variant. A blocked long arrow should
  // never hide the real reason a shorter alternative was withheld.
  for (const reading of new Set(pool.map(c => c.reading))) {
    if (reading.status === "shown") continue
    const variants = pool.filter(c => c.reading === reading)
    const free = variants.filter(c => !(c.conflicts & mask))
    if (!free.length) {
      const blockers = variants.reduce((bits, c) => bits | c.conflicts, 0) & mask
      reading.status = "collision"
      reading.conflictsWith = pool.filter((_, i) => blockers & (1 << i)).map(c => c.reading.id)
    } else if (free.every(c => c.cost + used > ink)) reading.status = "ink"
    else reading.status = visible.length >= limit ? "limit" : "incomplete"
  }
  return { width, height, horizonMs, readings, annotations, visible, ...(evidence && { evidence }), obstacles: grid.reserved(occupants, mask),
    summary: visible.length + " of " + items.length + " motion cues shown. " +
      (items.length - visible.length) + " available as text only." +
      (evidence ? " Drawing covers " + evidence.answers.filter(q => q.covered).length +
        " of " + evidence.answers.length + " questions." : ""),
    selection: { limit, ink, used, addedCells, cellSize: grid.cell, utility, shortlistedOut, considered: pool.length } }
}

// One path per cue. SSR can use d on an SVG path, Canvas uses new Path2D(d).
export function motionPaths(scene: MotionScene) {
  return scene.annotations.map(note => ({
    id: note.pointId!, description: note.description!,
    d: note.shapes!.map(shape => {
      if (shape.kind === "arrow") return arrowPath(shape)
      if (shape.kind !== "line") throw TypeError("Expected a motion stroke")
      return "M" + shape.x1 + " " + shape.y1 + "L" + shape.x2 + " " + shape.y2
    }).join("")
  }))
}
