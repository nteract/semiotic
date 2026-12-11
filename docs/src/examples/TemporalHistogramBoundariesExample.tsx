import React, { useState } from "react"
import { TemporalHistogram } from "semiotic/realtime"

// Support tickets a day from Jan 10 to Dec 15, binned by calendar month: the first and last
// months are partial, and February is shorter than March.
const DAY = 86_400_000
const START = Date.UTC(2026, 0, 10)
const END = Date.UTC(2026, 11, 15)
const MONTHS = [START, ...Array.from({ length: 11 }, (_unused, i) => Date.UTC(2026, i + 1, 1)), END]
const data = Array.from({ length: (END - START) / DAY }, (_unused, day) => ({
  time: START + day * DAY,
  value: 4 + ((day * 7) % 5) + (day > 200 && day < 260 ? 4 : 0),
}))

const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" })
const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })

export default function TemporalHistogramBoundariesExample() {
  const [range, setRange] = useState<[number, number] | null>(null)
  return (
    <div>
      <TemporalHistogram
        data={data}
        binBoundaries={MONTHS}
        brush={{ dimension: "x", snap: "bin" }}
        onBrush={(extent) => setRange(extent ? extent.x : null)}
        tickFormatTime={(ms) => month.format(ms)}
        fill="#6f42c1"
        gap={2}
        responsiveWidth
        height={260}
        background="transparent"
        title="Support tickets by month"
        description="Tickets per calendar month from January 10 to December 15. Each bar spans its month, so the partial first and last months are narrower."
      />
      <p aria-live="polite">
        {range
          ? `Selected ${date.format(range[0])} to ${date.format(range[1])}`
          : "Drag across the bars, or focus the chart and press an arrow key, to select whole months."}
      </p>
    </div>
  )
}

export const temporalHistogramBoundariesCode = `import React, { useState } from "react"
import { TemporalHistogram } from "semiotic/realtime"

// Support tickets a day from Jan 10 to Dec 15, binned by calendar month: the first and last
// months are partial, and February is shorter than March.
const DAY = 86_400_000
const START = Date.UTC(2026, 0, 10)
const END = Date.UTC(2026, 11, 15)
const MONTHS = [START, ...Array.from({ length: 11 }, (_unused, i) => Date.UTC(2026, i + 1, 1)), END]
const data = Array.from({ length: (END - START) / DAY }, (_unused, day) => ({
  time: START + day * DAY,
  value: 4 + ((day * 7) % 5) + (day > 200 && day < 260 ? 4 : 0),
}))

const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" })
const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" })

export default function TemporalHistogramBoundariesExample() {
  const [range, setRange] = useState<[number, number] | null>(null)
  return (
    <div>
      <TemporalHistogram
        data={data}
        binBoundaries={MONTHS}
        brush={{ dimension: "x", snap: "bin" }}
        onBrush={(extent) => setRange(extent ? extent.x : null)}
        tickFormatTime={(ms) => month.format(ms)}
        fill="#6f42c1"
        gap={2}
        responsiveWidth
        height={260}
        background="transparent"
        title="Support tickets by month"
        description="Tickets per calendar month from January 10 to December 15. Each bar spans its month, so the partial first and last months are narrower."
      />
      <p aria-live="polite">
        {range
          ? \`Selected \${date.format(range[0])} to \${date.format(range[1])}\`
          : "Drag across the bars, or focus the chart and press an arrow key, to select whole months."}
      </p>
    </div>
  )
}
`
