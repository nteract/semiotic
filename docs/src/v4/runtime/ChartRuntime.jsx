import { bookBag } from "./bookBag.js"
import React, { useEffect, useRef, useState } from "react"
import { Link, useLocation, useSearchParams } from "../routing.jsx"
import catalog from "../../../../experiments/semiotic-4/target/docs-assets/runtime-catalog.json"
import { NativeImage, Recipe, RuntimeTabs, useRuntime } from "./Runtime.jsx"
import { calendarView, dropView, settledView, valueView } from "@semiotic-experiment/chart-feeds/framework"
import { mountViews } from "./mount.js"

import { Arrivals } from "./Arrivals.jsx"
import { reviewMotion } from "./review-motion.js"

const prepare = { calendarView, dropView, settledView, valueView }

function Example({ entry, note, previous }) {
  const { component, live, image, source } = entry
  const choice = useRuntime(Boolean(live), Boolean(image))
  const host = useRef(null)
  const [error, setError] = useState("")
  const [drops, setDrops] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const { runtime, isLive } = choice
  useEffect(() => {
    setError("")
    setLoaded(false)
    setDrops(null)
    if (!isLive) return
    host.current.scrollTop = 0
    let request = live.request, view
    if (live.prepare) {
      try {
        view = prepare[live.prepare](live.request)
        if (view.kind !== live.kind) throw Error("This recipe needs a different host")
        request = view.request
        if (live.prepare === "dropView") request.mark = bookBag
      } catch (reason) {
        setError(reason.message)
        return
      }
    }
    return mountViews(runtime, [{ element: host.current, spec: live, request }],
      async (handles, active) => {
        const scene = await handles[live.kind].semanticScene()
        if (!active()) return
        if (!scene.table.rows.length) throw Error("The chart returned an empty table")
        if (view?.frame) setDrops({ chart: handles[live.kind], view, runtime })
        return reviewMotion(host.current, handles[live.kind], live, previous, () => setLoaded(true), error => setError(error.message))
      }, reason => setError(reason.message || String(reason)))
  }, [runtime, isLive, live, previous])
  return <>
    <RuntimeTabs choice={choice} />
    {isLive && drops?.runtime === runtime && <Arrivals key={runtime} {...drops} input={live.request} onError={setError} />}
    {error && <p role="alert">{error}</p>}
    {isLive
      ? <div className="rt-single" data-target={runtime} data-kind={live.kind} ref={host} aria-busy={!loaded && !error} />
      : <NativeImage image={image} />}
    {note?.(choice)}
    <Recipe choice={choice} spec={live} component={component} request={isLive ? live.request : source} image={!isLive && image} />
    <p className="rt-caption">This preview uses the v4 chart sample.{" "}
      <Link to={"/v4/examples/runtime-dashboard?runtime=" + runtime}>See the linked dashboard</Link></p>
  </>
}

function Balance({ spec }) {
  const { sources, product, loss } = spec.combines[0]
  const inputs = spec.data.filter(row => sources.includes(row.id))
  const output = inputs.reduce((sum, row) => sum + row.amount, 0) - loss
  const unused = spec.data.filter(row => !sources.includes(row.id))
  return <p className="rt-balance">
    {inputs.map(row => row.amount + " " + row.id).join(" + ")} → <strong>{output} {product}</strong> + {loss} lost
    {unused.map(row => <span key={row.id}>{row.amount} {row.id} unchanged</span>)}
  </p>
}

function Review({ entry, note }) {
  const [query, setQuery] = useSearchParams()
  const updated = entry.updated && query.get("edition") === "updated"
  const previous = useRef(null)
  function change() {
    previous.current = updated ? entry.updated.live : entry.live
    const next = new URLSearchParams(query)
    if (updated) next.delete("edition")
    else next.set("edition", "updated")
    setQuery(next, { replace: true, preventScrollReset: true })
  }
  return <>
    {entry.question && <p>{entry.question}</p>}
    {entry.live?.prepare === "settledView" && entry.live.kind !== "plot" && <p className="rt-caption">Still view from the physics recipe. The chart shows the measured result without playing a simulation.</p>}
    {entry.id === "crucible" && <Balance spec={entry.live.request.spec} />}
    {entry.live?.prepare === "dropView" && <p><Link to="/v4/reference/physics-frame#custom-drops">Make a custom drop chart</Link></p>}
    {entry.id === "events" && <p className="rt-caption">Each window spans ten ticks. An arrival is late if the watermark has reached the end of its window. We keep late readings in the count.</p>}
    {!entry.image && <p className="rt-caption">Browser sample · This example uses a browser chart host. Choose a browser environment below.</p>}
    {entry.updated && <div className="rt-tools">
      <strong role="status">{entry.component === "FunnelChart" ? updated ? "Vertical bars" : "Horizontal bars" : updated ? "Updated data" : "Original data"}</strong>
      <button onClick={change} type="button">{entry.component === "FunnelChart" ? updated ? "Show horizontal" : "Show vertical" : updated ? "Restore original" : "Show update"}</button>
    </div>}
    <Example key={updated ? "updated" : "original"} entry={updated ? entry.updated : entry}
      previous={previous.current} note={note && (choice => note(choice, updated))} />
  </>
}

export default function ChartRuntime({ path, open = false }) {
  const location = useLocation()
  const entry = catalog[path]
  const [expanded, setExpanded] = useState(() => open || new URLSearchParams(location.search).has("runtime"))
  if (!entry) return null
  return <details className="rt-compare" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Try {entry.label ?? entry.component} in {entry.live && entry.image ? "browser and native environments" : entry.live ? "browser environments" : "native environments"}</summary>
    {expanded && <Review entry={entry} />}
  </details>
}

const samples = Object.entries(catalog)
const choices = samples.map(([key, entry]) => ({ key, id: entry.id ?? key, name: entry.label ?? entry.component }))
const reviewed = choices.filter(({ key }) => catalog[key].id)

const storageKey = "semiotic-v4-gallery-feedback"
function savedNotes() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey))
    if (saved && typeof saved === "object" && Object.values(saved).every(value => typeof value === "string")) return saved
  } catch { /* Private browsing can disable storage. */ }
  return {}
}

export function RuntimeGallery() {
  const [query, setQuery] = useSearchParams()
  const [notes, setNotes] = useState(savedNotes)
  const [temporary, setTemporary] = useState(false)
  useEffect(() => {
    try {
      if (Object.keys(notes).length) sessionStorage.setItem(storageKey, JSON.stringify(notes))
      else sessionStorage.removeItem(storageKey)
      setTemporary(false)
    } catch { setTemporary(true) }
  }, [notes])
  const selected = choices.find(item => item.id === query.get("sample")) ?? choices.find(item => item.key === "/charts/process-sankey")
  const entry = catalog[selected.key]
  function choose(id) {
    const next = new URLSearchParams(query)
    next.set("sample", id)
    next.delete("edition")
    setQuery(next, { replace: true, preventScrollReset: true })
  }
  function note({ runtime, options }, updated) {
    const heading = [selected.name, options[runtime], entry.updated && (updated ? "Updated" : "Original")].filter(Boolean).join(" · ")
    const responses = Object.entries(notes).filter(([, text]) => text.trim())
    const file = responses.map(([title, text]) => "## " + title + "\n\n" + text.trim() + "\n").join("\n")
    return <details className="rt-notes">
      <summary>Record feedback{responses.length > 0 && " (" + responses.length + ")"}</summary>
      <label>{heading}
        <textarea rows={4} value={notes[heading] ?? ""} placeholder="What did you see first? What was hard to tell?"
          onChange={event => {
            const text = event.target.value
            setNotes(previous => ({ ...previous, [heading]: text }))
          }} />
      </label>
      <p>{temporary ? "Download before leaving or reloading this gallery." : "Notes stay in this browser tab. Download before closing it."} Nothing is sent.</p>
      {file && <div className="rt-tools"><a href={"data:text/markdown;charset=utf-8," + encodeURIComponent(file)} download="semiotic-4-feedback.md">Download all notes</a>
        <button type="button" onClick={() => { if (window.confirm("Clear all gallery notes in this tab?")) setNotes({}) }}>Clear all notes</button>
      </div>}
    </details>
  }
  return <section className="rt-compare" data-sample={selected.id} aria-label="Adapter gallery">
    <label className="rt-tools">Chart sample
      <select value={selected.id} onChange={event => choose(event.target.value)}>
        <optgroup label="Review samples">{reviewed.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>
        <optgroup label="Chart library">{choices.filter(({ key }) => !catalog[key].id).sort((a, b) => a.name.localeCompare(b.name))
          .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>
      </select>
    </label>
    <Review key={selected.id} entry={entry} note={note} />
  </section>
}
