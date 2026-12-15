// A case is one complete possible table. Each column contains one exact
// observation per case. Equality, never an accidental row order, defines
// what a reader could distinguish from the disclosed columns.
function list(xs, max, min = 0) {
  if (!Array.isArray(xs) || xs.length < min || xs.length > max)
    throw RangeError("Invalid comparison list length")
  for (let i = 0; i < xs.length; i++) if (!Object.hasOwn(xs, i)) throw TypeError("Sparse comparison list")
  return xs
}
function atom(v) {
  if (typeof v === "boolean" || Number.isSafeInteger(v) || (typeof v === "string" && v.length <= 256)) return v
  throw TypeError("Use text, booleans, safe integers or flat tuples")
}
function indices(rows, key) {
  const seen = new Map()
  return rows.map((_, i) => {
    const k = key(i)
    if (!seen.has(k)) seen.set(k, i)
    return seen.get(k)
  })
}

// The planner and the pairwise metaphor test must agree on what a reader
// can distinguish. Typed observations are reduced to equality classes.
export function observationClasses(signals, ids, rows) {
  const columns = new Map()
  for (const key of new Set(ids)) {
    const column = list(signals[key], rows.length, rows.length)
    columns.set(key, indices(rows, i => {
      const v = column[i]
      return JSON.stringify(Array.isArray(v) ? list(v, 128).map(atom) : atom(v))
    }))
  }
  return columns
}

// An answer readable in either chart must be constant along chains of
// indistinguishable pairs, even when successive links use different charts.
function common(a, b) {
  const parents = a.map((_, i) => i)
  function root(i) {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]]
      i = parents[i]
    }
    return i
  }
  for (let i = 0; i < a.length; i++) {
    parents[root(i)] = root(a[i])
    parents[root(i)] = root(b[i])
  }
  return indices(a, root)
}

function witness(view, q) {
  const i = view.findIndex((base, row) => q[base] !== q[row])
  return i < 0 ? null : [view[i], i]
}

/** Exhaustive over supplied cases only. The caller aligns cell meanings,
 * epochs, units and accessible channels before constructing observations. */
export function assessMetaphor({ signals, source, target, questions }) {
  list(questions, 64, 1)
  const keys = questions.map(q => q.id)
  for (const names of [source, target, keys]) {
    list(names, 64)
    if (new Set(names).size !== names.length || names.some(id =>
      typeof id !== "string" || !id.trim() || !Object.hasOwn(signals, id)))
      throw TypeError("Use distinct, known observation IDs within each list")
  }
  const rows = list(signals[keys[0]], 4096, 1)
  const columns = observationClasses(signals, [...keys, ...source, ...target], rows)
  const read = ids => indices(rows, i => ids.map(id => columns.get(id)[i]).join(","))
  const a = read(source), b = read(target)
  const both = indices(rows, i => a[i] + "," + b[i])
  const classes = { source: a, target: b, common: common(a, b), together: both }
  const weightByRole = { shared: 0, gained: 0, lost: 0, joint: 0, missing: 0 }
  const blocked = []
  const answers = questions.map(({ id, weight = 1, required = false }) => {
    if (!Number.isInteger(weight) || weight < 0 || weight > 10000 || typeof required !== "boolean")
      throw TypeError("Expected integer priority from 0 to 10000 and a boolean requirement")
    const q = columns.get(id)
    if (q.every(v => v === 0)) throw RangeError("Constant question has no discriminating cases: " + id)
    const from = witness(a, q), to = witness(b, q), together = witness(both, q)
    const role = !from ? (!to ? "shared" : "lost") : !to ? "gained" : !together ? "joint" : "missing"
    weightByRole[role] += weight
    if (required && to) blocked.push(id)
    return { id, role, weight, from, to, together, directFrom: source.includes(id), directTo: target.includes(id) }
  })
  return { classes, weightByRole, blocked, answers }
}
