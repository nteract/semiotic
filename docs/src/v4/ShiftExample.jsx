import React, { useEffect, useRef, useState } from "react"
import { mountGroupedBar, mountStackedBar } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import { linkCharts } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"

const weeks = [
  { series: ["Day", "Night"], rows: [
    { id: "North", values: [56, 24] }, { id: "South", values: [22, 18] }
  ] },
  { series: ["Evening", "Day", "Night"], rows: [
    { id: "North", values: [9, 54, 27] }, { id: "South", values: [10, 21, 19] }
  ] }
]

function nightShare(data, row) {
  const count = row.values[data.series.indexOf("Night")]
  const total = row.values.reduce((sum, value) => sum + value, 0)
  return row.id + " had " + count + " of " + total + " visits at night (" + Math.round(100 * count / total) + "%)."
}

export default function ShiftExample() {
  const counts = useRef(null), shares = useRef(null)
  const charts = useRef([])
  const [ready, setReady] = useState(false)
  const [week, setWeek] = useState(0)
  const [error, setError] = useState("")
  useEffect(() => {
    let live = true
    const pair = []
    let linked
    const common = { plot: { width: 288, height: 184 }, legendInteraction: "highlight" }
    async function open() {
      for (const [mount, node, title, normalize] of [
        [mountGroupedBar, counts.current, "Visits by shift", false],
        [mountStackedBar, shares.current, "Share of visits by shift", true]
      ]) {
        const chart = await mount(node, { ...common, title,
          data: normalize ? { ...weeks[0], normalize: true } : weeks[0] },
          normalize ? { format: { value: n => Math.round(n * 100) + "%" } } : {})
        if (!live) return chart.dispose()
        pair.push(chart)
      }
      // Both views identify a bar by clinic and shift. The reader can start in either table.
      pair.forEach((chart, i) => chart.subscribe(state => {
        const peer = pair[1 - i]
        const id = state.selected?.id ?? null
        if (id !== (peer.state().selected?.id ?? null)) peer.select(id)
      }))
      linked = await linkCharts("visits", {
        counts: { chart: pair[0], members: "id" },
        shares: { chart: pair[1], members: "id" },
      }, { onError: reason => { if (live) setError(reason.message) } })
      if (!live) return linked.dispose()
      charts.current = pair
      setReady(true)
    }
    open().catch(reason => {
      pair.forEach(chart => chart.dispose())
      if (live) setError(reason.message)
    })
    return () => {
      live = false
      linked?.dispose()
      pair.forEach(chart => chart.dispose())
      charts.current = []
    }
  }, [])

  function changeWeek() {
    const next = 1 - week
    charts.current[0].push(weeks[next])
    charts.current[1].push({ ...weeks[next], normalize: true })
    setWeek(next)
  }

  return (
    <section className="v4-shifts" aria-labelledby="night-visits">
      <h2 id="night-visits">Which clinic relies more on the night shift?</h2>
      <p>North sees more people at night. South sees a larger share of its visits at night.
        Hover over <strong>Night</strong> in either legend to find the same visits in both charts.
        Click to lock it, then try adding another shift. Click a locked entry again to release it.</p>
      <div className="v4-shift-pair">
        <div><h3>How many visits?</h3><div ref={counts} /></div>
        <div><h3>What share of each clinic?</h3><div ref={shares} /></div>
      </div>
      {error && <p role="alert">{error}</p>}
      <p role="status">Week {week + 1}. {weeks[week].rows.map(row => nightShare(weeks[week], row)).join(" ")}</p>
      <p>Choose <strong>South · Night</strong> in either data table. Both charts mark the same visits.
        Switch weeks to see what happens when an evening shift joins the schedule.
        The stacked bars show shares. Both tables and tooltips report counts.</p>
      <button type="button" disabled={!ready} onClick={changeWeek}>Show week {2 - week}</button>
    </section>
  )
}
