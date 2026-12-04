// semiotic-math-lab source SHA-256 00971f96332209d5f71d16f93b29e34f6ae305b7dfefae285525db3074c5232a
export function groundingDecision({ sameSource, complete, needsComplete, matched, required, numeric, needsNumeric }) {
  if (!sameSource) return "stale-source"
  if ((!complete && (needsComplete || matched < required))) return "incomplete"
  if (matched < required) return "not-found"
  if ((needsNumeric && numeric < matched)) return "non-numeric"
  return "answered"
}
