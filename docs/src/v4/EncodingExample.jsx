import React, { useEffect, useRef, useState } from "react"
import { chartPlaceholder, mountArea, mountNetwork, mountSankey, mountWaterfall } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import "./encoding.css"

const month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")
const chartSizes = { standard: { width: 520, height: 224 }, transfers: { width: 640, height: 352 } }
const titles = { Forecast: "Monthly orders", Deliveries: "Warehouse route", Transfers: "Transfer volumes", Stock: "Boxes on hand" }
const colors = { primary: "#116263", categorical: ["#116263"], surface: "#fffefa", text: "#173536" }
const arrivals = [42, 9, -18, 12, 15, -8, 20, -7, 11, -21, 10, 17]
function batch(i) {
  return { id: String(i + 1), step: "Lot " + (i + 1), value: arrivals[i % arrivals.length] }
}
function orders(cut) {
  return { series: ["Orders"], rows: [25, 40, 32, 55, 47, 52, 58, 68, 56, 79, 82, 76].map((value, i) =>
    ({ id: month[i], x: i + 1, values: [i < cut ? value + [2, -5, 4, -7][i % 4] : value] })) }
}

function boundary(cut) {
  return [
    { when: { axis: "x", eq: cut + 1 }, style: { dataState: "pending" } },
    { when: { axis: "x", gt: cut + 1 }, style: { dataState: "projected" } }
  ]
}

const stations = ["Port", "Mill", "Press", "Bind", "Store"]
const routes = {
  nodes: stations.map((id, i) => ({ id, height: [0, 12, 24, 36, 48][i] })),
  edges: stations.slice(1).map((target, i) => ({ id: "route-" + i, source: stations[i], target, value: 6 }))
}
function stateStyle(cell, density, angle) {
  return {
    pending: { fill: { pattern: { type: "grid", cell, density, size: 4, pitch: 8 }, fillOpacity: .18 } },
    projected: { fill: { pattern: { type: "hatch", spacing: 6, angle } } }
  }
}

function perspective(type, transfers) {
  return type === "flat" ? "flat" : { type, grid: 32, thickness: 9, elevation: transfers ? 8 : "height" }
}
const networkRules = [
  { when: { field: "id", eq: "node:Press" }, style: { dataState: "pending" } },
  { when: { field: "id", in: ["node:Bind", "node:Store"] }, style: { dataState: "projected" } }
]
const clock = { transition: { durationMs: 540 } }
const studio = {
  pending: {
    fill: { fill: "#9f431d", fillOpacity: .12, pattern: {
      type: "grid", pitch: 10, size: 7, shade: { top: .45, bottom: 1 },
      cell: { polygon: [[0, 0], [.5, .35], [1, 0], [1, .6], [.5, 1], [0, .6]] }
    } },
    line: { stroke: "#9f431d", strokeWidth: 2, strokeOpacity: .6 },
    point: { fill: "#9f431d", radius: 1.3 }
  },
  projected: {
    fill: { pattern: { type: "grid", cell: "triangle", pitch: 9, size: 5 },
      stroke: "mark", strokeDasharray: "1 3", strokeWidth: 1.5 },
    line: { strokeDasharray: "1 3" },
    point: { fill: "none", stroke: "mark", strokeWidth: 2 }
  }
}
const modes = ["Forecast", "Deliveries", "Transfers", "Stock"]
const tips = {
  Forecast: "Move the reporting date. Which month is still being counted? Which months are estimates?",
  Deliveries: "Tilt the route. Find the depot waiting on a count, then follow the two planned stops.",
  Transfers: "Press is waiting on a count. Bind and Store are projected. Compare the flow leaving Press with the one leaving Bind, then change which flows inherit each style.",
  Stock: "Receive a lot. Look for its arrival, follow older lots as they fade, then wait six seconds without a delivery."
}

export default function EncodingExample() {
  const [mode, setMode] = useState("Forecast")
  const [source, setSource] = useState("Ready")
  const [cut, setCut] = useState(5)
  const [design, setDesign] = useState("default")
  const [custom, setCustom] = useState(studio)
  const [draft, setDraft] = useState(() => JSON.stringify(studio, null, 2))
  const [designError, setDesignError] = useState("")
  const [cell, setCell] = useState("dot")
  const [density, setDensity] = useState(1)
  const [angle, setAngle] = useState(45)
  const [tilt, setTilt] = useState("isometric")
  const [edgeStyleBy, setEdgeStyleBy] = useState({ pending: "source", projected: "source" })
  const [curve, setCurve] = useState("exponential")
  const [paused, setPaused] = useState(false)
  const [reduced, setReduced] = useState(false)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const [mounted, setMounted] = useState(null)
  const chart = mounted?.mode === mode && mounted.source === source && mounted.curve === curve
    ? mounted.chart : null
  const host = useRef(null)
  const shipment = useRef(6)
  const forecast = mode === "Forecast", live = mode === "Stock", transfers = mode === "Transfers"
  const network = !forecast && !live
  const dataStates = design === "default" || live ? undefined
    : design === "custom" ? custom : stateStyle(cell, density, angle)
  const animation = live ? {
    transition: { durationMs: 420 }, highlight: { when: "arrival", durationMs: 1200 },
    age: { basis: "rank", curve, minOpacity: .4 }, stale: { afterMs: 6000, opacity: .55 }
  } : clock
  const styleRules = forecast ? boundary(cut) : network ? networkRules : [
    { when: { field: "value", lt: 0 }, style: { fill: "#ad421b", pattern: { type: "hatch", angle: 135, spacing: 5 } } }
  ]
  const theme = { version: 1, ...(dataStates && { dataStates }), colors: transfers
    ? { ...colors, categorical: ["#116263", "#a1541e", "#385c92", "#723e67", "#186443"] } : colors }
  const api = { styleRules, ...(dataStates && { theme: { version: 1, dataStates } }), animation,
    ...(network && { perspective: perspective(tilt, transfers) }), ...(transfers && { edgeStyleBy }) }
  const request = { plot: transfers ? chartSizes.transfers : chartSizes.standard, title: titles[mode], theme, styleRules, animation,
    ...(transfers && { edgeStyleBy }) }
  const emptyMessage = forecast ? "No orders for this period" : "No records for this period"
  const failureMessage = "The warehouse did not respond"
  const settings = source === "Ready" ? JSON.stringify(api, null, 2) : [
    "const placeholder = chartPlaceholder(host, " + JSON.stringify({ title: request.title, size: request.plot }) + ")",
    source === "Empty" ? 'placeholder.empty("' + emptyMessage + '")' :
      source === "Failed" ? 'placeholder.failed("' + failureMessage + '")' : ""
  ].join("\n")
  const latest = useRef()
  latest.current = { request, cut, tilt }

  useEffect(() => {
    // Each async mount owns its container, including during a rapid switch.
    const root = document.createElement("div")
    host.current.append(root)
    let disposed = false, owner
    setError("")
    setMounted(null)
    setStatus("")
    const { request, cut, tilt } = latest.current
    async function open() {
      if (source !== "Ready") {
        owner = chartPlaceholder(root, { title: request.title, size: request.plot })
        if (source === "Empty") owner.empty(emptyMessage)
        if (source === "Failed") owner.failed(failureMessage)
        return
      }
      shipment.current = 6
      owner = forecast
        ? await mountArea(root, { ...request, data: orders(cut),
          axes: { x: { ticks: month.map((_, i) => i + 1) } } }, { format: { x: x => month[x - 1] } })
        : transfers
          ? await mountSankey(root, { ...request, nodeLabels: true,
            nodes: [...stations, "Yard", "Stack", "Dock"].map(id => ({ id })),
            edges: [
              ["Port", "Mill", 12], ["Yard", "Mill", 4], ["Yard", "Stack", 6],
              ["Mill", "Press", 11], ["Mill", "Stack", 5], ["Press", "Bind", 11],
              ["Stack", "Dock", 11], ["Bind", "Store", 11], ["Dock", "Store", 4]
            ].map(([source, target, value], i) => ({ id: "route-" + i, source, target, value })),
            perspective: perspective(tilt, true) })
          : network
          ? await mountNetwork(root, { ...request, data: routes,
            perspective: perspective(tilt, transfers), radius: 28, edgeWidth: 4, zoomable: true,
            nodeMark: (_, { base, x, y, label }) => [base, { shape: "text", text: label, x, y: y < 100 ? y - 40 : y + 44 }],
            layout: ({ nodes }) => nodes.map(({ id }, i) => ({ id, x: 56 + i * 102, y: i % 2 ? 64 : 154 })) })
          : await mountWaterfall(root, { ...request, capacity: 10, data: Array.from({ length: 6 }, (_, i) => batch(i)) })
      if (disposed) owner.dispose()
      else setMounted({ mode, source, curve, chart: owner })
    }
    open().catch(reason => { if (!disposed) setError(reason.message) })
    return () => { disposed = true; owner?.dispose(); root.remove() }
  }, [mode, source, curve, forecast, network, transfers, emptyMessage])

  useEffect(() => {
    if (!chart || source !== "Ready") return
    chart.animation?.setPaused(paused)
    chart.animation?.setReducedMotion(reduced ? "reduce" : "system")
    if (!live) return
    const read = () => setStatus(chart.animation?.current?.status ?? "")
    read()
    const id = setInterval(read, 250)
    return () => clearInterval(id)
  }, [chart, paused, reduced, source, live])

  async function change(next) {
    if (!chart) return
    try {
      if (next.cut !== undefined) {
        setCut(next.cut)
        await chart.update({ styleRules: boundary(next.cut) })
        await chart.push(orders(next.cut))
      } else if (next.tilt) {
        setTilt(next.tilt)
        chart.setPerspective(perspective(next.tilt, transfers))
      } else if (next.edgeStyleBy) {
        chart.setEdgeStyleBy(next.edgeStyleBy)
        setEdgeStyleBy(next.edgeStyleBy)
      } else if (next.arrival) {
        await chart.push(batch(shipment.current++))
      } else {
        const { cell: glyph = cell, density: share = density, angle: direction = angle } = next
        const name = next.design ?? "controls"
        const values = name === "custom" ? JSON.parse(draft)
          : name === "controls" ? stateStyle(glyph, share, direction) : {}
        await chart.update({ theme: { ...theme, dataStates: values } })
        if (name === "custom") setCustom(values)
        setDesign(name)
        setDesignError("")
        setCell(glyph)
        setDensity(share)
        setAngle(direction)
      }
    } catch (reason) {
      if (next.design === "custom") setDesignError("Kept the previous design. " + reason.message)
      else setError(reason.message)
    }
  }
  return (
    <section className="encoding-lab" aria-label="Warehouse review">
      <header><h2>Warehouse notebook</h2>
        <div>{modes.map(name => <button key={name} aria-pressed={mode === name}
          onClick={() => { setMode(name); setSource("Ready"); setPaused(false) }}>{name}</button>)}</div>
      </header>
      <p>{tips[mode]}</p>
      <div className="encoding-controls">
        <label>Source <select value={source} onChange={e => setSource(e.target.value)}>
          {["Ready", "Loading", "Empty", "Failed"].map(name => <option key={name}>{name}</option>)}
        </select></label>
        {forecast && <label>Counted through <select value={cut} disabled={!chart} onChange={e => change({ cut: +e.target.value })}>
          {month.slice(1, 10).map((name, i) => <option key={name} value={i + 2}>{name}</option>)}
        </select></label>}
        {network && <label>Projection <select value={tilt} disabled={!chart} onChange={e => change({ tilt: e.target.value })}>
          {["flat", "isometric", "pixel", "dimetric", "military", "cabinet"].map(name => <option key={name}>{name}</option>)}
        </select></label>}
        {transfers && ["pending", "projected"].map(state => (
          <label key={state}>{state === "pending" ? "Pending flows" : "Projected flows"}{" "}
            <select value={edgeStyleBy[state]} disabled={!chart}
              onChange={e => change({ edgeStyleBy: { ...edgeStyleBy, [state]: e.target.value } })}>
              <option value="source">From node</option>
              <option value="target">Into node</option>
              <option value="either">Either end</option>
              <option value="none">Off</option>
            </select>
          </label>
        ))}
        {live && <><label>Decay <select value={curve} onChange={e => setCurve(e.target.value)}>
          {["linear", "exponential", "step"].map(name => <option key={name}>{name}</option>)}
        </select></label><button disabled={!chart || paused} onClick={() => change({ arrival: true })}>Receive lot</button>
        <output>{paused ? "Paused" : status}</output></>}
      </div>
      <div ref={host} className="encoding-paper" />
      {error && <p role="alert">{error}</p>}
      {!live && <div className="encoding-controls">
        <label>State styles <select value={design} disabled={!chart} onChange={e => change({ design: e.target.value })}>
          <option value="default">Semiotic defaults</option>
          <option value="controls">Pattern controls</option>
          <option value="custom">My theme</option>
        </select></label>
        {design === "controls" && <><label>Pending <select value={cell} disabled={!chart} onChange={e => change({ cell: e.target.value })}>
          {["dot", "square", "diamond", "cross", "triangle"].map(name => <option key={name}>{name}</option>)}
        </select></label>
        <label>Density <input type="range" min=".0625" max="1" step=".0625" value={density} disabled={!chart}
          onChange={e => change({ density: +e.target.value })} /> {Math.round(density * 100)}%</label>
        <label>Projected <select value={angle} disabled={!chart} onChange={e => change({ angle: +e.target.value })}>
          {[0, 45, 90, 135].map(number => <option key={number} value={number}>{number}°</option>)}
        </select></label></>}
      </div>}
      {!live && <details className="encoding-editor">
        <summary>Edit the dataStates theme</summary>
        <p>Try the chevron design below or edit its JSON. Coordinates run from 0 to 1 across and down each cell.
          Each entry replaces the drawing for one state and mark type. Omit an entry to keep its default.</p>
        <textarea aria-label="State theme JSON" spellCheck={false} value={draft} rows={12}
          onChange={event => setDraft(event.target.value)} />
        <div className="encoding-controls">
          <button disabled={!chart} onClick={() => change({ design: "custom" })}>Apply theme</button>
          <button disabled={!chart} onClick={() => change({ design: "default" })}>Restore defaults</button>
          {design === "custom" && <span role="status">My theme is active</span>}
        </div>
        {designError && <p role="alert">{designError}</p>}
      </details>}
      <div className="encoding-controls">
        <button disabled={!chart} onClick={() => setPaused(!paused)}>{paused ? "Resume" : "Pause"}</button>
        <label><input type="checkbox" checked={reduced} onChange={e => setReduced(e.target.checked)} /> Reduce motion</label>
        <span>{live ? "Changing decay restarts the feed." : "Solid marks are counted."}</span>
      </div>
      <details><summary>See the settings</summary>
        <pre>{settings}</pre>
      </details>
    </section>
  )
}
