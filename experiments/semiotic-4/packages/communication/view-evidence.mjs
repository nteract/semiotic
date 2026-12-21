import { fail, record, sequence, validText } from "./interop-profile.mjs"
import { observationClasses } from "./metaphors.mjs"

const members = (values, mask) => values.filter((_, i) => mask & (1 << i))
const bits = (values, get) => values.reduce((acc, v, i) => acc | (get(v, i) ? 1 << i : 0), 0)
function count(mask) {
  let n = 0
  for (; mask; mask &= mask - 1) n++
  return n
}
function names(xs, path) {
  for (const id of sequence(xs, path)) validText(id, path)
  if (new Set(xs).size !== xs.length) fail("DUPLICATE_NAME", path, "Use distinct IDs")
  return xs
}
function bounded(n, min, max, path) {
  if (!Number.isInteger(n) || n < min || n > max)
    fail("INVALID_VALUE", path, `Expected a whole number from ${min} to ${max}`)
  return n
}
function catalog(rows, path, keys) {
  bounded(sequence(rows, path).length, 1, 12, path)
  return names(rows.map((r, i) => record(r, path + "/" + i, keys).id), path)
}

function compile(input) {
  const path = "/evidence"
  const { signals, views, questions, skills = [], budget = 1200, caseIndex } =
    record(input, path, ["signals", "views", "questions", "skills", "budget", "caseIndex", "preferReusable"])
  if (Object.hasOwn(input, "preferReusable") && typeof input.preferReusable !== "boolean")
    fail("INVALID_VALUE", path + "/preferReusable", "Expected a boolean")
  const known = new Set(names(skills, path + "/skills"))
  bounded(budget, 0, 1200, path + "/budget")
  const ids = catalog(views, path + "/views", ["id", "shows", "skills", "cost"])
  const goals = catalog(questions, path + "/questions", ["id", "weight", "required"])
  const weights = questions.map(({ weight = 1, required = false }) => {
    if (typeof required !== "boolean") fail("INVALID_REQUIREMENT", path + "/questions", "Use a boolean requirement")
    return bounded(weight, 1, 255, path + "/questions/weight")
  })
  const facts = [...new Set(views.flatMap(({ shows }) => names(shows, path + "/views/shows")))]
  bounded(facts.length, 1, 12, path + "/views/shows")
  const candidates = views.map(({ shows, cost, skills = [] }) => {
    if (!shows.length) fail("MISSING_EVIDENCE", path + "/views/shows", "Declare at least one reading")
    const needs = names(skills, path + "/views/skills").filter(s => !known.has(s))
    return { mask: bits(facts, f => shows.includes(f)), needs, cost: bounded(cost, 1, 100, path + "/views/cost") }
  })
  record(signals, path + "/signals")
  const columns = [...new Set([...facts, ...goals])]
  for (const key of columns) {
    if (!Object.hasOwn(signals, key)) fail("MISSING_EVIDENCE", path + "/signals", "Missing signal " + key)
    const values = sequence(signals[key], path + "/signals")
    bounded(values.length, 2, 512, path + "/signals")
    for (const v of values) if (Array.isArray(v)) sequence(v, path + "/signals")
  }
  const rows = signals[goals[0]]
  if (caseIndex !== undefined) bounded(caseIndex, 0, rows.length - 1, path + "/caseIndex")
  let classes
  try { classes = observationClasses(signals, columns, rows) }
  catch (error) {
    if (!(error instanceof TypeError || error instanceof RangeError)) throw error
    fail("INVALID_EVIDENCE", path + "/signals", error.message)
  }
  const reads = facts.map(id => classes.get(id)), answers = goals.map(id => classes.get(id))
  if (answers.some(xs => xs.every(x => x === 0)))
    fail("CONSTANT_QUESTION", path + "/questions", "Supply cases with different answers to every question")
  return { reads, answers, facts, ids, goals, candidates, weights, caseIndex, budget,
    required: bits(questions, q => q.required) }
}

// A pair with different answers defeats every subset of the signals on
// which it agrees. Compile the union of these failures once per request.
// This portable path keeps CLI and framework consumers independent of WASM.
function lossIndex(reads, answers, current) {
  const lost = new Uint16Array(1 << reads.length)
  const n = reads[0].length
  for (let i = current ?? 0; i < (current === undefined ? n : current + 1); i++) {
    for (let j = current === undefined ? i + 1 : 0; j < n; j++) {
      let differing = 0, equal = 0
      for (let k = 0; k < answers.length; k++) if (answers[k][i] !== answers[k][j]) differing |= 1 << k
      if (!differing) continue
      for (let k = 0; k < reads.length; k++) if (reads[k][i] === reads[k][j]) equal |= 1 << k
      lost[equal] |= differing
    }
  }
  for (let bit = 1; bit < lost.length; bit *= 2)
    for (let m = 0; m < lost.length; m++) if (!(m & bit)) lost[m] |= lost[m | bit]
  return lost
}

// Recover the actual obstruction only on request. Equality of every
// remaining observation and disagreement on one answer are both checkable.
function witness(model, mask, target, current, neededIn) {
  const columns = members(model.reads, mask)
  const seen = new Map()
  // When auditing an omission, retain whole ambiguous classes, including
  // cases seen before their first conflicting answer.
  const ambiguous = new Set()
  let first = null
  const key = i => columns.map(col => col[i]).join("/")
  if (current !== undefined) seen.set(key(current), current)
  for (let i = 0; i < model.reads[0].length; i++) {
    const k = key(i), j = seen.get(k)
    if (j === undefined) {
      if (current === undefined) seen.set(k, i)
      continue
    }
    const q = model.answers.findIndex((col, t) => (target & (1 << t)) && col[i] !== col[j])
    if (q === -1) continue
    first ??= { question: model.goals[q], cases: [j, i] }
    if (!neededIn) return first
    ambiguous.add(k)
  }
  if (neededIn) {
    for (let i = 0; i < model.reads[0].length; i++)
      if ((current === undefined || current === i) && ambiguous.has(key(i))) neededIn.push(i)
  }
  return first
}

const cheaper = (a, b) => a.cost - b.cost || count(a.views) - count(b.views) ||
  count(a.mask) - count(b.mask) || a.views - b.views

function arrangements({ candidates, goals, weights, required }, lost) {
  const all = (1 << goals.length) - 1
  const menus = [{ mask: 0, cost: 0, views: 0, readable: true, covered: 0, weight: 0 }]
  for (const [i, view] of candidates.entries()) {
    const bit = 1 << i
    for (let j = 0; j < bit; j++) {
      const prev = menus[j], mask = prev.mask | view.mask
      const covered = all ^ lost[mask]
      const weight = weights.reduce((n, w, k) => n + (covered & (1 << k) ? w : 0), 0)
      menus.push({ views: bit | j, mask, cost: prev.cost + view.cost, covered, weight,
        readable: prev.readable && !view.needs.length })
    }
  }
  const eligible = menus.filter(m => m.weight && (m.covered & required) === required)
  eligible.sort((a, b) => a.cost - b.cost || b.weight - a.weight || cheaper(a, b))
  const frontier = []
  for (const m of eligible) if (m.readable && m.weight > (frontier.at(-1)?.weight ?? 0)) frontier.push(m)
  return { menus, eligible, frontier }
}

// Minimum cardinality and indispensable members are different questions.
// Intersect all sufficient sets, including larger alternative bases.
function minimum(facts, lost, available, target) {
  let smallest = available, essential = available
  for (let mask = available; mask; mask = (mask - 1) & available) {
    if (lost[mask] & target) continue
    essential &= mask
    if (count(mask) < count(smallest) || (count(mask) === count(smallest) && mask < smallest)) smallest = mask
  }
  return { signals: members(facts, smallest), essential: members(facts, essential) }
}

function checkedLoss({ reads, answers, facts, goals }, engine, current) {
  const lost = engine ? engine.viewEvidence(reads, answers, current) : lossIndex(reads, answers, current)
  if (lost.length !== 1 << facts.length || lost[0] !== (1 << goals.length) - 1 ||
      !lost.every(value => Number.isInteger(value) && value >= 0 && value < (1 << goals.length)))
    throw Error("Invalid evidence index")
  return lost
}

export function evidenceSuggestions(options, engine) {
  record(options, "", ["evidence"])
  const model = compile(options.evidence)
  const { candidates, ids, reads, facts, goals, caseIndex, budget, required } = model
  const lost = checkedLoss(model, engine, caseIndex)
  const { menus, eligible, frontier } = arrangements(model, lost)
  const describe = m => ({ views: members(ids, m.views), signals: members(facts, m.mask),
    cost: m.cost, weight: m.weight, covered: members(goals, m.covered) })
  const affordable = frontier.filter(m => m.cost <= budget)
  let winner = affordable.at(-1)
  // Keep the exact questions, cost and panel count. Only resolve a tie in
  // the selected plan, without silently exchanging equal-weight answers.
  if (winner && caseIndex !== undefined && options.evidence.preferReusable) {
    let globalLoss
    for (const plan of eligible) {
      if (plan.cost > winner.cost) break
      if (plan === winner || !plan.readable || plan.cost !== winner.cost ||
          plan.covered !== winner.covered || count(plan.views) !== count(winner.views)) continue
      globalLoss ??= checkedLoss(model, engine)
      if (!(globalLoss[winner.mask] & winner.covered)) break
      if (!(globalLoss[plan.mask] & winner.covered)) {
        winner = plan
        affordable[affordable.length - 1] = plan
        break
      }
    }
  }
  const next = frontier[affordable.length]
  // A lesson must preserve all the answers the reader can already obtain. It
  // earns its place by answering more within the budget, or by giving the same
  // answers for less effort or fewer panels. The one that answers most is
  // offered, with the plan order breaking ties.
  const lessons = eligible.filter(m => !m.readable && m.cost <= budget && (!winner ||
    ((m.covered & winner.covered) === winner.covered && (m.weight > winner.weight ||
      (cheaper(m, winner) < 0 && (m.cost < winner.cost || count(m.views) < count(winner.views)))))))
  const lesson = winner
    ? lessons.reduce((best, m) => !best || m.weight > best.weight ? m : best, undefined)
    : lessons[0]
  const result = { diagnostics: [], scope: caseIndex === undefined ? "all" : "current", cases: reads[0].length,
    suggestions: affordable.map(describe).reverse(), next: next ? describe(next) : null,
    lesson: lesson ? { ...describe(lesson), skills: [...new Set(members(candidates, lesson.views).flatMap(c => c.needs))] } : null }
  const all = (1 << facts.length) - 1
  if (!winner) {
    const readable = candidates.reduce((m, v) => v.needs.length ? m : m | v.mask, 0)
    const reason = next ? "budget" : eligible.length ? "skills" : "indistinguishable"
    return { ...result, best: null, reason, witness: next ? null :
      witness(model, reason === "skills" ? readable : all, required || (1 << goals.length) - 1, caseIndex) }
  }
  const { mask, covered, views, cost } = winner
  if (witness(model, mask, covered, caseIndex)) throw Error("Inconsistent evidence index: ambiguous answer")
  let cheaperRejected = 0
  for (const menu of menus) if (menu.readable && menu.cost < cost) {
    if (!(lost[menu.mask] & covered)) throw Error("Inconsistent evidence index: cheaper alternative")
    cheaperRejected++
  }
  const necessary = []
  for (const [i, id] of ids.entries()) if (views & (1 << i)) {
    const less = menus[views ^ (1 << i)]
    const neededIn = []
    const pair = witness(model, less.mask, covered, caseIndex, neededIn)
    if (!pair) throw Error("Inconsistent evidence index: redundant chart")
    necessary.push({ view: id, ...pair, neededIn })
  }
  const best = { ...describe(winner), necessary, minimum: minimum(facts, lost, mask, covered),
    catalogMinimum: minimum(facts, lost, all, covered),
    cheaperRejected,
    reuseFailure: caseIndex === undefined ? null : witness(model, mask, covered) }
  return { ...result, best }
}
