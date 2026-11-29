/**
 * The focal value's text, with an optional muted decimal part.
 *
 * The decimal part is located on the formatted string, so it works for every
 * built-in format, any locale, and custom formatters: "$1,284.50", "1.284,50",
 * "82.5%", "1.2M".
 */
import * as React from "react"

/** The locale's decimal separator: "." for en-US, "," for de-DE. */
export function decimalSeparator(locale: string | undefined): string {
  try {
    const parts = new Intl.NumberFormat(locale ?? "en-US").formatToParts(1.5)
    return parts.find((part) => part.type === "decimal")?.value ?? "."
  } catch {
    // An unknown locale tag: fall back to the default locale's separator.
    return "."
  }
}

/**
 * Where the decimal part of a formatted number sits: the separator and the
 * digits after it. The separator must sit between digits, so a grouping
 * separator ("1,284" in en-US) and a trailing period are not matched. Returns
 * `null` when there is no decimal part.
 */
export function findFraction(
  formatted: string,
  decimal: string
): { start: number; end: number } | null {
  if (!decimal) return null
  let from = formatted.length
  while (from > 0) {
    const at = formatted.lastIndexOf(decimal, from - 1)
    if (at <= 0) return null
    const digits = /^\p{Nd}+/u.exec(formatted.slice(at + decimal.length))
    if (digits && /\p{Nd}$/u.test(formatted.slice(0, at))) {
      return { start: at, end: at + decimal.length + digits[0].length }
    }
    from = at
  }
  return null
}

/**
 * The `semiotic-bignumber__value-text` span. With `muted`, the decimal part
 * of the number is wrapped in `semiotic-bignumber__fraction` and drawn in the
 * secondary text color at the same size. `prefix` and `suffix` are the
 * decorations already applied to `text`; they are never searched.
 */
export function BigNumberValueText({
  text,
  prefix,
  suffix,
  muted,
  locale
}: {
  text: string
  prefix: string | undefined
  suffix: string | undefined
  muted: boolean
  locale: string | undefined
}): React.ReactElement {
  const decimal = React.useMemo(
    () => (muted ? decimalSeparator(locale) : ""),
    [muted, locale]
  )
  const lead = prefix?.length ?? 0
  const found = muted
    ? findFraction(text.slice(lead, text.length - (suffix?.length ?? 0)), decimal)
    : null
  if (!found) {
    return <span className="semiotic-bignumber__value-text">{text}</span>
  }
  const tail = text.slice(lead + found.end)
  return (
    <span className="semiotic-bignumber__value-text">
      {text.slice(0, lead + found.start)}
      <span
        className="semiotic-bignumber__fraction"
        style={{ color: "var(--semiotic-text-secondary, #6b7280)" }}
      >
        {text.slice(lead + found.start, lead + found.end)}
      </span>
      {tail || null}
    </span>
  )
}
