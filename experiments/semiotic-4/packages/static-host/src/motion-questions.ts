import type { MotionReading } from "./motion-annotations.js"

type Key = MotionReading["id"]
export type MotionQuestion = {
  id: string
  weight?: number
} & (
  | { kind: "separation"; subjects: readonly [Key, Key] }
  | { kind: "direction" | "speed" | "original"; subjects: readonly Key[] }
)
export interface MotionAnswer {
  id: string
  kind: MotionQuestion["kind"]
  subjects: readonly Key[]
  weight: number
  /** Minimum evidence required by the policy. Full arrows also supply headings. */
  requires: "heading" | "original" | "unavailable"
  /** Instantaneous sign from the latest plotted velocities, never a collision prediction. */
  separation?: "closing" | "opening" | "level"
  covered: boolean
}
export interface MotionEvidence {
  answers: MotionAnswer[]
  total: number
  /** Every gain in covered weight at its lowest total stroke cost, for this cue limit. */
  frontier: { ink: number; utility: number; cues: number }[]
}
export type TaskMask = [weight: number, clauses: number[]]
export type FrontierPoint = [ink: number, utility: number, mask: number]

// Signed integer multiples of 2^-1074. This keeps decisions on narrow sector
// boundaries exact for the finite binary64 positions and velocities supplied.
function units(x: number): bigint {
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0)
  const e = bits >> 52n
  const mantissa = bits & ((1n << 52n) - 1n)
  const n = e ? ((1n << 52n) + mantissa) << (e - 1n) : mantissa
  return x < 0 ? -n : n
}

// Integer boundary rays avoid trigonometric rounding. The angle of a
// chevron encodes an entire sector. Its length is always uninformative.
type Vector = { x: number; y: number }
function sector(v: Vector) {
  const x = Math.sign(v.x), y = Math.sign(v.y)
  if (2 * Math.abs(v.y) <= Math.abs(v.x))
    return { x, y: 0, rays: [{ x: 2*x, y: -1 }, { x: 2*x, y: 1 }] }
  if (2 * Math.abs(v.x) <= Math.abs(v.y))
    return { x: 0, y, rays: [{ x: -1, y: 2*y }, { x: 1, y: 2*y }] }
  return { x, y, rays: [{ x: 2*x, y }, { x, y: 2*y }] }
}

export function chevron(reading: MotionReading, scale: number) {
  const { x, y } = sector(reading.velocity!)
  const depth = Math.max(6, 8 / scale)
  return { shapes: headingLines(reading.anchor, { x, y }, depth), span: depth }
}

// A velocity reading uses a quantized sector. An ordered path follows its
// exact tangent. Both use the same fixed-depth symbol without a speed scale.
export function headingLines({ x: x2, y: y2 }: Vector, { x, y }: Vector, depth: number) {
  const k = depth / Math.hypot(x, y)
  return [-0.65, 0.65].map(side => ({
    kind: "line" as const, x1: x2 - k * (x + y * side), y1: y2 - k * (y - x * side), x2, y2
  }))
}

function separation(a: MotionReading, b: MotionReading): Pick<MotionAnswer, "requires" | "separation"> {
  if (a.kind !== "velocity" || b.kind !== "velocity" || !a.speed || !b.speed ||
      a.samples!.at(-1)!.atMs !== b.samples!.at(-1)!.atMs)
    return { requires: "unavailable" }
  const dx = units(b.anchor.x) - units(a.anchor.x)
  const dy = units(b.anchor.y) - units(a.anchor.y)
  if (!dx && !dy) return { requires: "unavailable" }
  const va = a.velocity!, vb = b.velocity!
  const rate = dx * (units(va.x) - units(vb.x)) + dy * (units(va.y) - units(vb.y))
  const project = (p: Vector) => dx * BigInt(p.x) + dy * BigInt(p.y)
  // A strictly signed gap rate for every compatible velocity pair
  // requires weak agreement on all four edges and strict agreement
  // throughout at least one sector. A single tangent edge is harmless.
  const [p, q] = sector(va).rays.map(project)
  const [s, t] = sector(vb).rays.map(r => -project(r))
  const certifies = (a: bigint, b: bigint, c: bigint, d: bigint) =>
    a >= 0n && b >= 0n && c >= 0n && d >= 0n && ((a > 0n && b > 0n) || (c > 0n && d > 0n))
  const sufficient = certifies(p, q, s, t) || certifies(-p, -q, -s, -t)
  return { requires: sufficient ? "heading" : "original",
    separation: rate > 0n ? "closing" : rate < 0n ? "opening" : "level" }
}

export function motionQuestions(questions: readonly MotionQuestion[], readings: MotionReading[]) {
  if (!Array.isArray(questions) || !questions.length || questions.length > 32)
    throw RangeError("Expected 1 to 32 motion questions")
  const known = new Map(readings.map(r => [r.id, r]))
  const seen = new Set<string>()
  const importance = new Map<Key, number>()
  const compact = new Set<Key>(), original = new Set<Key>()
  const answers: MotionAnswer[] = []
  let total = 0
  for (const q of questions as readonly MotionQuestion[]) {
    const { id, weight = 1, subjects, kind } = q
    if (typeof id !== "string" || !id.trim() || seen.has(id) ||
        !Number.isInteger(weight) || weight < 1 || weight > 255 ||
        !["direction", "speed", "original", "separation"].includes(kind) ||
        !Array.isArray(subjects) || !subjects.length || subjects.length > 16 ||
        subjects.some(k => typeof k === "string" ? !k.trim() : !Number.isSafeInteger(k)) ||
        new Set(subjects).size !== subjects.length || (kind === "separation" && subjects.length !== 2))
      throw TypeError("Invalid or duplicate motion question")
    seen.add(id)
    total += weight
    const answer: MotionAnswer = { id, weight, subjects: [...subjects], kind, covered: false, requires: "original" }
    const rows = subjects.map(k => known.get(k))
    if (rows.some(r => !r)) answer.requires = "unavailable"
    else if (kind === "separation") Object.assign(answer, separation(rows[0]!, rows[1]!))
    else if (kind === "direction") answer.requires =
      rows.every(r => r!.kind === "velocity" && r!.speed) ? "heading" : "unavailable"
    else if (kind === "speed" && rows.some(r => r!.kind !== "velocity" && r!.kind !== "speed"))
      answer.requires = "unavailable"
    if (answer.requires !== "unavailable") for (const key of subjects) {
      importance.set(key, (importance.get(key) ?? 0) + weight)
      if (answer.requires === "heading") compact.add(key)
      else original.add(key)
    }
    answers.push(answer)
  }
  return { answers, total, importance, compact, original }
}
