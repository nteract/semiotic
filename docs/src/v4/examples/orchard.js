import story from "../../../../experiments/semiotic-4/target/docs-assets/orchard.json"
import { orchard } from "../../../../experiments/semiotic-4/examples/orchard.mjs"
import { composeMarks, partitionMarks, revisitPartition } from "../../../../experiments/semiotic-4/packages/static-host/dist/index.js"

export const { input, before, after, moved } = story
export const { families, width, height } = input
export const monday = composeMarks(orchard(input).definitions)
export const friday = composeMarks(orchard(input, true).definitions)
export const varieties = families.flatMap(f => f.varieties.map((v, i) => ({ ...v, family: f, i })))
export const leaves = new Map(varieties.map(v => [v.id, v]))
export const palette = {
  apples: ["#af392b", "#bc4831"],
  pears: ["#496b37", "#51743a", "#637b36"],
  plums: ["#5b426d", "#876195"],
  peaches: ["#99470f", "#b95714"]
}
export const signed = n => n > 0 ? "+" + n : String(n)
const familyByMark = new Map(families.flatMap(f => [
  [f.id, f], ["change-" + f.id, f], ["line-" + f.id, f]
]))
export const fruitOf = m => leaves.get(m.id)?.family ?? familyByMark.get(m.id)
export const caption = m => m.kind === "reading"
  ? m.label + " · " + fruitOf(m).label + " · " + m.value + " crates"
  : m.label + " · " + signed(m.value) + " crates since last week"

export function mapFor(marks, plan) {
  return partitionMarks(marks, "market", { x: 0, y: 0, width, height }, new Map([["market", plan]]))
}
export const firstMap = mapFor(monday, before)
export const compare = bps => revisitPartition(friday, "market", width, height, after, before, bps)

const bySize = (a, b) => b.crates - a.crates
const ranked = [...varieties].sort(bySize)
export const rank = ranked.map((v, i) => monday.project(v.id,
  { kind: "rect", x: 143, y: 40 + i * 39, height: 28, width: v.crates * 24 }))
export const grouped = varieties.map((v, i) => monday.project(v.id,
  { kind: "rect", x: 143, y: 35 + i * 36 + families.indexOf(v.family) * 17, height: 27, width: v.crates * 24 }))
export const stacks = families.flatMap((f, i) => partitionMarks(monday, f.id, {
  x: 28, y: 56 + i * 91, width: monday.get(f.id).value * 12.4, height: 52
}).slice(1))

export const zero = 305
function changes(primary) {
  const origin = primary ? zero : 515
  const scale = primary ? 36 : 7
  return families.map((f, i) => {
    const id = "change-" + f.id
    const y = 82 + i * 91
    return monday.project(id,
      { kind: "arrow", x1: origin, y1: y, x2: origin + monday.get(id).value * scale, y2: y },
      primary ? "chart" : "annotation")
  })
}
export const arrows = changes(true)
export const notes = changes(false)
const leader = arrows.reduce((a, b) => a.value >= b.value ? a : b)
const tip = leader.shape
export const guide = monday.project("line-" + fruitOf(leader).id,
  { kind: "line", x1: tip.x2, y1: tip.y2 - 8, x2: tip.x2, y2: tip.y2 - 55 }, "annotation")
