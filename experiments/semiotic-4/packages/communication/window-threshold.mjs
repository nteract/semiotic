// Generated from semiotic-math-lab verification/window-readings/Emit.lean.
export function windowExceeds(quantifier, range, threshold) {
  const endpoint = quantifier === "any" ? range.maximum : range.minimum
  return endpoint > threshold
}
