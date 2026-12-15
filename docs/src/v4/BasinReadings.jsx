import React, { useId, useState } from "react"

// The pier occupies the same rectangle that the annotation solver reserves.
// Texture is confined to the banks, with a low contrast measuring grid in the water.
export function BasinSurface({ wall }) {
  const id = useId()
  const planks = id + "-planks"
  const ripples = id + "-water"
  return <g aria-hidden="true" pointerEvents="none">
    <defs>
      <pattern id={planks} width="54" height="19" patternUnits="userSpaceOnUse">
        <path fill="#efcf94" d="M0 0h54v19H0z" />
        <path stroke="#b98952" strokeWidth=".75" d="M0 0h54M0 9h54M18 0v9m18 0v10" />
        <path stroke="#ffedbc" strokeWidth="1.4" d="M0 1.5h54M0 10.5h54" />
      </pattern>
      <pattern id={ripples} width="95" height="56" patternUnits="userSpaceOnUse">
        <path stroke="#fff" strokeWidth="1.3" opacity=".48" d="M13 9h6m4 0h14m13 24h22m-11 4h18M7 50h12" />
      </pattern>
    </defs>
    <rect width="600" height="338" fill={`url(#${ripples})`} />
    <g className="motion-rules">
      {Array.from({ length: 11 }, (_, i) => <path key={i} d={"M" + (i + 1) * 50 + " 0v338"} />)}
      {Array.from({ length: 6 }, (_, i) => <path key={i} d={"M0 " + (i + 1) * 50 + "h600"} />)}
    </g>
    <path d="M0 16h236l15 14h95l15-14H600M0 326h272V164h58v162H600" stroke="#68aaa9" opacity=".45" strokeWidth="10" fill="none" />
    <g fill={`url(#${planks})`} stroke="#866439">
      <path d="M0 0H600V16H356l-15 12h-85l-15-12H0Z M0 338h600v-15H0Z" />
      <rect {...wall} />
    </g>
    {[25, 116, 208, 300, 392, 484, 575].map(x => <g key={x} fill="#5a5140">
      <circle cx={x} cy="8" r="3.2" /><circle cx={x} cy="331" r="3.2" />
    </g>)}
    <path className="motion-scale" d="M26 41v-8m0 4h50m0 4v-8M51 34v6" />
    <text x="84" y="42">50 cm</text>
    <path d="M285 173h32v133h-32Z" fill="#ffebbf" stroke="#c19b5f" />
    <text transform="translate(306 285) rotate(-90)" letterSpacing="3">PIER 01</text>
  </g>
}

const tint = id => id === "A" ? "#b7431c" : id === "B" ? "#145482" : "#15615e"

// These readings are separate from the cue budget in the basin. Show
// just the measured samples. Selecting a historical dot pins its float.
export function BasinReadings({ readings, speedOnly, chosen, choose, hover, onProbe }) {
  const [tip, setTip] = useState(null)
  function clear() {
    setTip(null)
    onProbe(null)
  }
  function point(id, x, y, value, key) {
    function show() {
      setTip({ key, value })
      onProbe(id)
    }
    const picked = id === chosen || id === hover || tip?.key === key
    return <g key={key} data-sample={key} role="button" aria-pressed={chosen === id} aria-label={value}
      tabIndex={0} transform={`translate(${x} ${y})`} onPointerEnter={show} onPointerLeave={clear}
      onFocus={show} onBlur={clear} onClick={() => choose(id)}
      onKeyDown={event => {
        if (event.key === "Escape") clear()
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(id) }
      }}>
      <circle r={speedOnly ? 9 : 6.5} fill="transparent" />
      {picked && <circle pointerEvents="none" r="8" fill="none" stroke={tint(id)} strokeWidth="1.6" />}
      {id === "B" ? <path d="M0-6L6 0 0 6-6 0Z" fill={tint(id)} /> : <circle r="4.8" fill={tint(id)} />}
    </g>
  }
  const [a, b] = ["A", "B"].map(id => readings.find(r => r.id === id))
  const speeds = [...readings].sort((p, q) => q.speed - p.speed)
  const latest = a.anchor.x - b.anchor.x
  return <aside className="basin-log" aria-label="Source measurements">
    <small>Source log &nbsp; / &nbsp; {speedOnly ? "All ten floats" : "A and B"}</small>
    <h3>{speedOnly ? "Who moves fastest?" : latest > 0 ? "A has passed B" : "B is east of A"}</h3>
    {speedOnly ? <svg viewBox="0 0 264 224" role="group" aria-label="Speed in centimetres per second">
      {speeds.map((r, i) => {
        const cy = 13 + i * 22, x = 25 + r.speed * 175 / 60
        return <g key={r.id} fill={tint(r.id)}>
          <text x="0" y={cy + 5} fontWeight="700">{r.id}</text>
          <path d={`M25 ${cy}H200`} stroke="#c5d8d8" />
          <path d={`M25 ${cy}H${x}`} stroke={tint(r.id)} strokeWidth="1.7" />
          {point(r.id, x, cy, `Float ${r.id} · ${r.speed.toFixed(1)} cm/s`, r.id)}
          <text x="262" y={cy + 5} textAnchor="end">{r.speed.toFixed(1)}</text>
        </g>
      })}
    </svg> : <PositionLog a={a} b={b} point={point} />}
    <div className="basin-note">{tip ? <span role="tooltip">{tip.value}</span> :
      speedOnly ? "Speed in cm/s. No heading." : "Position in cm from the left bank."}</div>
  </aside>
}

function PositionLog({ a, b, point }) {
  // A and B share the same horizontal lane and are sampled together.
  // Connecting successive samples shows the change of order at second five.
  const x = p => 32 + p.x * 0.45
  const y = i => 53 + i * 43
  const trace = r => r.samples.map((p, i) => [x(p), y(i)])
  return <svg viewBox="0 0 264 212" role="group" aria-label="Position of floats A and B each second and their distance apart">
    <g fill="#193c49" fontWeight="650">
      <text y="20">Time</text><text x="65" y="20" fill={tint("A")}>● A</text>
      <text x="118" y="20" fill={tint("B")}>◆ B</text><text x="262" y="20" textAnchor="end">Gap</text>
    </g>
    <polygon points={[...trace(a), ...trace(b).reverse()].join(" ")} fill="#c2e2d9" fillRule="evenodd" />
    {a.samples.map((p, i) => <g key={p.atMs} fill="#143b46">
      <path stroke="#8bbdb9" strokeDasharray="2 3" d={`M31 ${y(i)}H199`} />
      <text y={y(i) + 5}>{p.atMs / 1000}s</text>
      <text x="262" y={y(i) + 5} textAnchor="end" fontWeight={i === a.samples.length - 1 ? "750" : "500"}>
        {Math.abs(p.x - b.samples[i].x)} cm
      </text>
    </g>)}
    {[a, b].map(r => <g key={r.id}>
      <polyline points={trace(r).join(" ")} fill="none" stroke={tint(r.id)} strokeWidth="2.5" />
      {r.samples.map((p, i) => point(r.id, x(p), y(i),
        `Float ${r.id} · ${p.x} cm at ${p.atMs / 1000} s`, r.id + p.atMs))}
    </g>)}
  </svg>
}
