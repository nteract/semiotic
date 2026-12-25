// What a request says of a brush. It is read apart from the brush itself, so
// that a chart with no brush never fetches the code that draws one.

export type BrushSpan = [number, number]

/** What a request says of the brush on one axis. */
export interface BrushSetting {
  /** How far an arrow key moves an end, in the units of the axis. */
  step?: number
  /** How far Shift with an arrow, Page Up and Page Down move it. */
  largeStep?: number
  /** Keep the ends on multiples of `step`, or on the edges of an axis's bins. */
  snap?: boolean
  /** The least the brush can span. */
  minSpan?: number
  /** What is brushed at first. */
  extent?: BrushSpan
}

const settings = ["step", "largeStep", "snap", "minSpan", "extent"]

/** Two numbers, the smaller first. */
export function pair(value: unknown, name: string): BrushSpan {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isFinite) || !(value[0] <= value[1]))
    throw RangeError("Expected " + name + " as two numbers, the smaller first")
  return [value[0], value[1]]
}

/** The brush an axis asks for: nothing for `false` or no word of one, and its settings otherwise. */
export function readBrush(value: unknown, name: string): BrushSetting | undefined {
  if (value === undefined || value === false) return undefined
  if (value === true) return {}
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw TypeError("Expected " + name + " to be a boolean or { step, largeStep, snap, minSpan, extent }")
  const given = value as Record<string, unknown>
  for (const key of Object.keys(given)) if (!settings.includes(key)) throw TypeError("Unknown " + name + " option " + key)
  const read: BrushSetting = {}
  for (const key of ["step", "largeStep"] as const) {
    const size = given[key]
    if (size === undefined) continue
    if (typeof size !== "number" || !(Number.isFinite(size) && size > 0)) throw RangeError("Expected " + name + "." + key + " above zero")
    read[key] = size
  }
  if (given.minSpan !== undefined) {
    const least = given.minSpan
    if (typeof least !== "number" || !(Number.isFinite(least) && least >= 0)) throw RangeError("Expected " + name + ".minSpan of zero or more")
    read.minSpan = least
  }
  if (given.snap !== undefined) {
    if (typeof given.snap !== "boolean") throw TypeError("Expected " + name + ".snap to be a boolean")
    read.snap = given.snap
  }
  if (given.extent !== undefined) read.extent = pair(given.extent, name + ".extent")
  return read
}
