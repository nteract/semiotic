import React, { useId, useMemo, useState } from "react"
import { suggestChartViews } from "../../../experiments/semiotic-4/packages/communication/interop.mjs"
import { timetable } from "../../../experiments/semiotic-4/examples/express-routes.mjs"

// These are schematic tracks. Sharing the same geometry at every size lets
// a reader follow an individual service from the index into the large map.
const points = { A: [41, 119], B: [147, 106], C: [270, 139], D: [379, 101] }
const bends = {
  AB: [79, 103, 113, 102], BC: [202, 108, 223, 144], CD: [313, 143, 348, 127],
  AC: [100, 201, 202, 202], BD: [213, 55, 305, 47], AD: [111, -3, 278, -10]
}
const routes = Object.fromEntries(Object.entries(bends).map(([id, [a, b, c, d]]) => {
  const [x, y] = points[id[0]], [u, v] = points[id[1]]
  // Position and tangent of this cubic at its midpoint.
  const mx = (x + 3 * (a + c) + u) / 8, my = (y + 3 * (b + d) + v) / 8
  const angle = Math.atan2(d + v - b - y, c + u - a - x) * 180 / Math.PI
  return [id, { path: `M${x} ${y} C${a} ${b} ${c} ${d} ${u} ${v}`, mx, my, angle }]
}))

function ChartPaper() {
  const prefix = useId()
  const shore = "M-8 -8H171L134 9 99 13 80 19 86 27 62 43 54 39 35 53 41 60 12 85 -8 86Z " +
    "M286 -6H426V84L403 80 399 66 376 57 381 48 358 40 353 48 343 44 350 34 329 26 318 13Z " +
    "M-7 140L20 151 32 174 57 186 53 195 64 201 71 192 106 209 162 212 181 230H-7Z " +
    "M202 228L228 212 251 208 282 191 297 172 314 168 317 177 353 164 348 155 369 143 396 146 422 126V229Z"
  return <g aria-hidden="true" pointerEvents="none">
    <defs>
      <pattern id={prefix + "blocks"} width="23" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(-24)">
        <path fill="#368182" d="M0 0h15v12H0z M17 0h5v6h-5z M17 7h5v5h-5z" />
      </pattern>
      <pattern id={prefix + "water"} width="57" height="31" patternUnits="userSpaceOnUse">
        <path d="M0 14h12m3 0h4m9 12h16m-9-3h14" stroke="#71c9c5" opacity=".16" />
      </pattern>
    </defs>
    <path fill="#10394d" d="M0 0h420v220H0z" />
    <path fill={`url(#${prefix}water)`} d="M0 0h420v220H0z" />
    {[27, 16, 7].map((w, i) => <path key={w} d={shore} stroke={["#15495a", "#1a5762", "#22696e"][i]}
      fill="none" strokeWidth={w} strokeLinejoin="round" />)}
    <path d={shore} fill="#245661" />
    <path d={shore} fill={`url(#${prefix}blocks)`} stroke="#6bb8ac" strokeWidth="1.3" />
    <path d="M41 64l7 9m-14-4 7 9m-14-4 7 9m279 91 6 19m39-34 7 14m4-20 7 14M377 55l-4 9"
      fill="none" stroke="#6bb8ac" strokeWidth="3" />
  </g>
}

const keyOf = (model, k) => model.pairs[k].map(i => model.stops[i]).join("")
const links = (model, values) => values.flatMap((yes, k) => yes ? [keyOf(model, k)] : [])
const describe = id => id[0] + " to " + id[1] + " · direct"

export function Routes({ model, values, shared, active, highlight, title, note, skipCount }) {
  const [tip, show] = useState(null)
  const [local, setLocal] = useState(null)
  const focus = highlight ? active : local
  function pointAt(id) {
    show(id)
    if (highlight) highlight(id)
    else setLocal(id)
  }
  const services = links(model, values)
  const express = keyOf(model, model.express)
  const changed = services.filter(id => shared ? !shared.includes(id) : id === express)
  return <figure className="ev-map">
    <div className="ev-map-head"><b>{title || "Direct routes"}</b><span>{note || "Left to right"}</span></div>
    <svg viewBox="0 0 420 220" role="group" aria-label={(title || "Direct services") + " from left to right"}>
      <ChartPaper />
      {services.map(id => {
        const { path, mx, my, angle } = routes[id]
        const color = changed.includes(id) ? "#ffbd69" : "#b1ebe4"
        return <g key={id} opacity={focus && focus !== id ? 0.35 : 1} className="ev-track">
          <path d={path} fill="none" stroke="#10394d" strokeWidth="11" pointerEvents="none" />
          <path d={path} fill="none" stroke={color} strokeWidth={focus === id ? 8 : 5} pointerEvents="none" />
          <path d={path} fill="none" stroke="transparent" strokeWidth="18" role="img" tabIndex={0}
            aria-label={describe(id)} onPointerEnter={() => pointAt(id)} onPointerLeave={() => pointAt(null)}
            onFocus={() => pointAt(id)} onBlur={() => pointAt(null)}
            onKeyDown={e => { if (e.key === "Escape") pointAt(null) }} />
          <g pointerEvents="none" transform={`translate(${mx} ${my})`}>
            {changed.includes(id) ? <>
              <rect x="-32" y="-12" width="64" height="24" rx="12" fill={color} />
              <text textAnchor="middle" y="5" fontSize="15" fontWeight="700" fill="#102c40">{id[0]} → {id[1]}</text>
            </> : <path d="M-4 -6L3 0 -4 6" fill="none" stroke={color} strokeWidth="4" transform={`rotate(${angle})`} />}
          </g>
        </g>
      })}
      {model.stops.map(s => <g key={s} transform={`translate(${points[s]})`} pointerEvents="none">
        <circle r="15" stroke="#10394d" strokeWidth="3" fill={focus?.includes(s) ? "#ffbd69" : "#fff8df"} />
        <text y="6" textAnchor="middle" fill="#10394d" fontWeight="800" fontSize="18">{s}</text>
      </g>)}
    </svg>
    {shared && <div className="ev-skips">
      <b>{skipCount} {skipCount === 1 ? "link skips" : "links skip"} one stop</b>
      <span>{services.filter(id => id === "AC" || id === "BD").map(id => id[0] + "→" + id[1]).join(" · ") || "None"}</span>
    </div>}
    <div className="ev-tip">{tip ? <span role="tooltip">{describe(tip)}</span>
      : focus ? (services.includes(focus) ? "Same service here" : "No matching service") :
        services.map(id => id[0] + "→" + id[1]).join("  ·  ") || "No direct services"}</div>
  </figure>
}

function Miniature({ model, values }) {
  return <svg aria-hidden="true" viewBox="0 0 420 220">
    {links(model, values).map(id => <path key={id} d={routes[id].path} fill="none" strokeWidth="18"
      stroke={id === "AD" ? "#ad421b" : "currentColor"} />)}
    {Object.values(points).map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r="24" fill="currentColor" />)}
  </svg>
}

// Condition on precisely the two things a passenger can read on the board.
// Group every timetable needing the extra count by its public readings.
function findTies(reader) {
  const model = timetable(4)
  const { evidence } = model
  const { links, reachable } = evidence.signals
  const plan = suggestChartViews({ evidence: { ...evidence, skills: ["skips"] } }, reader)
  const { neededIn } = plan.best.necessary.find(p => p.view === "Skip one stop")
  const buckets = new Map()
  for (const i of neededIn) {
    const key = JSON.stringify([links[i], reachable[i]])
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(i)
  }
  return { model, groups: [...buckets.values()], count: neededIn.length }
}

export default function RouteComparison({ reader }) {
  const { model, groups, count } = useMemo(() => findTies(reader), [reader])
  const { signals } = model.evidence
  const [selected, choose] = useState(0)
  const [active, highlight] = useState(null)
  const cases = groups[selected]
  const expressSkips = signals.skips[cases.find(i => signals.direct[i])]
  const shared = links(model, signals.edges[cases[0]]).filter(id =>
    cases.every(i => links(model, signals.edges[i]).includes(id)))
  return <section className="ev-story" aria-label="Compare the actual routes">
    <small>Eastbound ferries &nbsp; / &nbsp; A fictional harbor</small>
    <h2>Same destinations. Different journeys.</h2>
    <p>From A to D, can you stay on board? Gold labels mark the routes that change. Every line is one direct ride, traveling left to right.</p>
    <div className="ev-maps" key={selected} data-boards={cases.length}>
      {cases.map((i, j) => <Routes key={i} model={model} values={signals.edges[i]} active={active} highlight={highlight}
        skipCount={signals.skips[i]} shared={shared} title={selected ? "Service " + (j + 1) : ["Morning", "Evening"][j]}
        note={signals.direct[i] ? "A → D nonstop" : "Transfer required"} />)}
    </div>
    <div className="ev-finding" aria-live="polite">
      <strong>{signals.links[cases[0]]} direct links &nbsp; / &nbsp; {signals.reachable[cases[0]].filter(Boolean).length} reachable pairs</strong>
      <p>{selected === 0 ? "One boat that went from A to C now goes to D. " : ""}
        The destinations and total stay the same. In this set, the express runs precisely when {expressSkips === 0 ? "no links skip" : "one link skips"} a single stop.</p>
    </div>
    <h3>All {count} timetables that fool the board</h3>
    <p>Of {signals.edges.length} possible timetables, these are the only ones that need the extra count. Pick a set to compare the routes above.</p>
    <div className="ev-sets">{groups.map((group, k) =>
      <button key={k} aria-pressed={k === selected} onClick={() => { choose(k); highlight(null) }}>
        <span>Set {k + 1} · {group.length} boards</span>
        <span>{group.map(i => <Miniature key={i} model={model} values={signals.edges[i]} />)}</span>
      </button>)}</div>
  </section>
}
