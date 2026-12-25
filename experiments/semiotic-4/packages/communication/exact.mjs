import { fail } from "./interop-profile.mjs"

// Compare amounts as they were written. In binary, 0.1 + 0.2 beats 0.3, so a
// tie in the table would turn into a finding. Whole numbers of a shared
// decimal unit keep ties, order and sums exact.
const MAX_DIGITS = 30

export const abs = n => n < 0n ? -n : n
export const sign = n => n > 0n ? 1 : n < 0n ? -1 : 0

export function gcd(a, b) {
  while (b) [a, b] = [b, a % b]
  return a
}

export function ratio(n, d = 1n) {
  if (d < 0n) [n, d] = [-n, -d]
  const k = gcd(abs(n), d)
  return { n: n / k, d: d / k }
}
export const compare = (a, b) => sign(a.n * b.d - b.n * a.d)
export const minus = (a, b) => ratio(a.n * b.d - b.n * a.d, a.d * b.d)

/** Whole points in a part of a whole. Always rounds down, never up to a finding. */
export function points(part, whole) {
  return whole ? Number(100n * abs(part) / abs(whole)) : 0
}

export function root(n) {
  if (n < 2n) return n
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const next = (x + n / x) / 2n
    if (next >= x) return x
    x = next
  }
}

/** Nearest number for display. The ratio itself carries the comparison. */
export function decimal({ n, d }) {
  if (d === 1n) return Number(n)
  const shift = Math.max(0, d.toString().length - abs(n).toString().length + 25)
  return Number(`${n * 10n ** BigInt(shift) / d}e-${shift}`)
}

/** Read finite numbers in whole counts of one decimal unit. */
export function wholeUnits(numbers, path) {
  let low = Infinity, high = -Infinity
  const parts = numbers.map(value => {
    const [, minus, whole, fraction = "", power = "0"] = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(value))
    const digits = (whole + fraction).replace(/^0+/, "")
    const exponent = Number(power) - fraction.length
    if (digits) {
      low = Math.min(low, exponent)
      high = Math.max(high, exponent + digits.length)
    }
    return { n: BigInt(minus + (digits || "0")), exponent }
  })
  if (high - low > MAX_DIGITS)
    fail("NUMBER_SPAN", path, `The largest and smallest amounts need more than ${MAX_DIGITS} digits to compare exactly`)
  if (low === Infinity) low = 0
  const scale = 10n ** BigInt(Math.abs(low))
  return {
    values: parts.map(({ n, exponent }) => n && n * 10n ** BigInt(exponent - low)),
    amount: (n, d = 1n) => low < 0 ? ratio(n, d * scale) : ratio(n * scale, d)
  }
}
