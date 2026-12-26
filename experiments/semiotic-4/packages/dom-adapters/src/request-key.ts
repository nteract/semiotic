// A shared record frame owns live state and methods. Keep its identity in
// the key without retaining it after its last consumer unmounts. The token
// is unquoted so it cannot collide with a string supplied by the caller.
const frameIds = new WeakMap<object, number>()
let nextFrameId = 0

// Stable functions should keep a chart mounted when a framework recreates
// the request object. Replacing the function changes the request.
const callbacks = new Set(["id", "label", "x", "y", "colorBy", "radius", "members", "layout", "mark", "background",
  "foreground", "source", "target", "value", "edgeId", "edgeMembers", "edgeLabel", "edgeWidth", "nodeMark", "edgeMark"])

function frameKey(owner: object) {
  let id = frameIds.get(owner)
  if (id === undefined) {
    id = ++nextFrameId
    frameIds.set(owner, id)
  }
  return "frame@" + id
}

/** Compare request fields independently of their insertion order. Preserve array
 * order and explicit optional fields. Invalid objects keep their own identity. */
export function valueKey(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value
  const parents = new Set<object>()
  function encode(item: unknown): string {
    if (item === undefined) return "undefined"
    if (item === null || typeof item === "boolean" || typeof item === "string" ||
        (typeof item === "number" && Number.isFinite(item))) return JSON.stringify(item)
    if (typeof item !== "object" || parents.has(item)) throw new TypeError("Expected finite JSON")
    if (item instanceof Date) return JSON.stringify(item.toISOString())
    parents.add(item)
    let result: string
    if (Array.isArray(item)) {
      result = "[" + Array.from(item, encode).join(",") + "]"
    } else {
      const proto = Object.getPrototypeOf(item)
      if (proto !== Object.prototype && proto !== null) throw new TypeError("Expected a plain object")
      const record = item as Record<string, unknown>
      const fields = Object.keys(record).sort().map(key => {
        const field = record[key]
        const shared = item === value && key === "frame" && field !== null && typeof field === "object" &&
          "marks" in field && typeof field.marks === "function" && "subscribe" in field && typeof field.subscribe === "function"
        const callback = item === value && callbacks.has(key) && typeof field === "function"
        return JSON.stringify(key) + ":" + (callback || shared ? frameKey(field as object) : encode(field))
      })
      result = "{" + fields.join(",") + "}"
    }
    parents.delete(item)
    return result
  }
  try { return encode(value) } catch { return value }
}
