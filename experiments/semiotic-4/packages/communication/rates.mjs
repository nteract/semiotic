import { fail, record, sequence, validText } from "./interop-profile.mjs"
import { planInsightViews } from "./insights.mjs"

const views = [
  { id: "overall-bars", cost: 1, shows: ["overall"], skills: ["bars"] },
  { id: "paired-bars", cost: 1, shows: ["within"], skills: ["bars"] },
  { id: "share-stacks", cost: 1, shows: ["shares"], skills: ["shares"] },
  { id: "exception-bars", cost: 1, shows: ["exceptions"], skills: ["bars"] },
  { id: "mix-lines", cost: 2, shows: ["overall", "within", "shares"], skills: ["mix-lines"] }
]

function bindings(fields) {
  record(fields, "/fields")
  const wide = Object.hasOwn(fields, "strata")
  record(fields, "/fields", wide ? ["id", "group", "strata"] : ["id", "group", "stratum", "success", "total"])
  const columns = [fields.id, fields.group]
  if (wide) {
    const pairs = sequence(fields.strata, "/fields/strata")
    if (pairs.length !== 2) fail("INVALID_STRATA", "/fields/strata", "Bind two strata")
    for (const pair of pairs) {
      record(pair, "/fields/strata", ["name", "success", "total"])
      validText(pair.name, "/fields/strata/name")
      columns.push(pair.success, pair.total)
    }
    if (pairs[0].name === pairs[1].name) fail("INVALID_STRATA", "/fields/strata", "Choose distinct strata")
  } else columns.push(fields.stratum, fields.success, fields.total)
  for (const column of columns) validText(column, "/fields")
  if (new Set(columns).size !== columns.length) fail("INVALID_BINDING", "/fields", "Use distinct columns")
  return wide
}

function grid(rows, fields) {
  const wide = bindings(fields)
  const ids = new Set(), groups = new Map(), strata = new Set()
  for (const [i, row] of sequence(rows, "/rows").entries()) {
    const path = "/rows/" + i
    record(row, path)
    const get = name => Object.hasOwn(row, name) ? row[name] : undefined
    const id = validText(get(fields.id), path + "/id", true)
    if (ids.has(id)) fail("DUPLICATE_ID", path, "Use distinct source IDs")
    ids.add(id)
    const group = validText(get(fields.group), path + "/group")
    if (!groups.has(group)) groups.set(group, new Map())
    const cells = groups.get(group)
    for (const pair of wide ? fields.strata : [{ ...fields, name: validText(get(fields.stratum), path + "/stratum") }]) {
      const success = get(pair.success), total = get(pair.total)
      strata.add(pair.name)
      if (groups.size > 2 || strata.size > 2) fail("INVALID_GRID", path, "Expected two groups and two strata")
      if (!Number.isSafeInteger(success) || !Number.isSafeInteger(total) || success < 0 || success > total)
        fail("INVALID_COUNT", path, "Use safe whole counts with 0 ≤ successes ≤ total")
      const cell = cells.get(pair.name) ?? { name: pair.name, success: 0, total: 0, ids: [] }
      cell.success += success
      cell.total += total
      cell.ids.push(id)
      cells.set(pair.name, cell)
    }
  }
  if (groups.size !== 2 || strata.size !== 2)
    fail("INVALID_GRID", "/rows", "Expected two groups and two strata")
  return [...groups.keys()].sort().map(name => {
    const cells = [...strata].sort().map(s => groups.get(name).get(s))
    if (cells.some(c => !c?.total)) fail("EMPTY_CELL", "/rows", "All four cells need a positive denominator")
    const total = cells[0].total + cells[1].total
    if (!Number.isSafeInteger(total)) fail("COUNT_OVERFLOW", "/rows", "Group totals must be safe integers")
    const success = cells[0].success + cells[1].success
    return { name, cells, success, total, exceptions: total - success }
  })
}

// Classify before rounding. The minimum margin is a conservative whole-point
// description of a joint claim, even at the limits of safe input counts.
function gap(a, b) {
  const d = BigInt(a.success) * BigInt(b.total) - BigInt(b.success) * BigInt(a.total)
  return { sign: d > 0n ? 1 : d < 0n ? -1 : 0,
    points: Number(100n * (d < 0n ? -d : d) / (BigInt(a.total) * BigInt(b.total))) }
}

export function rateSuggestions(options) {
  record(options, "", ["rows", "fields", "insight"])
  const { source, visits } = record(options.insight, "/insight", ["source", "visits"])
  validText(source, "/insight/source")
  const groups = grid(options.rows, options.fields)
  const [a, b] = groups
  const overall = gap(a, b)
  const within = a.cells.map((c, i) => gap(c, b.cells[i]))
  const reversal = within.every(g => g.sign * overall.sign === -1)
  const weakest = Math.min(...within.map(g => g.points))
  const facts = groups.map(g => [g.name, ...g.cells.map(c => [c.name, c.success, c.total])])
  const claim = (id, requires, strength, witness) => ({
    id, requires, strength, key: JSON.stringify([source, id, witness])
  })
  const claims = [
    claim("overall", ["overall"], overall.points, groups.map(g => [g.name, g.success, g.total])),
    claim("exceptions", ["exceptions"], Math.min(100, Math.abs(a.exceptions - b.exceptions)),
      groups.map(g => [g.name, g.exceptions])),
    claim("within", ["within"], weakest, facts),
    claim("reversal", ["overall", "within", "shares"], reversal ? Math.min(weakest, overall.points) : 0, facts)
  ]
  // The compound question remains a valid intent even when no inversion
  // exists. Never offer it as a discovery, including in the teaching path.
  const eligible = views.filter(v => reversal || v.id !== "mix-lines" && v.id !== "share-stacks")
  const history = planInsightViews({ claims, views: eligible, visits })
  for (const visit of history) visit.suggestions = visit.suggestions.filter(s => reversal || s.id !== "reversal")
  return { diagnostics: [], groups, reversal, claims: claims.filter(c => reversal || c.id !== "reversal"),
    history, suggestions: history.at(-1).suggestions }
}
