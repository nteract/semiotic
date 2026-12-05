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
      const fields = Object.keys(record).sort().map(key => JSON.stringify(key) + ":" + encode(record[key]))
      result = "{" + fields.join(",") + "}"
    }
    parents.delete(item)
    return result
  }
  try { return encode(value) } catch { return value }
}
