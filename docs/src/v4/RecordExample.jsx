import React, { useEffect, useMemo, useRef, useState } from "react"
import { DataTable, Membership, TableBar } from "@semiotic-experiment/scatter-react/presentation"
import { loadContinuity } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import {
  createRecordFrame, mountParallelCoordinates, mountTrajectories,
  mountWeightedMatrix, mountWeightedNetwork
} from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import { advise, auditOverlap, enrollment, goals, studio } from "../../../experiments/semiotic-4/examples/record-lessons.mjs"
import "./record-example.css"

const views = {
  "weighted-matrix": [mountWeightedMatrix, "Shared students", "Read across from a studio. The mirror cells count the same people."],
  intersections: [null, "Exact groups", "Read the filled dots together. The bar counts only that combination. A hollow row means no studio."],
  "weighted-network": [mountWeightedNetwork, "Studio ties", "Thicker links mean more shared students. An isolated dot would have no partners. Nobody travels along a link."],
  "parallel-coordinates": [mountParallelCoordinates, "Work profiles", "Focus a line and use the arrow keys to isolate a student. Read each value against its own scale."],
  trajectories: [mountTrajectories, "Student journeys", "Follow a complete route from spring to fall. Students with the very same route share one line."]
}

function IntersectionTable({ frame, selection }) {
  const data = frame.marks("intersections")
  const sets = frame.schema.sets
  const max = Math.max(1, ...data.map(d => d.value))
  const label = d => d.label + " · " + d.members.join(", ")
  const pressed = d => {
    const count = d.members.filter(id => selection?.members.includes(id)).length
    return !count ? false : count === d.members.length && count === selection.members.length ? true : "mixed"
  }
  return <div data-record-view="intersections">
    <DataTable caption="Students in each exact group" data={data} rowKey={d => d.id}
      selection={{ label, pressed, activate: d => frame.select("intersections", pressed(d) === true ? null : d.id) }}
      tooltip={label}
      columns={[
        { label: sets.join(" · "), value: d => d.key.join(", "), summary: false, sortable: false,
          render: d => <Membership sets={sets} members={d.key} /> },
        { label: "Students", value: d => d.value, render: d => <TableBar value={d.value} max={max} /> }
      ]} />
  </div>
}

function Panel({ frame, kind, revision, selection }) {
  const host = useRef(null)
  const [mounted, setChart] = useState(null)
  const [result, report] = useState("")
  const [failed, fail] = useState(false)
  const [mount, title, description] = views[kind]
  useEffect(() => {
    let live = true
    let chart, pair
    const opening = mount ? mount(host.current, { frame, title, description }) : Promise.resolve(null)
    opening.then(handle => {
      if (!live) return handle?.dispose()
      chart = handle
      return loadContinuity("open-studio").then(reader => {
        if (!live) return reader.dispose()
        setChart(pair = { reader, chart, live: true })
      })
    }).catch(() => { if (live) fail(true) })
    // The pair stays in state until the next one is ready, so it says that it was let go.
    return () => {
      live = false
      chart?.dispose()
      if (pair) { pair.live = false; pair.reader.dispose() }
    }
  }, [mount, frame, title, description])
  useEffect(() => {
    if (!mounted?.live || !selection) return
    let live = true
    const { reader, chart } = mounted
    const pin = reader.publish({ generation: selection.generation, sourceRevision: selection.sourceRevision,
      marks: [selection] }).pin(selection.id)
    const reading = chart ? reader.read(chart) : Promise.resolve(reader.publish({ ...frame.state(), marks: frame.marks(kind) }))
    reading.then(current => {
      if (!live) return
      const { covered, blocked, missing, exact, single } = current.trace(pin)
      const name = single && frame.marks(kind).find(m => m.id === single)?.label.split(" · ")[0]
      report(exact ? single ? name + " contains exactly the pinned students." : "Several whole marks recover the pinned students."
        : [covered + " of " + pin.members.length + " recoverable using whole marks.",
          blocked.length ? "Mixed with others — " + blocked.join(", ") + "." : "",
          missing.length ? "Absent here — " + missing.join(", ") + "." : ""].filter(Boolean).join(" "))
    }).catch(() => { if (live) fail(true) })
    return () => { live = false }
  }, [mounted, revision, selection, frame, kind])
  return <figure>
    <h3>{title}</h3>
    <figcaption>{description}</figcaption>
    {mount ? <div ref={host} /> : <IntersectionTable frame={frame} selection={selection} />}
    {failed ? <p role="alert">Could not check this view.</p> :
      <p className="rv-trace" aria-live="polite">{selection ? result : "Choose a mark to follow the people behind it."}</p>}
  </figure>
}

function openStudio() {
  const frame = createRecordFrame({ ...studio, data: enrollment() })
  frame.select("intersections", frame.marks("intersections")[0].id)
  return frame
}

export default function RecordExample() {
  const [frame] = useState(openStudio)
  const [state, setState] = useState(() => frame.state())
  const [later, setLater] = useState(false)
  const [goal, setGoal] = useState("all")
  const [familiar, setFamiliar] = useState(false)
  const [protect, setProtect] = useState(false)
  const [compare, setCompare] = useState(false)
  useEffect(() => frame.subscribe(setState), [frame])
  const plan = useMemo(() => advise(goal, familiar, protect), [goal, familiar, protect])
  const best = plan.suggestions[0]
  const { low, high, weights, actual } = auditOverlap(frame)
  const matrix = "weighted-matrix"
  const showMatrix = best.mode !== "replace" || compare
  const recommendation = best.mode === "stay" ? "Keep the matrix"
    : (best.mode === "pair" ? "Keep the matrix and add " : "Switch to ") + views[best.id][1].toLowerCase()
  const lost = best.solo.answers.some(a => a.id === "pairs" && a.role === "lost")
  const { selection, sourceRevision } = state
  return <section className="rv-demo" aria-label="Open studio">
    <div className="rv-intro">
      <span>Open studio · {state.size} students</span>
      <h2>Which students attend the same studios?</h2>
      <p>These Semiotic views share a record frame. The charts use SVG so you can focus individual marks. The group counts use a Data Table. Other Semiotic hosts also support Canvas for dense or streaming plots.</p>
      <p>Ada and Eli joined all three studios. We pinned them in orange. Update the roster and see what the pair counts miss.</p>
      <div className="rv-totals">
        <div>Clay + Print<b>{weights[0]}</b></div>
        <div>Clay + Photo<b>{weights[1]}</b></div>
        <div>Print + Photo<b>{weights[2]}</b></div>
        <div>All three<b>{actual}</b></div>
      </div>
      <div className="rv-controls">
        <button type="button" className="rv-action" onClick={() => {
          frame.push(enrollment(!later))
          setLater(!later)
        }}>{later ? "Restore first roster" : "Update the roster"}</button>
        <span aria-live="polite">{later ? "Only Eli now takes all three." : "Ada and Eli take all three."}</span>
      </div>
      <p>With just eight students and these pair counts, the all-three count can be anywhere from <b>{low} to {high}</b>. Both rosters fit. Select a group of dots, a cell, a line or a link to change the pin.</p>
    </div>
    <div className="rv-choose">
      <label>What do you want to know?
        <select value={goal} onChange={e => { setGoal(e.target.value); setCompare(false) }}>
          {Object.entries(goals).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label><input type="checkbox" checked={familiar} onChange={e => { setFamiliar(e.target.checked); setCompare(false) }} /> I can read these views on my own</label>
      <label><input type="checkbox" checked={protect} onChange={e => setProtect(e.target.checked)} /> I still need the pair counts</label>
      <p aria-live="polite" className="rv-plan"><strong>{recommendation}.</strong>{" "}
        {best.mode === "stay" ? "The cells already answer this question."
          : best.mode === "pair" && !familiar ? "Start with the same eight students. Orange marks include pinned students. Dashes mean others joined them."
            : goal === "isolated" ? "A disconnected studio is easier to point to here. You could also check for a row of zeros."
              : lost ? "This view alone loses the pair counts." : "You can still reconstruct each pair by adding the groups that contain both studios."}</p>
      <details>
        <summary>Why this choice? Score {best.score}</summary>
        <p>We compared 1,032 cases before opening the record IDs. The question must be answerable. Gaining it earns six points. Losing pair counts costs one. Seeing an isolated studio directly earns four when that matters. Learning alongside the matrix costs two more than switching.</p>
        <ul>{[...plan.suggestions, ...plan.rejected].map(option =>
          <li key={option.mode + option.id}>{option.id ? views[option.id][1] : "Matrix"} ({option.mode}) · {
            option.assessment.blocked.length ? "Cannot answer " + option.assessment.blocked.map(q => goals[q]).join(" / ")
              : option.needs.length ? "Needs a guided introduction" : option.score + " points"
          }</li>)}</ul>
      </details>
    </div>
    <div className="rv-controls">
      <strong>Pinned · {selection?.members.join(", ") ?? "nobody"}</strong>
      {selection && <button type="button" onClick={() => frame.select(matrix, null)}>Clear pin</button>}
      {best.mode === "replace" && <button type="button" onClick={() => setCompare(!compare)}>{compare ? "Hide matrix" : "Compare with matrix"}</button>}
    </div>
    <div className="rv-plots">
      {showMatrix && <Panel key={matrix} frame={frame} kind={matrix} revision={sourceRevision} selection={selection} />}
      {best.id && <Panel key={best.id} frame={frame} kind={best.id} revision={sourceRevision} selection={selection} />}
    </div>
  </section>
}
