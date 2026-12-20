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

/** Link chart marks by typed source identity within one dataset or explicit namespace. */
export function createLinkedSelection(scope) {
  if (typeof scope !== "string" || !scope.length) throw TypeError("Expected a nonempty source scope")
  let current = Object.freeze({
    scope, revision: 0, pin: null, hover: null, filters: Object.freeze(Object.create(null)), matches: () => true,
  })
  let dispatching = false
  const listeners = new Set()
  const queue = []

  function update({ pin, hover, filters = {} }) {
    if ((pin != null && pin.scope !== scope) || (hover != null && hover.scope !== scope)) return false
    if (!filters || typeof filters !== "object" || Array.isArray(filters)) throw TypeError("Expected named filters")
    const tail = queue.at(-1) ?? current
    // A second adapter may echo the snapshot it is still receiving. Do not
    // let that overwrite a newer change already queued by the first adapter.
    function nextId(key, value) {
      if (value === undefined) return tail[key]
      const next = identity(scope, value)
      return next?.id === current[key]?.id || next?.id === tail[key]?.id ? tail[key] : next
    }
    const nextPin = nextId("pin", pin)
    const nextHover = nextId("hover", hover)
    let changed
    for (const [name, value] of Object.entries(filters)) {
      if (!name.length) throw TypeError("Expected a nonempty filter name")
      const clause = filterClause(value)
      if (sameClause(clause, current.filters[name] ?? null) || sameClause(clause, tail.filters[name] ?? null)) continue
      changed ??= Object.assign(Object.create(null), tail.filters)
      if (clause) changed[name] = clause
      else delete changed[name]
    }
    if (!changed && nextPin === tail.pin && nextHover === tail.hover) return false
    queue.push(Object.freeze({
      scope, revision: tail.revision + 1, pin: nextPin, hover: nextHover,
      filters: changed ? Object.freeze(changed) : tail.filters,
      matches: changed ? compile(changed) : tail.matches,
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
