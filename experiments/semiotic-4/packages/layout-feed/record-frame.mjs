// A schema fixes axis order, set order and scale across pushes. Group keys
// describe readings. Only a record ID may cross a regrouping boundary.
function vector(values, length, copy) {
  if (!Array.isArray(values) || values.length !== length) throw TypeError("Expected " + length + " entries")
  return Object.freeze(Array.from(values, copy))
}

function nameOf(value) {
  if (typeof value !== "string" || !value.trim()) throw TypeError("Expected a nonempty name")
  return value
}

function unique(items, min, max, copy = nameOf) {
  if (!Array.isArray(items) || items.length < min || items.length > max)
    throw RangeError("Expected between " + min + " and " + max + " entries")
  const result = vector(items, items.length, copy)
  if (new Set(result.map(item => item.name ?? item)).size !== result.length)
    throw TypeError("Duplicate name or membership")
  return result
}

function schemaOf({ sets = [], dimensions = [], stages = [] }) {
  return Object.freeze({
    sets: unique(sets, 0, 12),
    dimensions: unique(dimensions, 0, 12, ({ name, domain }) => {
      const [low, high] = vector(domain, 2, n => n)
      if (![low, high, high - low].every(Number.isFinite) || high <= low) throw RangeError("Invalid axis domain")
      return Object.freeze({ name: nameOf(name), domain: Object.freeze([low, high]) })
    }),
    stages: unique(stages, 0, 12, ({ name, categories }) =>
      Object.freeze({ name: nameOf(name), categories: unique(categories, 1, 32) }))
  })
}

function copyRow({ sets, stages, dimensions }, row) {
  const { id, weight = 1 } = row
  if (!Number.isSafeInteger(id)) nameOf(id)
  if (!Number.isSafeInteger(weight) || weight < 1) throw RangeError("Expected a positive safe integer weight")
  const members = unique(row.sets === undefined && !sets.length ? [] : row.sets, 0, sets.length)
  if (members.some(s => !sets.includes(s))) throw TypeError("Unknown set")
  const axis = (key, length, copy) =>
    vector(row[key] === undefined && !length ? [] : row[key], length, copy)
  const values = axis("values", dimensions.length, (n, i) => {
    const [low, high] = dimensions[i].domain
    if (!Number.isFinite(n) || n < low || n > high) throw RangeError("Measurement outside its domain")
    return n
  })
  const path = axis("path", stages.length, (s, i) => {
    if (!stages[i].categories.includes(s)) throw TypeError("Unknown stage category")
    return s
  })
  return Object.freeze({ id, weight, sets: Object.freeze(sets.filter(s => members.includes(s))), values, path })
}

function project(kind, schema, records) {
  const { sets, dimensions, stages } = schema
  const pairs = kind === "weighted-network" || kind === "weighted-matrix"
  const parallel = kind === "parallel-coordinates"
  const routes = kind === "trajectories"
  if (!pairs && !parallel && !routes && kind !== "intersections") throw TypeError("Unknown record view")
  const fields = parallel ? dimensions : routes ? stages : sets
  if (fields.length < (kind === "intersections" ? 1 : 2)) throw RangeError("Insufficient fields for " + kind)
  const groups = new Map()
  function add(row, key) {
    // Matrix and network are two encodings of exactly the same unordered ties.
    const id = JSON.stringify([pairs ? "pair" : kind, ...key])
    if (!groups.has(id)) groups.set(id, { id, key: Object.freeze(key), members: [], value: 0 })
    const mark = groups.get(id)
    mark.members.push(row.id)
    mark.value += pairs ? row.weight : 1
  }
  for (const row of records.values()) {
    if (pairs) {
      for (let i = 0; i < row.sets.length; i++)
        for (let j = i + 1; j < row.sets.length; j++) add(row, [row.sets[i], row.sets[j]])
    } else add(row, parallel ? row.values : routes ? row.path : row.sets)
  }
  const marks = [...groups.values()]
  // Sort by schema order, never current quantity or incoming batch order.
  const code = key => sets.reduce((v, s) => 2 * v + Number(key.includes(s)), 0)
  if (!parallel && !routes) marks.sort((a, b) => code(b.key) - code(a.key))
  return Object.freeze(marks.map(mark => {
    const { key, value, members } = mark
    const reading = pairs ? key.join(" + ") + " · weight " + value
      : parallel || routes ? fields.map(({ name }, i) => name + " " + key[i]).join(" → ")
        : key.length ? "Only " + key.join(" + ") : "None of the sets"
    const label = reading + " · " + members.length + (members.length === 1 ? " record" : " records")
    return Object.freeze({ ...mark, label, members: Object.freeze(members) })
  }))
}

// A triple contributes three pairs but uses only one unit of the total.
// Singletons and nonmembers can absorb any slack. Use BigInt before addition.
export function tripleWeightRange(total, ab, ac, bc) {
  if (![total, ab, ac, bc].every(v => Number.isSafeInteger(v) && v >= 0))
    throw RangeError("Expected nonnegative safe integer weights")
  const excess = BigInt(ab) + BigInt(ac) + BigInt(bc) - BigInt(total)
  const low = excess > 0n ? Number((excess + 1n) / 2n) : 0
  const high = Math.min(ab, ac, bc)
  if (low > high) throw RangeError("Infeasible pair weights")
  return { low, high }
}

/** One retained table for multiple mounts. Upserts preserve FIFO position.
 * Every batch is validated completely before any visible state changes. */
export function createRecordFrame(request = {}) {
  const { capacity = 4096, data = [] } = request
  if (!Number.isSafeInteger(capacity) || capacity < 1) throw RangeError("Invalid capacity")
  const schema = schemaOf(request)
  let records = new Map()
  let generation = 0, sourceRevision = 0, selection = null
  const cache = new Map(), listeners = new Set()
  function state() {
    return { generation, sourceRevision, size: records.size, selection }
  }
  function publish() {
    for (const fn of [...listeners]) {
      try { fn(state()) } catch (error) {
        if (typeof globalThis.reportError === "function") globalThis.reportError(error)
        else queueMicrotask(() => { throw error })
      }
    }
    return state()
  }
  function write(rows, reset) {
    if (!Array.isArray(rows)) throw TypeError("Expected an array of records")
    if (!reset && !rows.length) return state()
    const next = reset ? new Map() : new Map(records)
    const seen = new Set()
    for (const input of rows) {
      const row = copyRow(schema, input)
      if (seen.has(row.id)) throw TypeError("Duplicate ID in record batch")
      seen.add(row.id)
      next.set(row.id, row)
    }
    for (const id of next.keys()) {
      if (next.size <= capacity) break
      next.delete(id)
    }
    let total = 0
    for (const row of next.values()) total += row.weight
    if (!Number.isSafeInteger(total)) throw RangeError("Unsafe total weight")
    if (reset) {
      generation++
      selection = null
    }
    records = next
    sourceRevision++
    cache.clear()
    return publish()
  }
  function marks(kind) {
    const key = kind === "weighted-network" ? "weighted-matrix" : kind
    if (!cache.has(key)) cache.set(key, project(kind, schema, records))
    return cache.get(key)
  }
  write(data, false)
  return Object.freeze({
    schema, state, marks,
    rows: () => [...records.values()],
    push: input => write(Array.isArray(input) ? input : [input], false),
    reset: (input = []) => write(input, true),
    select(kind, id) {
      if (id === null) selection = null
      else {
        const mark = marks(kind).find(m => m.id === id)
        if (!mark) throw RangeError("Unknown record mark")
        selection = Object.freeze({ generation, sourceRevision, id, members: mark.members })
      }
      return publish()
    },
    subscribe(listener) {
      if (typeof listener !== "function") throw TypeError("Expected listener")
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }
  })
}
