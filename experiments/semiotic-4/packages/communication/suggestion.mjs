import { fail, record, sequence, validText } from "./interop-profile.mjs"

const roles = { trend: ["x", "y"], "compare-categories": ["category", "value"], lookup: [] }

// The ready-view surface has at most three choices. Enumerate its seven
// possible menus. The native registry uses task masks for the same objective.
function solve(tasks, candidates, questions) {
  const optima = tasks.map((task, t) => {
    const winner = candidates.reduce((a, b) => a.scores[t] >= b.scores[t] ? a : b)
    return { task, chart: winner.component, score: winner.scores[t] }
  })
  const risks = candidates.map(({ component, scores, view }) => {
    const losses = optima.map(({ score }, t) => score - scores[t])
    const worstRegret = Math.max(...losses)
    const { task: worstTask, chart: alternative } = optima[losses.indexOf(worstRegret)]
    return { component, view, losses, worstRegret, worstTask, alternative,
      total: losses.reduce((a, b) => a + b, 0) }
  }).sort((a, b) => a.worstRegret - b.worstRegret || a.total - b.total)
  const menus = []
  for (let mask = 1; mask < 1 << risks.length; mask++) {
    const choices = risks.filter((_, i) => mask & (1 << i))
    const losses = tasks.map((_, t) => Math.min(...choices.map(c => c.losses[t])))
    menus.push({ choices, worst: Math.max(...losses) })
  }
  menus.sort((a, b) => a.worst - b.worst || a.choices.length - b.choices.length)
  const best = depth => menus.find(m => m.choices.length <= 2 ** depth)
  const exact = menus[0]
  const questionsToZero = Math.ceil(Math.log2(exact.choices.length))
  const plan = best(questions)
  const split = plan.choices.length === 1 ? exact.choices : plan.choices
  let nextQuestion = null
  if (questions && split.length > 1) {
    const yes = [], no = []
    for (const [t, task] of tasks.entries()) {
      const losses = split.map(c => c.losses[t])
      const group = losses.indexOf(Math.min(...losses))
      if (group < Math.ceil(split.length / 2)) yes.push(task)
      else no.push(task)
    }
    nextQuestion = { yes, no, remainingQuestions: questions - 1 }
  }
  return {
    suggestions: risks.map(({ view, losses, worstRegret, worstTask, alternative }) =>
      ({ ...view, decision: { losses, worstRegret, worstTask, alternative } })),
    decision: { possibleTasks: [...tasks], questions, optima,
      bestNow: risks[0].component, worstRegret: risks[0].worstRegret,
      guaranteedRegret: plan.worst, questionsToZero,
      regretByQuestions: Array.from({ length: questionsToZero + 1 }, (_, i) => best(i).worst),
      menu: plan.choices.map(choice => choice.component), nextQuestion }
  }
}

function preserve(continuity, fields, table) {
  if (continuity === undefined) return
  const path = "/decision/continuity"
  const { pin, source } = record(continuity, path, ["pin", "source"])
  record(pin, path + "/pin", ["id", "members", "scope", "generation", "sourceRevision", "origin"])
  record(source, path + "/source", ["scope", "generation", "sourceRevision"])
  if (!["declared", "retained"].includes(pin.origin) ||
      !(typeof pin.id === "string" ? pin.id.length : Number.isSafeInteger(pin.id)) ||
      !fields.id || typeof pin.scope !== "string" || !pin.scope.trim() ||
      pin.scope !== source.scope || pin.generation !== source.generation ||
      ![source.generation, source.sourceRevision, pin.sourceRevision].every(n => Number.isSafeInteger(n) && n >= 0)) {
    fail("SOURCE_MISMATCH", path, "Use stable IDs and the same source scope and generation")
  }
  const members = sequence(pin.members, path + "/pin/members")
  const ids = new Set(table.rows.map(row => row.id))
  if (!members.length || new Set(members).size !== members.length || members.some(id => !ids.has(id))) {
    fail("UNAVAILABLE_PIN", path, "The table must retain every distinct pinned ID")
  }
  return members
}

export function progressiveSuggestions(options, fixed) {
  record(options, "", ["rows", "fields", "audience", "plot", "decision"])
  const { rows, fields, audience, plot } = options
  record(fields, "/fields", ["id", "x", "y", "category", "value"])
  for (const [role, name] of Object.entries(fields)) validText(name, "/fields/" + role)
  const { possibleTasks, questions = 1, continuity } = record(options.decision, "/decision", ["possibleTasks", "questions", "continuity"])
  if (!Number.isInteger(questions) || questions < 0 || questions > 4) {
    fail("INVALID_BUDGET", "/decision/questions", "Choose zero to four yes/no questions")
  }
  const available = Object.keys(roles).filter(task => roles[task].every(key => Object.hasOwn(fields, key)))
  const tasks = possibleTasks === undefined ? available : sequence(possibleTasks, "/decision/possibleTasks")
  if (!tasks.length || new Set(tasks).size !== tasks.length || tasks.some(t => !available.includes(t))) {
    fail("UNSUPPORTED_INTENT", "/decision/possibleTasks", "Choose distinct tasks with their required fields")
  }
  const common = { rows, audience, plot }
  const lookup = fixed({ ...common, fields, intent: "lookup" })
  const table = lookup.suggestions[0]
  if (!table) return lookup
  const diagnostics = [...lookup.diagnostics]
  const members = preserve(continuity, fields, table.table)
  // Each available task awards its value to the existing safe default.
  // Preserve the table fallback for gaps, unsupported inputs and modality.
  const candidates = new Map()
  function candidate(view) {
    if (!candidates.has(view.component)) candidates.set(view.component, {
      component: view.component, view, scores: tasks.map(() => 0)
    })
    return candidates.get(view.component)
  }
  const tabular = candidate(table)
  for (const [t, task] of tasks.entries()) {
    if (task === "lookup") { tabular.scores[t] = 500; continue }
    const selected = Object.fromEntries(roles[task].map(role => [role, fields[role]]))
    if (fields.id) selected.id = fields.id
    const attempt = fixed({ ...common, fields: selected, intent: task })
    diagnostics.push(...attempt.diagnostics.filter(d => d.code !== "GENERATED_IDS"))
    const chart = attempt.suggestions.find(s => s.request)
    const drawn = chart?.request.rows.filter(row => roles[task].every(role => row[role] != null)) ?? []
    const score = task === "trend" ? (new Set(drawn.map(row => row.x)).size >= 4 ? 400 : 300) : 500
    if (chart && members) {
      // A bar of height zero has no visible area.
      const availableIds = new Set(drawn.filter(row => task !== "compare-categories" || row.value !== 0).map(row => row.id))
      if (members.some(id => !availableIds.has(id))) {
        diagnostics.push({ code: "INCOMPLETE_PIN", severity: "warning", path: "/decision/continuity",
          message: chart.component + " omits a pinned record. The table retains it." })
        tabular.scores[t] = score
        continue
      }
    }
    if (chart) candidate(chart)
    const preferred = chart && chart === attempt.suggestions[0] ? candidate(chart) : tabular
    preferred.scores[t] = score
  }
  return { ...solve(tasks, [...candidates.values()], questions), diagnostics }
}
