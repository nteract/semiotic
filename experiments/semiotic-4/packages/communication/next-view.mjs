import { assessMetaphor } from "./metaphors.mjs"
import { fail, record, sequence } from "./interop-profile.mjs"

function units(n) {
  if (!Number.isInteger(n) || n < 0 || n > 10000) throw RangeError("Use integer priorities and costs from 0 to 10000")
  return n
}

function names(list) {
  sequence(list, "/metaphor")
  if (list.length > 64 || new Set(list).size !== list.length ||
      list.some(id => typeof id !== "string" || !id.trim())) throw TypeError("Expected distinct names")
  return list
}

// Optimize over exactly the offered readings. The source remains a real
// competitor. A paired alternative is offered only with an explicit cost.
export function nextView(options) {
  record(options, "", ["metaphor"])
  const path = "/metaphor"
  try {
    const { signals, source, questions, candidates, literacy = [], budget = 10000 } =
      record(options.metaphor, path, ["signals", "source", "questions", "candidates", "literacy", "budget"])
    record(signals, path + "/signals")
    const known = new Set(names(literacy))
    units(budget)
    sequence(questions, path + "/questions")
    const bonuses = questions.map(question => {
      const { directWeight = 0 } = record(question, path + "/questions", ["id", "weight", "required", "directWeight"])
      return units(directWeight)
    })
    sequence(candidates, path + "/candidates")
    names(candidates.map(c => record(c, path + "/candidates", ["id", "signals", "cost", "requires", "pairCost", "lesson"]).id))
    const compare = target => assessMetaphor({ signals, source, target, questions })
    const suggestions = [], rejected = []
    function consider(id, mode, cost, needs, assessment, solo) {
      const { answers, weightByRole, blocked } = assessment
      const direct = answers.reduce((sum, q, i) =>
        sum + bonuses[i] * (Number(q.directTo) - Number(q.directFrom)), 0)
      const score = weightByRole.gained - weightByRole.lost + direct - cost
      const overBudget = cost > budget
      const result = { id, mode, score, cost, direct, needs, overBudget, assessment, solo }
      if (needs.length || overBudget || blocked.length) rejected.push(result)
      else suggestions.push(result)
    }
    const stay = compare(source)
    consider(null, "stay", 0, [], stay, stay)
    for (const { id, signals: target, cost = 0, requires = [], pairCost, lesson } of candidates) {
      const solo = compare(target)
      const needs = names(requires).filter(skill => !known.has(skill))
      consider(id, "replace", units(cost), needs, solo, solo)
      let teaches = []
      if (lesson !== undefined) {
        record(lesson, path + "/lesson", ["anchor", "teaches"])
        teaches = names(lesson.teaches)
        if (pairCost === undefined || teaches.some(s => !requires.includes(s)) ||
            !solo.answers.some(q => q.id === lesson.anchor && q.role === "shared"))
          throw TypeError("A lesson needs a paired view, a shared question and skills the view uses")
      }
      if (pairCost !== undefined) {
        const together = compare([...new Set([...source, ...target])])
        consider(id, "pair", cost + units(pairCost), needs.filter(s => !teaches.includes(s)), together, solo)
      }
    }
    // Stable ties prefer less effort, then staying and the declared order.
    suggestions.sort((a, b) => b.score - a.score || a.cost - b.cost)
    return { suggestions, rejected, diagnostics: [] }
  } catch (error) {
    if (!(error instanceof TypeError || error instanceof RangeError)) throw error
    fail("INVALID_METAPHOR", path, error.message)
  }
}
