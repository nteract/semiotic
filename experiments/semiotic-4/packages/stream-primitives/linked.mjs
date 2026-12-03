/** Link chart marks by typed source identity within one dataset or explicit namespace. */
export function createLinkedSelection(scope) {
  if (typeof scope !== "string" || !scope.length) throw TypeError("Expected a nonempty source scope")
  let selected = null
  let dispatching = false
  const listeners = new Set()
  const queue = []
  return {
    snapshot() { return selected },
    select(identity) {
      if (identity !== null && identity.scope !== scope) return false
      if (identity !== null && typeof identity.id !== "string" && !Number.isSafeInteger(identity.id))
        throw TypeError("Expected a string or safe integer source ID")
      const next = identity === null ? null : Object.freeze({ scope, id: identity.id })
      const tail = queue.length ? queue[queue.length - 1] : selected
      if (tail?.id === next?.id) return false
      queue.push(next)
      if (dispatching) return true
      dispatching = true
      const errors = []
      try {
        while (queue.length) {
          selected = queue.shift()
          for (const listener of [...listeners]) {
            if (!listeners.has(listener)) continue
            try { listener(selected) } catch (error) { errors.push(error) }
          }
        }
      } finally { dispatching = false }
      if (errors.length) throw new AggregateError(errors, "Linked selection listener failed")
      return true
    },
    subscribe(listener) {
      listeners.add(listener)
      try { listener(selected) } catch (error) { listeners.delete(listener); throw error }
      return () => listeners.delete(listener)
    }
  }
}
