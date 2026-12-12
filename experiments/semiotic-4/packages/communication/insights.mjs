import { fail, record, sequence, validText } from "./interop-profile.mjs"

// Evidence names belong to one linked table. Repetition never supplies a
// missing observation. The catalog order doubles as the teaching order.
function names(values, path) {
  sequence(values, path)
  for (const value of values) validText(value, path)
  if (new Set(values).size !== values.length) fail("DUPLICATE_NAME", path, "Use distinct names")
  return values
}

function memoryKey(key, path) {
  if (typeof key !== "string" || !key.trim() || key.length > 8192)
    fail("INVALID_KEY", path, "Use a nonempty evidence key up to 8192 characters")
}

function integer(value, path, min, max) {
  if (!Number.isInteger(value) || value < min || value > max)
    fail("INVALID_VALUE", path, `Expected an integer from ${min} to ${max}`)
  return value
}

function catalog(items, path) {
  sequence(items, path)
  if (!items.length || items.length > 12) fail("INVALID_CATALOG", path, "Provide 1 to 12 entries")
  const ids = items.map((item, i) => record(item, path + "/" + i).id)
  names(ids, path)
  return ids
}

function covers(claim, views) {
  return claim.requires.every(atom => views.some(view => view.shows.includes(atom)))
}

function cheaper(a, b) {
  return a.cost - b.cost || a.views.length - b.views.length
}

const effort = item => item.plan?.cost ?? Infinity
const byTie = (a, b) => effort(a) - effort(b) || a.order - b.order
const rank = (a, b) => b.score - a.score || byTie(a, b)

// Invert the integer score. There must be a positive return, and an
// additional point if a tie goes to the best competing question.
function threshold(item, ranked) {
  if (!item.plan || !item.strength) return null
  const rival = ranked[0] === item ? ranked[1] : ranked[0]
  const target = rival ? Math.max(1, rival.score + Number(byTie(item, rival) > 0)) : 1
  const required = (target + 10 * item.plan.cost) * (item.familiar ? 4 : 1)
  const weight = Math.ceil(required / item.strength)
  return weight <= 10 ? weight : null
}

export function planInsightViews({ claims, views, visits }) {
  const ids = catalog(claims, "/claims")
  catalog(views, "/views")
  sequence(visits, "/visits")
  if (!visits.length || visits.length > 100) fail("INVALID_HISTORY", "/visits", "Provide 1 to 100 reader snapshots")
  for (const claim of claims) {
    integer(claim.strength, "/claims/strength", 0, 100)
    memoryKey(claim.key, "/claims/key")
    if (!names(claim.requires, "/claims/requires").length)
      fail("MISSING_EVIDENCE", "/claims/requires", "A claim needs evidence")
  }
  if (new Set(claims.map(c => c.key)).size !== claims.length)
    fail("DUPLICATE_KEY", "/claims/key", "Use distinct evidence keys")
  for (const view of views) {
    integer(view.cost, "/views/cost", 1, 100)
    names(view.shows, "/views/shows")
    names(view.skills, "/views/skills")
  }

  // Enumerate each nonempty subset once, including subsets made useful only
  // by a particular conjunction. Ties keep the first catalog mask.
  const menus = []
  for (let mask = 1; mask < 2 ** views.length; mask++) {
    const members = views.filter((_, i) => mask & (1 << i))
    menus.push({
      views: members.map(v => v.id),
      skills: [...new Set(members.flatMap(v => v.skills))],
      cost: members.reduce((sum, view) => sum + view.cost, 0),
      supports: claims.filter(c => covers(c, members)).map(c => c.id)
    })
  }
  menus.sort(cheaper)
  const options = claims.map(c => menus.filter(m => m.supports.includes(c.id)))
  return visits.map((visit, t) => {
    const path = "/visits/" + t
    const { weights, skills, budget, known = [] } = record(visit, path, ["weights", "skills", "budget", "known"])
    names(skills, path + "/skills")
    sequence(known, path + "/known")
    for (const key of known) memoryKey(key, path + "/known")
    integer(budget, path + "/budget", 0, 1200)
    record(weights, path + "/weights", ids)
    const memory = new Set(known)
    const tasks = claims.map(({ id, key, strength }, order) => {
      const weight = integer(Object.hasOwn(weights, id) ? weights[id] : 0, path + "/weights/" + id, 0, 10)
      const familiar = memory.has(key)
      const value = Math.floor(strength * weight / (familiar ? 4 : 1))
      return { id, order, strength, weight, familiar, value }
    })
    function evaluate(learned) {
      const available = m => m.cost <= budget && m.skills.every(s => learned.has(s))
      return tasks.map(task => {
        const menu = options[task.order].find(available)
        const plan = menu ? { views: [...menu.views], cost: menu.cost } : null
        const score = plan ? Math.max(0, task.value - 10 * plan.cost) : 0
        return { ...task, plan, score }
      }).sort(rank)
    }

    const current = new Set(skills)
    const ranked = evaluate(current)
    const suggestions = ranked.map(item => {
      const { id, weight, familiar, value, plan, score } = item
      const single = options[item.order].find(m => m.views.length === 1 && m.cost <= budget && (!plan || cheaper(m, plan) < 0))
      let bridge = null
      if (single) {
        // A skill can also make a rival question cheaper. Reprice every
        // alternative before claiming that learning changes the winner.
        const added = single.skills.filter(s => !current.has(s))
        const after = evaluate(new Set([...skills, ...added]))
        bridge = { view: single.views[0], cost: single.cost, skills: added,
          minimumPriority: threshold(after.find(c => c.id === id), after) }
      }
      return { id, weight, familiar, value, plan, bridge, score, minimumPriority: threshold(item, ranked) }
    })
    const best = suggestions[0].score > 0 ? suggestions[0] : null
    return { suggestions, best }
  })
}
