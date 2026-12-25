import React, { useEffect, useRef, useState } from "react"
import { loadContinuity, mountLine } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { mountHeatmap, mountHistogram } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import "./quickstart.css"
import "./continuity.css"

const tickets = [
  { id: "A", wait: 11, team: "North", shift: "AM" },
  { id: "B", wait: 17, team: "South", shift: "AM" },
  { id: "C", wait: 13, team: "North", shift: "AM" },
  { id: "D", wait: 24, team: "South", shift: "PM" },
  { id: "E", wait: 15, team: "South", shift: "PM" },
  { id: "F", wait: 21, team: "South", shift: "AM" },
  { id: "G", wait: 16, team: "South", shift: "AM" }
]
const titles = ["Wait in minutes", "Team and shift", "All arrivals"]
const notes = [
  "The first three tickets split across two cells.",
  "E enters the same wait range. The bar still has its old ID.",
  "F joins B’s cell, with a longer wait. Try combining the two views.",
  "G matches B in both views. A leaves the six-ticket window."
]
const point = ({ id, wait }) => ({ id, x: tickets.findIndex(t => t.id === id) + 1, y: wait })

function labelOf(chart, id) {
  const row = chart.semanticScene().table.rows.find(row => row.id === id)
  return row.details.bin.dimensions.map(d => d.label).join(" · ")
}

async function display(chart, result, detail) {
  const rules = result.matches.map(({ id, whole }) => ({
    when: { field: "id", eq: id },
    style: detail
      ? { fill: "#5524a8", radius: 6 }
      : { stroke: whole ? "#5524a8" : "#c34600", strokeWidth: 4 }
  }))
  await chart.update({ styleRules: rules })
  if (detail) return result.matches.map(m => m.id).join(", ")
  return result.matches.map(({ id, shared, total }) => {
    const label = labelOf(chart, id)
    return label + " · " + shared + " of " + total + (shared === total ? " (whole)" : " (mixed)")
  }).join("\n") || "No matching marks"
}

export default function ContinuityExample() {
  const plots = useRef([])
  const actions = useRef(null)
  const [round, restart] = useState(0)
  const [view, setView] = useState(null)
  const [error, setError] = useState("")
  const [combine, setCombine] = useState(false)
  const [busy, setBusy] = useState(true)

  useEffect(() => {
    let active = true
    let stop
    const charts = []
    let readers = []
    let step = 0
    let pin
    let running = false
    setView(null)
    setCombine(false)
    setError("")
    setBusy(true)
    const fail = reason => {
      if (active) {
        setBusy(false)
        setError(reason.message)
      }
    }
    async function start() {
      const loaded = await Promise.all(titles.map(() => loadContinuity("ticket-queue")))
      if (!active) return loaded.forEach(reader => reader.dispose())
      readers = loaded
      const data = tickets.slice(0, 4)
      const base = { data, idField: "id", capacity: 6 }
      const plot = { width: Math.min(390, Math.max(215, plots.current[0].clientWidth - 83)), height: 145 }
      const options = { renderer: "svg", animation: false, tooltip: mark => mark.text }
      const hist = await mountHistogram(plots.current[0], {
        ...base, plot, xField: "wait", x: { start: 0, step: 10, bins: 3 }
      }, options)
      if (!active) return hist.dispose()
      charts.push(hist)
      const heat = await mountHeatmap(plots.current[1], {
        ...base, plot, aggregation: "count", showValues: true,
        xField: "team", x: { categories: ["North", "South"] },
        yField: "shift", y: { categories: ["AM", "PM"] }
      }, options)
      if (!active) return heat.dispose()
      charts.push(heat)
      const line = mountLine(plots.current[2], {
        data: data.map(point), plot, title: { text: "Wait by arrival", draw: false }, legend: false,
        axes: { x: { label: "Arrival" }, y: { label: "Minutes" } }
      }, { renderer: "svg", animation: false })
      charts.push(line)
      await line.ready

      async function update(id) {
        if (!active || running) return
        running = true
        setBusy(true)
        try {
          if (id === undefined) {
            const row = tickets[4 + step++]
            hist.push(row)
            heat.push(row)
            await line.push(point(row))
          }
          if (!active) return
          const frames = await Promise.all(charts.map((chart, i) =>
            readers[i].read(chart, i === 2 ? row => [row.id] : undefined)))
          if (!active) return
          if (id !== undefined) pin = frames[0].pin(id)
          const results = frames.map(frame => frame.trace(pin))
          const plan = frames[0].filter(pin, frames[1])
          const clauses = plan.clauses.map(clause =>
            clause.map(({ view, id }) => labelOf(charts[view], id)).join(" AND "))
          const labels = await Promise.all(charts.map((chart, i) => display(chart, results[i], i === 2)))
          if (active) setView({ step, ids: pin.members.join(", "), labels, results, plan, clauses })
        } finally {
          running = false
          if (active) setBusy(false)
        }
      }
      await update("bin:1")
      if (!active) return
      stop = hist.subscribe(({ selected }) => {
        if (!selected) return
        hist.select(null)
        update(selected.id).catch(fail)
      })
      actions.current = () => update().catch(fail)
    }
    start().catch(fail)
    return () => {
      active = false
      actions.current = null
      stop?.()
      charts.forEach(chart => chart.dispose())
      readers.forEach(reader => reader.dispose())
    }
  }, [round])

  return (
    <section className="v4-continuity v4-quickstart-example" aria-label="Follow support tickets" aria-busy={busy}>
      <h2>Who waited 10 to 20 minutes?</h2>
      <p>Start with A, B and C. Advance the queue, or pin a different group by clicking a bar or using the arrow keys and Enter.</p>
      <div className="v4-quickstart-controls">
        <button disabled={busy || !view || view.step >= 3 || !!error} onClick={() => actions.current?.()}>
          {view?.step === 3 ? "Queue advanced" : "Add ticket " + tickets[4 + (view?.step ?? 0)].id}
        </button>
        <button disabled={busy || !view} aria-pressed={combine} onClick={() => setCombine(!combine)}>
          {combine ? "Hide combined filter" : "Combine views"}
        </button>
        <button disabled={busy} onClick={() => restart(n => n + 1)}>Start over</button>
        {view && <strong>Pinned {view.ids}</strong>}
      </div>
      {error && <p role="alert">{error}</p>}
      <div role="status" aria-atomic="true">
        {view && <>
          <strong>{notes[view.step]}</strong>
          {combine ? <>
            <p>Combined filter · {view.plan.covered} of {view.plan.from.members.length} pinned tickets</p>
            <p>{view.clauses.map(c => "(" + c + ")").join(" OR ") || "No safe filter"}</p>
            {!!view.plan.rescued.length && <p>Recovered by intersection · {view.plan.rescued.join(", ")}</p>}
            {view.plan.inseparable.map(({ member, outsider }) =>
              <p key={member}>Every available mark containing {member} also contains {outsider}.</p>)}
            {!!view.plan.missing.length && <p>Outside both views · {view.plan.missing.join(", ")}</p>}
          </> : <>
            <p>Team and shift · {view.results[1].text}</p>
            {!!view.results[1].blocked.length && <p>Mixed only · {view.results[1].blocked.join(", ")}</p>}
            {!!view.results[1].missing.length && <p>Outside this view · {view.results[1].missing.join(", ")}</p>}
          </>}
          <p>Arrival history · {view.results[2].covered} of {view.results[2].from.members.length} pinned tickets recovered.</p>
        </>}
      </div>
      <div className="continuity-key">
        <span>Whole mark</span><span>Mixed mark</span>
      </div>
      <div className="continuity-plots">
        {titles.map((title, i) => <figure key={title}>
          <h3>{title}</h3>
          <div className="v4-quickstart-plot" ref={el => { plots.current[i] = el }} />
          <figcaption>{view?.labels[i]}</figcaption>
        </figure>)}
      </div>
    </section>
  )
}
