/** Finite endpoints can be farther apart than the largest finite number. */
export function spanFraction(value, low, high) {
  const offset = value - low, width = high - low
  return Number.isFinite(offset) && Number.isFinite(width)
    ? offset / width
    : (value / 2 - low / 2) / (high / 2 - low / 2)
}
