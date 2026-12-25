import React, { useEffect, useRef, useState } from "react"
import { mountScatterplotMatrix } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"

const series = ["Visits", "Staff", "Wait", "Rating"]

// Sixty synthetic clinics from a fixed seed. Southern clinics have fewer staff
// for the same visits, so people wait longer there and rate them lower.
export const clinics = (() => {
  let seed = 7
  const next = () => (seed = seed * 16807 % 2147483647) / 2147483647
  return Array.from({ length: 60 }, (_, i) => {
    const category = i % 2 ? "South" : "North"
    const visits = Math.round(30 + next() * 110)
    const staff = Math.max(3, Math.round(visits / (category === "South" ? 9 : 6) + (next() - 0.5) * 6))
    const wait = Math.round(6 + visits / staff * 3.2 + next() * 8)
    const rating = Math.min(5, Math.max(1, Math.round((5.2 - wait / 14 + (next() - 0.5) * 0.6) * 10) / 10))
    return { id: "Clinic " + (i + 1), values: [visits, staff, wait, rating], category }
  })
})()

const regions = new Map(clinics.map(({ id, category }) => [id, category]))

/** How many of the clinics the brushes leave in are in each region. */
export function brushedClinics(passing) {
  if (!passing) return "Nothing is brushed. All 60 clinics are shown."
  const south = passing.filter(id => regions.get(String(id)) === "South").length
  return passing.length + " of 60 clinics are in the brush: " + south + " in the South and " + (passing.length - south) + " in the North."
}

export default function MatrixExample() {
  const host = useRef(null), matrix = useRef(null)
  const [passing, setPassing] = useState(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    let live = true
    mountScatterplotMatrix(host.current, {
      title: "Sixty clinics by visits, staff, wait and rating",
      plot: { width: 520, height: 400 },
      data: { series, rows: clinics },
      // A brush in one panel leaves the other panels to show what it holds.
      brush: "crossfilter",
      legend: { interaction: "highlight" }
    }, {
      format: { Wait: minutes => minutes + " min" },
      onChange: state => { if (live) setPassing(state.passing) },
      onError: reason => { if (live) setError(reason instanceof Error ? reason.message : String(reason)) }
    }).then(mounted => {
      if (!live) return mounted.dispose()
      matrix.current = mounted
      setReady(true)
    }, reason => { if (live) setError(reason.message) })
    return () => {
      live = false
      matrix.current?.dispose()
      matrix.current = null
    }
  }, [])

  return (
    <section className="v4-shifts" aria-labelledby="clinic-waits">
      <h2 id="clinic-waits">Which clinics keep people waiting?</h2>
      <p>Each panel plots two measures of the same sixty synthetic clinics, and the diagonal counts each measure on its own.
        Drag across the long waits in the <strong>Wait</strong> histogram. The same clinics are marked in every other panel
        and the rest are washed out. Most of them are in the South, with fewer staff for their visits.</p>
      <div ref={host} />
      {error && <p role="alert">{error}</p>}
      <p role="status">{brushedClinics(passing)}</p>
      <p>Brush a second panel to narrow the set to the clinics inside both. Drag a brush to move it, drag an edge to resize it and
        double-click to clear it. Each end is a slider: Tab to it and use the arrow keys. Hover or focus a point to find one clinic
        in every panel, or choose its row in the data table to pin it.</p>
      <button type="button" disabled={!ready || !passing} onClick={() => matrix.current?.clear()}>Clear the brushes</button>
    </section>
  )
}
