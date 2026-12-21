import React, { useEffect, useMemo, useRef, useState } from "react"
import { mountHeatmap } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import { suggestChartViews } from "../../../experiments/semiotic-4/packages/communication/interop.mjs"
import { loadInteraction } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { timetable } from "../../../experiments/semiotic-4/examples/express-routes.mjs"
import RouteComparison, { Routes } from "./RouteComparison.jsx"
import "./evidence-example.css"

function readings(model, values) {
  const { stops, pairs } = model
  return pairs.flatMap(([i, j], k) => values[k] ? [{ from: stops[i], to: stops[j] }] : [])
}

function Grid({ model, values }) {
  const mount = useRef(null)
  const data = useMemo(() => readings(model, values), [model, values])
  const [width, resize] = useState(0)
  const [failed, fail] = useState(false)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => resize(Math.floor(entry.contentRect.width)))
    observer.observe(mount.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!width) return
    let owner, closed = false
    const target = document.createElement("div")
    mount.current.replaceChildren(target)
    mountHeatmap(target, {
      data, xField: "to", yField: "from", aggregation: "count", showValues: true,
      x: { categories: model.stops.slice(1) }, y: { categories: model.stops.slice(0, -1) },
      plot: { width: Math.max(110, Math.min(360, width - 66)), height: 145 }
    }, { renderer: "svg", animation: false, tooltip: m => m.text }).then(chart => {
      if (closed) chart.dispose()
      else { owner = chart; fail(false) }
    }, () => { if (!closed) fail(true) })
    return () => { closed = true; owner?.dispose(); target.remove() }
  }, [data, width, model])
  return <figure>
    <b>Reachable stops</b>
    <div ref={mount} className="ev-grid" />
    {failed && <p role="alert">Grid unavailable. The reachable pairs are listed below.</p>}
    <figcaption>Read from the row to the column. A 1 includes journeys with transfers.</figcaption>
    <small>{data.map(d => d.from + " → " + d.to).join(" · ")}</small>
  </figure>
}

function Switch({ choices, index, change }) {
  return <div className="ev-buttons">{choices.map((name, i) =>
    <button key={name} aria-pressed={index === i} onClick={() => change(i)}>{name}</button>
  )}</div>
}

function Experiment({ model, reader }) {
  const [local, scope] = useState(0)
  const [selection, choose] = useState(0)
  const [skips, count] = useState(false)
  const [arcs, learn] = useState(false)
  const [reuse, preferReuse] = useState(false)
  const { stops, evidence, express } = model
  const { signals } = evidence
  const four = stops.length === 4
  const baseline = useMemo(() => suggestChartViews({ evidence }, reader), [evidence, reader])
  // Let the selector pick two real networks that expose the missing reading.
  const pair = baseline.witness ?? baseline.best.necessary.find(p => p.view === "Link count")
  const current = [...pair.cases, 1 << express][selection]
  const skills = [...(skips ? ["skips"] : []), ...(arcs ? ["arcs"] : [])]
  const plan = suggestChartViews({ evidence: { ...evidence, skills, ...(local && { caseIndex: current, preferReusable: reuse }) } }, reader)
  const { best } = plan
  const visible = best?.signals ?? ["reachable", "links"]
  // Only the extra annotation can disappear. Its certificate assumes
  // that both the grid and the total remain available.
  const annotation = !local && best?.necessary.find(p => p.view === "Skip one stop")
  const withhold = annotation && !annotation.neededIn.includes(current)
  const end = stops.at(-1)
  return <>
    <p>Can you ride from A to {end} without changing? Services run left to right. Each pair of stops has at most one direct link.</p>
    <div className="ev-switches">
      <Switch choices={["Morning", "Evening", "Express only"]} index={selection} change={choose} />
      <Switch choices={["Every timetable", "Just this one"]} index={local} change={scope} />
    </div>
    <div className="ev-options">
      {four && <label><input type="checkbox" checked={skips} onChange={e => count(e.target.checked)} /> Count links that skip one stop when needed</label>}
      <label><input type="checkbox" checked={arcs} onChange={e => learn(e.target.checked)} /> I can read route diagrams</label>
      {local === 1 && <label><input type="checkbox" checked={reuse} onChange={e => preferReuse(e.target.checked)} /> On a tie, prefer a view that works for every timetable</label>}
    </div>
    <div className="ev-readings">
      {visible.includes("reachable") && <Grid model={model} values={signals.reachable[current]} />}
      {visible.includes("edges") && <Routes key={current} model={model} values={signals.edges[current]} />}
      {visible.includes("links") && <div className="ev-numbers">
        <div><b>{signals.links[current]}</b> direct links</div>
        {visible.includes("skips") && <div><b>{withhold ? "–" : signals.skips[current]}</b>
          {withhold ? "extra count unnecessary" : "skipping one stop"}</div>}
      </div>}
    </div>
    <div className="ev-verdict" role="status">
      <strong>{best ? (signals.direct[current] ? "Yes, there is a direct ride." : "No, you must change.") :
        "The grid and count cannot settle every timetable."}</strong>
      {best && <p>{best.views.join(" + ")}. {best.reuseFailure ?
        "This only works for some timetables. The examples below show where it fails." :
        "This works for all " + plan.cases + " possible timetables."}</p>}
      {best?.reuseFailure && <div>Two timetables give the same {visible.includes("links") ? "count" : "grid"}.
        {best.reuseFailure.cases.map(i => <div key={i}>
          {readings(model, signals.edges[i]).map(d => d.from + "→" + d.to).join(", ") || "No links"} · {signals.direct[i] ? "direct" : "no express"}
        </div>)}
      </div>}
      {annotation && <p>Only {annotation.neededIn.length} of {plan.cases} timetables need the extra count when the grid and total stay put. Try “Express only”.</p>}
      {!best && <p>Switch between morning and evening. Both show four links and the same grid. Try counting the links that skip one stop.</p>}
    </div>
    {best?.reuseFailure || withhold ? <p>{!withhold && visible.includes("links") ?
      "Three links fill every possible connection. With fewer links the count alone can mislead." :
      "A is connected to the last stop and no intermediate stop is reachable. A direct ride is the only possibility."}</p> :
      visible.includes("edges") ? <p>Look for a single arc connecting A to {end}. Reading one diagram now answers the whole question.</p> :
      <p>{four ? "The grid tells you which neighbors are linked. Subtract those links and any that skip one stop from the total. Only the express can remain." :
        "The grid reveals the links between neighbors. Any link left over must go directly from A to C. Try adding a fourth stop."}</p>}
    {plan.lesson?.views.includes("Route diagram") && <p>A reader who knows how to follow arcs can answer the question with one route diagram.</p>}
    {!visible.includes("edges") && <details>
      <summary>Check the actual routes</summary>
      <Routes key={current} model={model} values={signals.edges[current]} />
    </details>}
  </>
}

export default function EvidenceExample() {
  const [size, change] = useState(0)
  const [reader, ready] = useState(null)
  const model = useMemo(() => timetable(size + 3), [size])
  useEffect(() => {
    let closed = false
    loadInteraction().then(value => { if (!closed) ready(value) }, () => { if (!closed) ready(false) })
    return () => { closed = true }
  }, [])
  if (reader === null) return <p role="status">Comparing timetables…</p>
  return <div className="ev">
    <RouteComparison reader={reader || undefined} />
    <section className="ev-lab" aria-label="Find the express">
    <header><h2>Design the departures board</h2>
      <Switch choices={["Three stops", "Four stops"]} index={size} change={change} />
    </header>
    <Experiment key={size} model={model} reader={reader || undefined} />
    </section>
  </div>
}
