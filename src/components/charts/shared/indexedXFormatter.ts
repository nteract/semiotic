import type { AxisConfig } from "./types"
import { numericTickValue } from "./temporalStrings"

type TickValue = number | Date | string
type XFormatter = NonNullable<AxisConfig["xFormat"]>

/** Map an index scale back to authored values for axis and tooltip formatters. */
export function indexedXFormatter(
  keyAt: (position: number) => unknown,
  format?: XFormatter,
): XFormatter {
  const key = (value: TickValue) => (keyAt(Number(value)) ?? value) as TickValue
  if (typeof format !== "function") return value => String(key(value))
  let positions: number[] | undefined
  let keys: number[] | undefined
  return (value, index, allTicks) => {
    if (!allTicks) return format(key(value))
    if (positions !== allTicks) {
      positions = allTicks
      const mapped = allTicks.map(tick => numericTickValue(key(tick)))
      keys = mapped.every(Number.isFinite) ? mapped : undefined
    }
    return format(key(value), index, keys)
  }
}
