import type { TimeUnit } from "./types.js"

/** Freeze a bounded interval of the caller's IANA rules into a portable request.
 * No host clock or time-zone database is needed to replay it in Rust or WASM. */
export function zonedTime(timeZone: string | undefined, start: number | Date, end: number | Date): TimeUnit {
  const first = +start, last = +end
  const day = 86_400_000
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first > last ||
    first < -62135510400000 || last >= 253402214400000 || last - first > 3660 * day)
    throw new RangeError("Choose a valid time interval of up to ten years in epoch milliseconds")
  const formatter = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
  const offset = (at: number) => {
    const label = formatter.formatToParts(at).find(part => part.type === "timeZoneName")?.value
    if (label === "GMT") return 0
    const parts = label?.match(/^GMT([+-])(\d\d):(\d\d)$/)
    if (!parts) throw new RangeError("This zone needs a whole-minute UTC offset")
    return (parts[1] === "-" ? -1 : 1) * (+parts[2] * 60 + +parts[3])
  }
  const offsetMinutes = offset(first)
  const transitions: [number, number][] = []
  let previous = offsetMinutes
  // Locate changes to the millisecond, including half-hour daylight transitions.
  for (let at = first; at < last;) {
    let low = at
    at = Math.min(last, at + day)
    const next = offset(at)
    if (next === previous) continue
    let high = at
    while (high - low > 1) {
      const middle = low + Math.floor((high - low) / 2)
      if (offset(middle) === previous) low = middle
      else high = middle
    }
    transitions.push([high, next])
    previous = next
  }
  return { time: "local", start: first, end: last, offsetMinutes, transitions }
}
