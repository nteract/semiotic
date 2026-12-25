/** A key is one literal own field. Use a function for nesting or conversion. */
type Field<D, V> = {
  [K in keyof D]-?: unknown extends D[K] ? K : D[K] extends V ? K : never
}[keyof D]
export type Accessor<D, V> = (keyof D extends never ? string : Extract<Field<D, V>, string>) | ((row: D, index: number) => V)
export type Key = string | number
export interface Channels<D> {
  id?: Accessor<D, Key>
  label?: Accessor<D, Key>
  colorBy?: Accessor<D, Key>
  members?: Accessor<D, readonly Key[]>
  radius?: number | Accessor<D, number>
}

export function fields(record: unknown, allowed: readonly string[], path: string) {
  if (!record || typeof record !== "object" || Array.isArray(record))
    throw TypeError("Expected " + path + " to be an object")
  for (const name of Object.keys(record)) {
    if (!allowed.includes(name)) throw TypeError("Unknown " + path + "." + name)
  }
}

export function reader<D, V>(accessor: Accessor<D, V> | undefined, path: string, fallback?: string) {
  const field = accessor === undefined ? fallback : accessor
  if (typeof field === "function") return field
  if (typeof field !== "string" || !field.trim()) throw TypeError("Expected field name or function for " + path)
  return (row: D, _index: number): V => {
    if (!Object.hasOwn(row as object, field)) throw TypeError("Missing own field " + field + " for " + path + " at row " + _index)
    return (row as Record<string, V>)[field]
  }
}

export function size(n: number, path: string) {
  if (!(Number.isFinite(n) && n > 0 && n <= 16384)) throw RangeError("Invalid size for " + path)
  return n
}

export function sizeReader(accessor: number | Accessor<object, number> | undefined, name: string) {
  if (accessor === undefined) return
  if (typeof accessor === "number") {
    const constant = size(accessor, name)
    return () => constant
  }
  const read = reader(accessor, name)
  return (datum: object, index: number) => size(read(datum, index), name + " at row " + index)
}

export function key(value: unknown, path: string): string {
  if (typeof value === "string" ? !value.trim() || value.length > 1024 : !Number.isSafeInteger(value))
    throw TypeError("Expected a nonempty string or safe integer for " + path)
  return String(value)
}

export function distinct(seen: Set<string>, id: string, path: string) {
  if (seen.has(id)) throw RangeError("Duplicate " + path + " " + id)
  seen.add(id)
}

export function contributors(value: unknown, path: string) {
  if (!Array.isArray(value) || value.length > 65536) throw TypeError("Expected an array of record IDs for " + path)
  const members = new Set<Key>()
  for (const id of value) {
    key(id, path)
    members.add(id)
  }
  return Array.from(members)
}

export function rows(batch: unknown, name: string): object[] {
  if (!Array.isArray(batch) || batch.length > 65536) throw TypeError("Expected up to 65536 rows for " + name)
  for (const row of batch) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw TypeError("Expected objects in " + name)
  }
  return batch
}

/** Resolve once, before placement. The callback sees the user's row, even when it has its own data field. */
export function records<D extends object>(data: D[], channels: Channels<D>) {
  const idOf = reader(channels.id, "id", "id")
  const labelOf = channels.label === undefined ? undefined : reader(channels.label, "label")
  const colorOf = channels.colorBy === undefined ? undefined : reader(channels.colorBy, "colorBy")
  const membersOf = channels.members === undefined ? undefined : reader(channels.members, "members")
  const seen = new Set<string>()
  return data.map((datum, index) => {
    const record = idOf(datum, index)
    const id = key(record, "id at row " + index)
    distinct(seen, id, "id")
    const label = labelOf ? key(labelOf(datum, index), "label") :
      Object.hasOwn(datum, "label") ? key((datum as { label: unknown }).label, "label") : id
    const group = colorOf ? key(colorOf(datum, index), "colorBy") : undefined
    const members = membersOf ? contributors(membersOf(datum, index), "members") : [record]
    return { id, label, group, members, datum, index }
  })
}

export type AxisValue = number | string
export type Position = { x: number; y: number }
export type Plot = { width: number; height: number }
export interface Scale {
  (value: AxisValue): number
  readonly bandwidth: number
  readonly domain: readonly AxisValue[]
}

/** What an axis covers: two numbers, or every category in the order it is drawn. */
export type Extent = readonly [number, number] | readonly string[]

/**
 * Numerical domains are continuous. Strings form bands in first-seen order,
 * or in the order an extent lists, which keeps a category with no reading.
 */
export function axis(values: AxisValue[], dimension: "x" | "y", length: number,
    given: Extent | undefined, inset: number) {
  const side = dimension === "x" ? "bottom" : "left"
  const named = Array.isArray(given) && given.length > 0 && given.every(v => typeof v === "string")
  const extent = named ? undefined : given as readonly [number, number] | undefined
  if (extent !== undefined && (!Array.isArray(extent) || extent.length !== 2 ||
      !extent.every(Number.isFinite) || !(extent[0] < extent[1])))
    throw RangeError("Expected an increasing finite axes." + dimension + ".extent")
  if (named || typeof values[0] === "string") {
    if (extent) throw TypeError("Cannot use numbers in axes." + dimension + ".extent on a band axis")
    const domain: AxisValue[] = named ? [...given] : Array.from(new Set(values))
    if (named && new Set(domain).size !== domain.length) throw RangeError("Duplicate category in axes." + dimension + ".extent")
    const bandwidth = length / domain.length
    const ticks = domain.map((label, i) => {
      if (typeof label !== "string" || !label.trim()) throw TypeError("Expected category names on " + dimension)
      return { label, at: (i + .5) * bandwidth }
    })
    const bands = new Map(ticks.map(t => [t.label, t.at]))
    const scale = Object.assign((value: AxisValue) => {
      const at = typeof value === "string" ? bands.get(value) : undefined
      if (at === undefined) throw RangeError("Unknown " + dimension + " category " + value)
      return at
    }, { bandwidth, domain })
    return { scale, descriptor: { dimension, side, scale: "band", ticks } }
  }
  let lo = Infinity, hi = -Infinity
  for (const n of values) {
    if (typeof n !== "number" || !Number.isFinite(n)) throw TypeError("Expected finite numbers on " + dimension)
    lo = Math.min(lo, n)
    hi = Math.max(hi, n)
  }
  if (!values.length) [lo, hi] = [0, 1]
  if (extent) {
    if (values.length && (lo < extent[0] || hi > extent[1])) throw RangeError("Reading outside axes." + dimension + ".extent")
    lo = extent[0]
    hi = extent[1]
  }
  if (!Number.isFinite(hi - lo)) throw RangeError("Excessive range on " + dimension)
  const range = dimension === "x" ? [inset, length - inset] : [length - inset, inset]
  const domain = [lo, hi]
  const scale = Object.assign((value: AxisValue) => {
    if (typeof value !== "number" || !Number.isFinite(value)) throw TypeError("Invalid " + dimension + " coordinate")
    return lo === hi ? length / 2 : range[0] + (range[1] - range[0]) * ((value - lo) / (hi - lo))
  }, { bandwidth: 0, domain })
  return { scale, descriptor: { dimension, side, scale: "linear", range, domain, format: dimension } }
}
