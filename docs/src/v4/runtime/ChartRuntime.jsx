import { bookBag } from "./bookBag.js"
import React, { useEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation, useSearchParams } from "../routing.jsx"
import catalog from "../../../../experiments/semiotic-4/target/docs-assets/runtime-catalog.json"
import { NativeImage, Recipe, RuntimeTabs, useRuntime } from "./Runtime.jsx"
import { calendarView, crucibleView, galtonView, dropView, settledView, valueView } from "@semiotic-experiment/chart-feeds/framework"
import { mountViews } from "./mount.js"

import { Arrivals } from "./Arrivals.jsx"

const prepare = { calendarView, crucibleView, galtonView, dropView, settledView, valueView }

// An edition change on these charts is one complete data push. Keep the
// framework, the canvas and the reader's selection alive across the change.
function TransitionPreview({ runtime, live }) {
  const request = useMemo(() => live.prepare === "valueView" ? valueView(live.request).request : live.request, [live])
  const host = useRef(null)
  const [initial] = useState({ ...live, request })
  const current = useRef(live)
  const [chart, setChart] = useState(null)
  const [finished, setFinished] = useState(null)
  const [error, setError] = useState("")
  useEffect(() => mountViews(runtime, [{ element: host.current, spec: initial, request: initial.request }],
    handles => setChart(handles[initial.kind]), reason => setError(reason.message)), [runtime, initial])
  useEffect(() => {
    if (!chart) return
    let active = true
    async function update() {
      if (live !== current.current) {
        if (JSON.stringify(live.request.styleRules) !== JSON.stringify(current.current.request.styleRules))
          await chart.update({ styleRules: request.styleRules ?? [] })
        current.current = live
        if (["histogram", "heatmap", "waterfall"].includes(live.kind)) await chart.reset(request.data)
        else if (chart.replace) chart.replace(request.data)
        else await chart.push(request.data)
      }
      await chart.animation.finished()
      if (chart.presentationError) throw chart.presentationError
      if (active && !(await chart.semanticScene()).table.rows.length) throw Error("The chart returned an empty table")
      if (active) setFinished(live)
    }
    setFinished(null)
    update().catch(reason => { if (active) setError(reason.message) })
    return () => { active = false }
  }, [chart, live, request])
  return <>
    {error && <p role="alert">{error}</p>}
    <div className="rt-single" data-target={runtime} data-kind={live.kind} ref={host} aria-busy={finished !== live && !error} />
  </>
}

function Example({ entry, note }) {
  const { component, image, source } = entry
  const [alternate, setAlternate] = useState(false)
  const live = useMemo(() => {
    if (!alternate) return entry.live
    if (entry.mechanical) return { ...entry.live, prepare: "galtonView", request: entry.mechanical }
    const { request } = entry.live
    return { ...entry.live, request: { ...request, spec: { ...request.spec, remove: [] } } }
  }, [entry, alternate])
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
    if (!isLive || entry.transition) return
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
        if (view?.frame && live.request.chart !== "GauntletChart") setDrops({ chart: handles[live.kind], view, runtime, live })
        setLoaded(true)
      }, reason => setError(reason.message || String(reason)))
  }, [runtime, isLive, live, entry.transition])
  return <>
    <RuntimeTabs choice={choice} compact />
    {entry.id === "crucible" && <p className="rt-caption">{isLive
      ? "Each bead represents one unit. Replay charge, mixing, combination and pouring. The recorded loss belongs to the whole batch."
      : "Native balance view · This static Sankey accounts for the inputs, output and loss. Choose a browser tab to replay the vessel."}</p>}
    {isLive && entry.id === "gauntlet" && <div className="rt-tools">
      <button type="button" onClick={() => setAlternate(!alternate)}>{alternate ? "Apply review gate" : "Before review"}</button>
      {alternate ? "Before the gate" : "After one risk removal per project"} · score = 75 minus 8 per remaining attachment, minimum 0.
    </div>}
    {isLive && entry.mechanical && <div className="rt-tools">
      <button type="button" onClick={() => setAlternate(!alternate)}>{alternate ? "Measured yields" : "Simulate peg turns"}</button>
      {alternate ? "Seed 42 · 32 simulated balls, six fair left or right decisions each. R counts right turns. Replay follows those decisions."
        : "Measured yields · Each value fixes its bin. The drop animates the data. No random turns."}
    </div>}
    {isLive && drops?.runtime === runtime && drops.live === live && <Arrivals key={runtime} {...drops} input={live.request} onError={setError} />}
    {error && <p role="alert">{error}</p>}
    {isLive && entry.transition ? <TransitionPreview key={runtime + live.kind} runtime={runtime} live={live} /> : isLive
      ? <div className="rt-single" data-target={runtime} data-kind={live.kind} ref={host} aria-busy={!loaded && !error} />
      : <div className="rt-native"><NativeImage image={image} /></div>}
    {note?.(choice)}
    <Recipe choice={choice} spec={live} component={isLive && live.prepare === "crucibleView" ? "CrucibleChart" : component} request={isLive ? live.request : source} image={!isLive && image} />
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
  function change() {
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
    <Example key={entry.transition ? entry.component : updated ? "updated" : "original"} entry={updated ? entry.updated : entry}
      note={note && (choice => note(choice, updated))} />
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
