import type { Box, MarkSet, ProjectedMark } from "./marks.js"

/** The order and breaks returned by the native treemap-optimal request. */
export interface StripPlan {
  readonly axis: "horizontal" | "vertical"
  readonly strips: readonly (readonly string[])[]
}
interface Ratio { numerator: bigint; denominator: bigint }
const larger = (a: Ratio, b: Ratio) =>
  a.numerator * b.denominator > b.numerator * a.denominator ? a : b

function checkPlan(plan: StripPlan, order: readonly string[]) {
  if (!["horizontal", "vertical"].includes(plan.axis) || !Array.isArray(plan.strips))
    throw Error("Invalid strip plan")
  let index = 0
  for (const strip of plan.strips) {
    if (!Array.isArray(strip) || !strip.length) throw Error("Invalid strip plan")
    for (const id of strip) {
      if (typeof id !== "string") throw Error("Invalid strip member")
      if (id !== order[index++]) return false
    }
  }
  return index === order.length
}

// Evaluate *both* plans against today's siblings. Avoid a rounded percentage
// or division near the boundary changing the decision.
export function revisitPartition(marks: MarkSet, root: string, width: number, height: number,
  fresh: StripPlan, previous: StripPlan, allowanceBps: number) {
  const parent = marks.get(root)
  const weights = parent.subjects.map(id => marks.get(id).value)
  if (parent.kind !== "sum" || ![width, height, parent.value, ...weights]
    .every(n => Number.isSafeInteger(n) && n > 0)) throw RangeError("Expected positive integer sizes and weights")
  if (!Number.isSafeInteger(allowanceBps) || allowanceBps < 0) throw RangeError("Expected nonnegative integer basis points")
  if (!checkPlan(fresh, parent.subjects)) throw Error("Fresh plan does not match the current sibling order")
  function aspect(plan: StripPlan) {
    let worst: Ratio = { numerator: 1n, denominator: 1n }
    const [across, deep] = plan.axis === "horizontal" ? [width, height] : [height, width]
    for (const strip of plan.strips) {
      const mass = strip.reduce((sum, id) => sum + BigInt(marks.get(id).value), 0n)
      const denominator = BigInt(deep) * mass * mass
      for (const id of strip) {
        const numerator = BigInt(across) * BigInt(marks.get(id).value) * BigInt(parent.value)
        worst = larger(worst, larger({ numerator, denominator }, { numerator: denominator, denominator: numerator }))
      }
    }
    return worst
  }
  const baseline = aspect(fresh)
  const prior = checkPlan(previous, parent.subjects) ? aspect(previous) : null
  const retained = prior !== null &&
    prior.numerator * baseline.denominator * 10000n <=
    baseline.numerator * prior.denominator * (10000n + BigInt(allowanceBps))
  const ratio = (r: Ratio) => ({ numerator: String(r.numerator), denominator: String(r.denominator) })
  return {
    plan: retained ? previous : fresh,
    reason: !prior ? "siblings-changed" : retained ? "within-allowance" : "shape-limit",
    retained, freshAspect: ratio(baseline), priorAspect: prior && ratio(prior)
  }
}

// A shared cumulative boundary is both the end of one rectangle and the
// start of its neighbor. The final child always reaches the parent edge.
function cut(box: Box, horizontal: boolean, weights: number[]): Box[] {
  const total = weights.reduce((sum, value) => sum + value, 0)
  if (!Number.isFinite(total) || weights.some(w => !Number.isFinite(w) || w <= 0))
    throw RangeError("Expected positive partition weights")
  const [start, size] = horizontal ? [box.x, box.width] : [box.y, box.height]
  let before = start, sum = 0
  return weights.map((value, i) => {
    sum += value
    const end = i + 1 === weights.length ? start + size : start + size * (sum / total)
    if (!Number.isFinite(end) || end <= before) throw RangeError("Partition boundary is not representable")
    const part = horizontal ? { ...box, x: before, width: end - before }
      : { ...box, y: before, height: end - before }
    before = end
    return part
  })
}

/** Stack a sum, or distribute its children in ordered strips. Each interior
 * child can itself be stacked or tiled. The same evidence travels with it. */
export function partitionMarks(marks: MarkSet, root: string, box: Box,
  plans: ReadonlyMap<string, StripPlan> = new Map()): readonly ProjectedMark[] {
  if (![box.x, box.y, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0)
    throw RangeError("Invalid partition bounds")
  const todo = [{ id: root, box }]
  const result: ProjectedMark[] = []
  const weight = (id: string) => marks.get(id).value
  while (todo.length) {
    const node = todo.pop()!
    const { id, kind, subjects, value } = marks.get(node.id)
    if (value <= 0) throw RangeError("Expected positive partition weights")
    result.push(marks.project(id, { ...node.box, kind: "rect" }))
    if (kind !== "sum") continue
    const plan = plans.get(id) ?? { axis: "horizontal", strips: [subjects] }
    if (!checkPlan(plan, subjects)) throw Error("Plan must cover siblings exactly once in order")
    const horizontal = plan.axis === "horizontal"
    const strips = cut(node.box, !horizontal, plan.strips.map(ids => ids.reduce((n, key) => n + weight(key), 0)))
    for (let s = strips.length - 1; s >= 0; s--) {
      const ids = plan.strips[s]
      const boxes = cut(strips[s], horizontal, ids.map(weight))
      for (let i = ids.length - 1; i >= 0; i--) todo.push({ id: ids[i], box: boxes[i] })
    }
  }
  return Object.freeze(result)
}
