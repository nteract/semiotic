import { createRecordFrame, tripleWeightRange } from "../packages/layout-feed/record-frame.mjs"
import { suggestChartViews } from "../packages/communication/interop.mjs"

const sets = ["Clay", "Print", "Photo"]
const categories = ["Visit", "Make", "Teach"]
export const studio = {
  sets,
  dimensions: ["Hours", "Pieces", "Visits"].map(name => ({ name, domain: [0, 10] })),
  stages: ["Spring", "Summer", "Fall"].map(name => ({ name, categories }))
}
const names = ["Ada", "Bea", "Cy", "Dee", "Eli", "Flo", "Gus", "Hal"]
const measures = [[3,7,4], [6,1,3], [2,3,9], [8,4,2], [4,9,6], [7,6,8], [5,2,7], [9,8,5]]
const journeys = ["012", "001", "010", "122", "012", "111", "011", "101"]
function student(mask, index) {
  return {
    id: names[index], sets: sets.filter((_, i) => mask & (1 << i)),
    values: measures[index], path: Array.from(journeys[index], i => categories[i])
  }
}

// Change four memberships while preserving attendance, each studio's
// enrollment and all three pair weights. Five through eight stay put.
export function enrollment(later = false) {
  return [...(later ? [3, 5, 6, 0] : [7, 1, 2, 4]), 7, 3, 3, 5].map(student)
}

export function auditOverlap(frame) {
  const ties = frame.marks("weighted-matrix")
  const weights = [[0, 1], [0, 2], [1, 2]].map(([a, b]) =>
    ties.find(m => m.key.includes(sets[a]) && m.key.includes(sets[b]))?.value ?? 0)
  const rows = frame.rows()
  const total = rows.reduce((sum, r) => sum + r.weight, 0)
  const actual = rows.filter(r => r.sets.length === 3).reduce((sum, r) => sum + r.weight, 0)
  return { weights, actual, ...tripleWeightRange(total, ...weights) }
}

// Test what each summary alone discloses before the reader opens the
// ID table. Independent changes to measures and journeys prevent the
// recommender from learning a coincidence in this week's eight records.
function observations(rows) {
  const frame = createRecordFrame({ ...studio, data: rows })
  const { weights, actual } = auditOverlap(frame)
  const profiles = kind => frame.marks(kind).map(m => JSON.stringify([m.key, m.value])).sort()
  const edges = frame.marks("weighted-network")
  return {
    size: rows.length, pairs: weights, all: actual, groups: profiles("intersections"),
    isolated: sets.filter(s => !edges.some(m => m.key.includes(s))),
    measures: profiles("parallel-coordinates"), paths: profiles("trajectories")
  }
}
let cases
export function studioSignals() {
  if (!cases) {
    const tables = []
    for (let mask = 0; mask < 256; mask++) {
      const rows = names.flatMap((_, i) => mask & (1 << i) ? [student(i, i)] : [])
      tables.push(rows)
    }
    tables.push(enrollment(), enrollment(true))
    const worlds = []
    for (const rows of tables) {
      for (const flags of [0, 1, 2, 3]) {
        const [first, ...rest] = rows
        worlds.push(observations(first ? [{
          ...first, ...(flags & 1 && { values: [0, 0, 0] }), ...(flags & 2 && { path: ["Teach", "Teach", "Teach"] })
        }, ...rest] : []))
      }
    }
    cases = Object.fromEntries(Object.keys(worlds[0]).map(k => [k, worlds.map(w => w[k])]))
  }
  return cases
}

export const goals = {
  all: "How many joined all three studios?", measures: "Which measurements occur together?",
  paths: "Which routes did students take?", isolated: "Which studios stand apart?", pairs: "How many students do two studios share?"
}

export function advise(goal, familiar, protectPairs) {
  const candidates = [
    ["intersections", "groups"], ["parallel-coordinates", "measures"],
    ["trajectories", "paths"], ["weighted-network", "pairs", "isolated"]
  ].map(([id, ...readings]) => ({
    id, signals: ["size", ...readings], cost: 1, requires: [id], pairCost: 2,
    lesson: { anchor: "size", teaches: [id] }
  }))
  return suggestChartViews({ metaphor: {
    signals: studioSignals(), source: ["size", "pairs"], candidates,
    literacy: familiar ? candidates.map(c => c.id) : [],
    questions: [
      { id: "size", weight: 0, required: true },
      ...Object.keys(goals).map(id => ({
        id, weight: id === goal ? 6 : id === "pairs" ? 1 : 0, required: id === goal || id === "pairs" && protectPairs,
        directWeight: id === goal && id === "isolated" ? 4 : 0
      }))
    ]
  } })
}
