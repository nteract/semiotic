import React, { useState } from "react"
import { TemporalHistogram } from "semiotic/realtime"

// One reading a minute for a day: CPU load on a build farm, in percent.
const MINUTE = 60_000
const START = Date.UTC(2026, 10, 30)
const NOW = START + 17 * 60 * MINUTE
const data = Array.from({ length: 24 * 60 }, (_unused, i) => {
  const hours = i / 60
  return {
    time: START + i * MINUTE,
    load: 38 + 22 * Math.exp(-((hours - 10) ** 2) / 6) + 30 * Math.exp(-((hours - 16.5) ** 2) / 2) + ((i * 37) % 9),
  }
})

// A ladder of bin sizes: each zone uses the smallest whose bars stay 20 px wide.
const LADDER = [1, 2, 5, 10, 15, 30, 60, 120].map((minutes) => minutes * MINUTE)

export default function TemporalHistogramZonesExample() {
  const [focus, setFocus] = useState<number | null>(null)
  const zones = [
    { to: NOW - 60 * MINUTE, label: "Earlier", focus: focus === 0 },
    { to: NOW, label: "Last hour", focus: focus === 1 },
    { label: "Estimate", focus: focus === 2 },
  ]
  return (
    <div>
      <div role="group" aria-label="Give a zone more room" style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        {zones.map((zone, index) => (
          <button
            key={zone.label}
            type="button"
            aria-pressed={focus === index}
            onClick={() => setFocus(focus === index ? null : index)}
          >
            {zone.label}
          </button>
        ))}
      </div>
      <TemporalHistogram
        data={data}
        timeAccessor="time"
        valueAccessor="load"
        aggregation="mean"
        binSize={LADDER}
        minBarWidth={20}
        barWidth={0.62}
        roundedTop={6}
        timeExtent={[START, START + 24 * 60 * MINUTE]}
        valueExtent={[0, 100]}
        xZones={zones}
        styleRules={[{ when: { field: "zone", eq: "Estimate" }, style: { dataState: "projected" } }]}
        animate={{ duration: 400 }}
        fill="#1f7a8c"
        responsiveWidth
        height={300}
        background="transparent"
        title="Build farm CPU load"
        description="Mean CPU load per bar over a day. The last hour and the estimate after it share the axis with the rest of the day; the estimate is drawn as a shaded grid with a dashed outline."
      />
    </div>
  )
}

export const temporalHistogramZonesCode = `import React, { useState } from "react"
import { TemporalHistogram } from "semiotic/realtime"

const MINUTE = 60_000
// A ladder of bin sizes: each zone uses the smallest whose bars stay 20 px wide.
const LADDER = [1, 2, 5, 10, 15, 30, 60, 120].map((minutes) => minutes * MINUTE)

function ZonedLoad({ data, start, now }) {
  const [focus, setFocus] = useState(null)
  return (
    <TemporalHistogram
      data={data}                       // one reading a minute: { time, load }
      timeAccessor="time"
      valueAccessor="load"
      aggregation="mean"                // a gauge: average the readings in each bar
      binSize={LADDER}
      minBarWidth={20}
      barWidth={0.62}
      roundedTop={6}
      xZones={[
        { to: now - 60 * MINUTE, label: "Earlier", focus: focus === 0 },
        { to: now, label: "Last hour", focus: focus === 1 },
        { label: "Estimate", focus: focus === 2 },
      ]}
      styleRules={[{ when: { field: "zone", eq: "Estimate" }, style: { dataState: "projected" } }]}
      animate={{ duration: 400 }}       // the axis, bars and ticks ease to a new focus
    />
  )
}`
