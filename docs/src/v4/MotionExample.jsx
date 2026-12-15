import React, { useEffect, useMemo, useRef, useState } from "react"
import { loadInteraction, motionPaths, mountMotionAnnotations } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { BasinReadings, BasinSurface } from "./BasinReadings.jsx"
import "./motion-example.css"

// A scale model. Positions are in centimetres. Every row is one second apart.
const tracks = {
  A: [[50,95], [82,95], [114,95], [146,95], [178,95], [210,95]],
  B: [[337,95], [305,95], [273,95], [241,95], [209,95], [177,95]],
  C: [[376,130], [416,127], [448,99], [472,64], [504,58], [535,65]],
  D: [[488,149], [455,144], [427,136], [400,112], [370,92], [335,76]],
  E: [[56,239], [99,268], [149,264], [190,229], [224,200], [257,211]],
  F: [[163,294], [167,249], [184,218], [220,216], [242,245], [250,282]],
  G: [[353,282], [380,269], [403,240], [405,211], [379,195], [349,205]],
  H: [[547,257], [545,254], [543,252], [542,250], [541,249], [543,249]],
  J: [[79,150], [95,161], [124,166], [154,166], [192,163], [222,148]],
  K: [[514,178], [480,197], [456,228], [457,263], [482,280], [522,294]],
}
const width = 600, height = 338
const wall = { x: 274, y: 165, width: 54, height: 173 }
const names = { velocity: "Velocity", speed: "Speed", trajectory: "Trajectory", questions: "Compare A + B" }
const questions = [
  { id: "gap", kind: "separation", subjects: ["A", "B"], weight: 2 },
  { id: "rates", kind: "speed", subjects: ["A", "B"] },
]
const scenarios = { meet: "Meet head-on", slower: "B heads east at 16", faster: "B heads east at 48" }
const levels = ["Dots only", "Speeds", "Gap", "Gap and speeds"]
// Give J a fixed label below its dot, clear of the channel A and B share.
const labelY = id => id === "J" ? 32 : -25
const reasons = {
  unasked: "Outside the question", incomplete: "Insufficient for an answer",
  obstacle: "Would cover another reading", collision: "Too close to a shown cue",
  "too-small": "Too short to distinguish", limit: "Outside the cue limit",
  ink: "Beyond the ink budget", stationary: "No recent movement",
  outside: "Would leave the plot", shown: "Shown", shortlist: "Outside the shortlist"
}
const explain = r => r.glyph === "heading" ? "Direction only" : r.conflictsWith ? "Too close to " + r.conflictsWith.join(", ") : reasons[r.status]
const speed = r => r.speed.toFixed(1) + " cm/s"
const heading = ({ x, y }) => [
  x && Math.abs(x) + " cm/s " + (x < 0 ? "west" : "east"),
  y && Math.abs(y) + " cm/s " + (y < 0 ? "north" : "south"),
].filter(Boolean).join(", ") || "stationary"

function Evidence({ scene, onLevel }) {
  const { answers: [gap, rates], frontier } = scene.evidence
  const both = frontier.find(p => p.utility === 3)
  const headingOnly = scene.readings.some(r => r.glyph === "heading")
  const result = gap.separation === "closing" ? "closing" : gap.separation === "opening" ? "widening" : "level"
  return <div className="motion-evidence">
    <div aria-live="polite">
      <small>What the drawing can tell you</small>
      <h3>{gap.covered ? "The gap is " + result + "." : "The drawing leaves the gap unanswered."}</h3>
      <p>{!gap.covered ? "From the readings, the gap is " + result + ". Both floats need a visible cue to show it here." :
        gap.requires === "heading" ? "Every pair of speeds consistent with these directions gives the same answer." :
        "Both are heading east. The faster float determines whether the gap grows or shrinks."}
        {" "}{rates.covered ? "You can compare speeds from arrow lengths." :
          headingOnly ? "The chevrons say nothing about speed." : "Compare speeds in the table."}</p>
    </div>
    <div>
      <small>Minimum stroke length · plot units</small>
      <div className="motion-costs" role="group" aria-label="Choose the evidence to draw">
        {frontier.map(p => <button key={p.utility} aria-pressed={scene.selection.utility === p.utility}
          onClick={() => onLevel(p.utility)}>
          <span>{levels[p.utility]}</span><b>{p.ink}</b>
          <i style={{ width: 100 * p.ink / (frontier.at(-1).ink || 1) + "%" }}/>
        </button>)}
      </div>
      {headingOnly && both && <b>{Math.round(100 * (1 - scene.selection.used / both.ink))}% less stroke length for the gap alone</b>}
      {!both && <span>Two full arrows won’t fit the current constraints.</span>}
    </div>
  </div>
}

function Harbor({ reader }) {
  const [kind, setKind] = useState("velocity")
  const [time, setTime] = useState(3)
  const [scenario, setScenario] = useState("meet")
  const [level, setLevel] = useState(2)
  const comparing = kind === "questions"
  const [limit, setLimit] = useState(5)
  const [chosen, setChosen] = useState("A")
  const [tip, setTip] = useState(null)
  const [probe, setProbe] = useState(null)
  const [scale, setScale] = useState(1)
  const [reduced, setReduced] = useState(false)
  const [error, setError] = useState("")
  const surface = useRef(null), layer = useRef(null), latest = useRef(null)
  const scene = useMemo(() => {
    const items = Object.entries(tracks).map(([id, track]) => ({
      id, label: "Float " + id, kind: comparing ? "velocity" : kind, radius: 5, priority: id === chosen ? 20 : id === "A" || id === "B" ? 4 : 1,
      samples: track.slice(time - 3, time + 1).map(([x, y], i) => {
        const second = time - 3 + i
        const chase = id === "B" && comparing && scenario !== "meet"
        const position = chase ? 241 + (second - 3) * (scenario === "slower" ? 16 : 48) : x
        return { x: position, y, atMs: second * 1000 }
      })
    }))
    const labels = items.map(({ id, samples }) => {
      const p = samples[samples.length - 1]
      return { x: p.x - 11, y: p.y + labelY(id) - 20, width: 22, height: 21 }
    })
    const request = { width, height, items, limit, pixelsPerUnit: scale, horizonMs: 1500,
      ink: 720, obstacles: [wall, ...labels], questions: comparing ? questions : undefined, minimize: comparing ? "ink" : undefined }
    const plan = reader.motionAnnotations(request)
    if (!comparing) return plan
    const target = plan.evidence.frontier.find(p => p.utility >= level)
    return !target || target.ink === plan.selection.used ? plan :
      reader.motionAnnotations({ ...request, ink: target.ink })
  }, [reader, kind, limit, time, scale, chosen, comparing, scenario, level])
  useEffect(() => {
    latest.current = scene
    layer.current?.update(scene)
  }, [scene])
  useEffect(() => {
    let live = true
    const svg = surface.current
    const resize = new ResizeObserver(() => {
      // The inner overlay’s bounds follow the selected arrows. Measure the fixed plot instead.
      const ratio = svg.ownerSVGElement.getBoundingClientRect().width / width
      if (ratio) setScale(ratio)
    })
    resize.observe(svg.ownerSVGElement)
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)")
    const read = () => setReduced(preference.matches)
    read()
    preference.addEventListener("change", read)
    mountMotionAnnotations(svg, latest.current).then(mounted => {
      if (!live) return mounted.dispose()
      layer.current = mounted
      mounted.update(latest.current)
    }).catch(reason => { if (live) setError(reason.message) })
    return () => {
      live = false
      layer.current?.dispose()
      layer.current = null
      resize.disconnect()
      preference.removeEventListener("change", read)
    }
  }, [])
  const selected = scene.readings.find(r => r.id === chosen)
  const hover = scene.readings.find(r => r.id === tip)
  const replay = kind === "trajectory" && !reduced && scene.visible.length > 0
  return <section className="motion-tank" aria-label="Motion annotation experiment">
    <header>
      <div><small>Scale model · simulated readings</small><h2>Are the floats getting closer?</h2></div>
      <strong>00:0{time}</strong>
    </header>
    {comparing ? <p>At second 3 the dots stay in exactly the same place in all three scenarios. Change B’s motion. When do you need to know its speed?</p> :
      <p>Floats A and B move at exactly the same speed. Switch between <b>Speed</b> and <b>Velocity</b>. Then try <b>Compare A + B</b> to see how little ink the question needs.</p>}
    <div className="motion-tools">
      <div role="group" aria-label="What should the marks encode?">
        {Object.entries(names).map(([key, label]) => <button key={key} aria-pressed={kind === key}
          onClick={() => { setKind(key); setLevel(2); setScenario("meet"); setProbe(null) }}>{label}</button>)}
      </div>
      <label>Up to <b>{limit}</b> cues <input aria-label="Cue limit" type="range" min="0" max="10"
        value={limit} onChange={event => setLimit(+event.target.value)} /></label>
    </div>
    {comparing && <div className="motion-tools"><div role="group" aria-label="Change B’s velocity in cm/s">
      {Object.entries(scenarios).map(([key, name]) => <button key={key} aria-pressed={scenario === key}
        onClick={() => { setScenario(key); setLevel(2); setTime(3) }}>{name}</button>)}
    </div></div>}
    <div className="motion-spread">
    <div className="motion-basin">
      <svg viewBox="0 0 600 338" aria-label="Ten floats in a tidal basin" role="group">
        <BasinSurface wall={wall} />
        <svg ref={surface} aria-hidden="true" width={width} height={height} viewBox="0 0 600 338"/>
        {scene.readings.map(({ id, anchor: p, label, velocity, status, glyph }) =>
          <g key={id} data-float={id} data-probe={probe === id || undefined} role="button" aria-label={label + " · " + (glyph ?? "no cue") + " · " + heading(velocity) + ". " + reasons[status]}
            tabIndex={0} aria-pressed={id === chosen} transform={"translate(" + p.x + "," + p.y + ")"}
            onPointerEnter={() => setTip(id)} onPointerLeave={() => setTip(null)}
            onFocus={() => setTip(id)} onBlur={() => setTip(null)} onClick={() => setChosen(id)}
            onKeyDown={e => {
              if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setChosen(id) }
              if (e.key === "Escape") setTip(null)
            }}>
            <circle r="12" fill="transparent" />
            <circle className="float-ring" r="10" />
            {id === "B" ? <path className="float-dot" d="M0 -4.5L4.5 0 0 4.5-4.5 0Z" /> :
              <circle r={status === "shown" ? 3.3 : 4.5} className="float-dot"/>}
            <text textAnchor="middle" y={labelY(id)}>{id}</text>
          </g>)}
      </svg>
      {hover && <div className="motion-tip" role="tooltip" style={{
        left: "clamp(75px," + 100 * hover.anchor.x / width + "%,calc(100% - 75px))", top: 100 * hover.anchor.y / height + "%"
      }}>Float {hover.id} · {speed(hover)}</div>}
    </div>
    {comparing ? <Evidence scene={scene} onLevel={setLevel} /> :
      <BasinReadings key={kind + time} readings={scene.readings} speedOnly={kind === "speed"}
        chosen={chosen} choose={setChosen} hover={tip} onProbe={setProbe} />}
    </div>
    <div className="motion-caption"><span>{comparing && scene.readings.some(r => r.glyph === "heading") ?
      "Chevron orientation shows direction only" : comparing && !scene.visible.length ? "Current positions only" :
      kind === "trajectory" ? "Last 3 seconds · arrow points to the latest position" :
      kind === "speed" ? "Bar length shows speed · no direction" : "Arrow length shows 1½ seconds at the latest velocity"}</span>
      <b>{scene.visible.length} of {scene.readings.length} shown</b></div>
    <div className="motion-tools">
      <div>
        <button disabled={time === 3} onClick={() => { setProbe(null); setTime(t => t - 1) }}>−1 second</button>
        <button disabled={time === 5} onClick={() => { setProbe(null); setTime(t => t + 1) }}>+1 second</button>
      </div>
      {kind === "trajectory" && (reduced ? <span>Reduced motion · still paths</span> :
        <button disabled={!replay} onClick={() => layer.current?.replay()}>Replay 3 seconds</button>)}
    </div>
    {error && <p role="alert">{error}</p>}
    <p aria-live="polite"><b>Float {chosen} · {speed(selected)}</b> &nbsp; {heading(selected.velocity)}. {explain(selected)}.
      {kind === "trajectory" && <span className="motion-positions">Positions in cm from the top left, one second apart.
        {" "}{selected.samples.map(p => "(" + p.x + ", " + p.y + ")").join(" → ")}
      </span>}
    </p>
    <details><summary>Inspect all ten readings and why cues were withheld</summary>
      <table><thead><tr><th>Float</th><th>Speed</th><th>Latest velocity<br/>east, north (cm/s)</th><th>Drawing</th></tr></thead>
        <tbody>{scene.readings.map(r => <tr key={r.id}>
          <th><button aria-pressed={chosen === r.id} onClick={() => setChosen(r.id)}>{r.id}</button></th>
          <td>{speed(r)}</td><td>{r.velocity.x}, {0 - r.velocity.y}</td><td>{explain(r)}</td>
        </tr>)}</tbody>
      </table>
    </details>
    {comparing ? <p>The gap reading uses the latest velocities at these positions. It does not predict a collision. Try setting the cue limit to one.</p> :
    <p>Select a float to give it priority. The pier and the other floats still take precedence. Step to second 5 to see A and B trade places. Look in the table to see how the chart handles arrows that would cover the other float.</p>}
  </section>
}

function Gate({ reader }) {
  const [force, setForce] = useState(3)
  const scene = reader.motionAnnotations({ width: 215, height: 86, items: [
    { id: "force", kind: "arrow", from: { x: 152, y: 43 }, to: { x: 152, y: 43 - force * 10 } },
    { id: "pivot", kind: "torque", at: { x: 52, y: 43 }, armMetres: { x: 2, y: 0 }, forceNewtons: { x: 0, y: force } }
  ] })
  return <section className="motion-gate">
    <svg viewBox="0 0 215 104" role="img" aria-label={"Force " + force + " N, " + scene.readings[1].description}>
      <rect width="215" height="104" rx="5" fill="#d5ece8" />
      <path d="M0 0H18V34H26V52H18V104H0Z" fill="#efd49d" stroke="#947448" />
      {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M0 ${i * 11 + 7}h17`} stroke="#ba9966" />)}
      <path d="M17 43H52" stroke="#16384a" strokeWidth="6" />
      <rect x="52" y="38" width="100" height="10" stroke="#16384a" fill="#fff8dd" />
      {Array.from({ length: 7 }, (_, i) => <path key={i} d={`M${60 + 13 * i} 39l7 8h6l-7-8Z`} fill="#b24726" />)}
      <circle cx="52" cy="43" r="7" fill="#fff8dd" stroke="#16384a" strokeWidth="2" />
      <circle cx="52" cy="43" r="3" fill="#16384a" />
      <path d="M52 78v9m0-4.5H91m22 0h39m0-4.5v9" stroke="#16384a" fill="none" />
      <g fontSize="9" fontWeight="650" textAnchor="middle" fill="#16384a">
        <text x="102" y="86">2 m</text>
        <text x="52" y="18">Hinge</text>
        <text x="181" y={46 - force * 10} fill="#953915">{force} N</text>
      </g>
      {motionPaths(scene).map(mark => <path key={mark.id} d={mark.d} fill="none"
        stroke={mark.id === "force" ? "#953915" : "#16384a"} strokeWidth="2" />)}
    </svg>
    <div><h3>What would turn the gate?</h3>
      <p>A force applied two metres from the hinge produces <b>{scene.readings[1].torqueNm} N·m</b> of torque. Reverse it to see the turning direction change.</p>
      <label>Force {force} N <input type="range" min="-3" max="3" value={force} onChange={e => setForce(+e.target.value)} /></label>
    </div>
  </section>
}

export default function MotionExample() {
  const [reader, setReader] = useState(null)
  const [error, setError] = useState("")
  useEffect(() => {
    let live = true
    loadInteraction().then(r => { if (live) setReader(r) }, e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [])
  if (error) return <p role="alert">{error}</p>
  if (!reader) return <p role="status">Reading the harbor…</p>
  return <><Harbor reader={reader}/><Gate reader={reader}/></>
}
