const validId = id => typeof id === "string" || Number.isSafeInteger(id)

function identity(scope, value) {
  if (value === null) return null
  if (!validId(value.id)) throw TypeError("Expected a string or safe integer source ID")
  return Object.freeze({ scope, id: value.id })
}

function filterClause(value) {
  if (value === null) return null
  if (Array.isArray(value.values) && !("min" in value || "max" in value)) {
    const values = [...new Set(value.values)]
    if (values.every(validId)) return Object.freeze({ values: Object.freeze(values) })
  } else if (!("values" in value) && Number.isFinite(value.min) && Number.isFinite(value.max) && value.min <= value.max) {
    return Object.freeze({ min: value.min, max: value.max })
  }
  throw TypeError("Expected a list of source values or an inclusive finite range")
}

function sameClause(a, b) {
  if (!a || !b) return a === b
  if (!a.values) return a.min === b.min && a.max === b.max
  if (a.values.length !== b.values?.length) return false
  const values = new Set(b.values)
  return a.values.every(value => values.has(value))
}

function fields(value) {
  if (!value || typeof value !== "object" || Object.prototype.toString.call(value) !== "[object Object]")
    throw TypeError("Expected an object of named filters")
  const entries = Object.entries(value)
  if (entries.some(([name]) => !name.length)) throw TypeError("Expected a nonempty filter name")
  return entries
}

// Shared filters patch individual fields. A client owns one complete clause,
// so replacing a brush can also remove a field from the previous gesture.
function clientClause(value) {
  if (value === null) return null
  const entries = fields(value)
  if (!entries.length) throw TypeError("Expected a client filter or null to clear the client")
  const clause = Object.create(null)
  for (const [name, filter] of entries) {
    if (filter === null) throw TypeError("Clear the whole client or replace its filters")
    clause[name] = filterClause(filter)
  }
  return Object.freeze(clause)
}

function sameClient(a, b) {
  if (!a || !b) return a === b
  const names = Object.keys(a)
  return names.length === Object.keys(b).length && names.every(name => sameClause(a[name], b[name]))
}

function patchFields(previous, patch, read, equal) {
  if (patch === undefined) return previous
  let changed
  for (const [name, value] of fields(patch)) {
    const next = read(value)
    if (equal(next, previous[name] ?? null)) continue
    changed ??= Object.assign(Object.create(null), previous)
    if (next) changed[name] = next
    else delete changed[name]
  }
  return changed ? Object.freeze(changed) : previous
}

function compile(filters) {
  const tests = Object.entries(filters).map(([name, clause]) => {
    if (clause.values) {
      const values = new Set(clause.values)
      return row => values.has(row[name])
    }
    return row => Number.isFinite(row[name]) && row[name] >= clause.min && row[name] <= clause.max
  })
  return row => tests.every(test => test(row))
}

function predicates(filters, clauses, resolution) {
  const shared = compile(filters)
  const clients = Object.entries(clauses).map(([id, clause]) => ({ id, test: compile(clause) }))
  const matches = !clients.length ? shared : resolution === "union"
    ? row => shared(row) && clients.some(client => client.test(row))
    : row => shared(row) && clients.every(client => client.test(row))
  // Cache only active clients. A caller with no clause sees the full selection.
  const byClient = new Map()
  function predicateFor(clientId) {
    if (typeof clientId !== "string" || !clientId.length) throw TypeError("Expected a nonempty client ID")
    if (resolution !== "crossfilter" || !Object.hasOwn(clauses, clientId)) return matches
    if (!byClient.has(clientId)) {
      byClient.set(clientId, row => shared(row) && clients.every(client => client.id === clientId || client.test(row)))
    }
    return byClient.get(clientId)
  }
  return { matches, predicateFor }
}

/** Link chart marks by typed source identity within one dataset or explicit namespace. */
export function createLinkedSelection(scope) {
  if (typeof scope !== "string" || !scope.length) throw TypeError("Expected a nonempty source scope")
  const empty = Object.freeze(Object.create(null))
  let current = Object.freeze({
    scope, revision: 0, pin: null, hover: null, filters: empty, clauses: empty, resolution: "intersect",
    ...predicates(empty, empty, "intersect"),
  })
  let dispatching = false
  const listeners = new Set()
  const queue = []

  function update(patch) {
    // Only snapshots carry a scope and revision. Recognize them even
    // after a newer delivery or across independently bundled adapters.
    if ("scope" in patch && "revision" in patch) return false
    const { pin, hover } = patch
    if ((pin != null && pin.scope !== scope) || (hover != null && hover.scope !== scope)) return false
    const tail = queue.at(-1) ?? current
    function nextId(key, value) {
      if (value === undefined) return tail[key]
      const next = identity(scope, value)
      return next?.id === tail[key]?.id ? tail[key] : next
    }
    const nextPin = nextId("pin", pin)
    const nextHover = nextId("hover", hover)
    const { resolution = tail.resolution } = patch
    if (resolution !== "intersect" && resolution !== "union" && resolution !== "crossfilter")
      throw TypeError("Expected intersect, union or crossfilter resolution")
    const filters = patchFields(tail.filters, patch.filters, filterClause, sameClause)
    const clauses = patchFields(tail.clauses, patch.clauses, clientClause, sameClient)
    const changed = filters !== tail.filters || clauses !== tail.clauses || resolution !== tail.resolution
    if (!changed && nextPin === tail.pin && nextHover === tail.hover) return false
    queue.push(Object.freeze({
      scope, revision: tail.revision + 1, pin: nextPin, hover: nextHover,
      filters, clauses, resolution,
      ...(changed ? predicates(filters, clauses, resolution) : { matches: tail.matches, predicateFor: tail.predicateFor }),
    }))
    if (dispatching) return true
    dispatching = true
    const errors = []
    try {
      while (queue.length) {
        const previous = current
        current = queue.shift()
        for (const listener of [...listeners]) {
          if (!listeners.has(listener)) continue
          try { listener(current, previous) } catch (error) { errors.push(error) }
        }
      }
    } finally { dispatching = false }
    if (errors.length) throw new AggregateError(errors, "Linked selection listener failed")
    return true
  }

  function subscribe(listener, pinOnly) {
    const notify = (state, previous) => {
      if (!pinOnly) listener(state)
      else if (state.pin !== previous?.pin) listener(state.pin)
    }
    listeners.add(notify)
    try { notify(current) } catch (error) { listeners.delete(notify); throw error }
    return () => listeners.delete(notify)
  }

  return {
    snapshot: () => current.pin,
    select: pin => update({ pin }),
    subscribe: listener => subscribe(listener, true),
    state: () => current,
    update,
    subscribeState: listener => subscribe(listener, false),
  }
}
