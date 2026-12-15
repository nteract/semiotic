import React, { useEffect, useRef, useState } from "react"
import { createTooltip } from "../../../../experiments/semiotic-4/packages/static-host/dist/core/tooltip.js"
import { atMix, colors, describe, groups, marks, percent, port, rate } from "./ferry.js"

const ink = "#173547"
const paper = "#fffdf5"
const rect = (x, y, width, height) => ({ kind: "rect", x, y, width, height })
const point = (cx, cy) => ({ kind: "circle", cx, cy, r: 9 })
const segment = (x1, y1, x2, y2) => ({ kind: "line", x1, y1, x2, y2 })

function Label({ x, y, children, align = "start", ...attrs }) {
  return <text x={x} y={y} textAnchor={align} dominantBaseline="central" {...attrs}>{children}</text>
}

function Shape({ shape, color, group, ...rest }) {
  const { kind, ...dimensions } = shape
  if (kind === "line") return <line {...dimensions} stroke={color} {...rest} />
  if (kind === "rect") return <rect {...dimensions} fill={color} {...rest} />
  const { cx, cy, r } = dimensions
  return group === "Gull"
    ? <circle {...dimensions} fill={color} {...rest} />
    : <rect x={cx - r} y={cy - r} width={r * 2} height={r * 2} transform={`rotate(45 ${cx} ${cy})`} fill={color} {...rest} />
}

// Each of the 300 April sailings has the same area in the manifest.
// Both carriers have whole rows of 20. A route boundary divides every row
// in proportion to its share of that carrier’s trips.
function Manifest({ draw }) {
  const columns = 20, pitch = 18, rowHeight = 10, left = 103
  return <g>
    <Label x={6} y={21} fill={ink} fontWeight="750">3. Who sails where?</Label>
    <Label x={468} y={21} align="end" fill={ink} fontSize="15">One hull per trip</Label>
    {groups.map((g, j) => {
      const y = j ? 162 : 66
      const rows = g.total / columns
      const color = colors[g.name]
      const split = g.cells[0].total / rows
      return <g key={g.name}>
        <Label x={6} y={y + 8} fill={color} fontWeight="750">{g.name}</Label>
        <Label x={6} y={y + 38} fill={ink} fontSize="15">{g.total} trips</Label>
        <path d={`M${left + split * pitch} ${y - 4}v${rows * rowHeight + 8}`} stroke={ink} strokeDasharray="2 3" />
        {g.cells.map((c, k) => {
          const start = left + (k ? split * pitch : 0)
          const count = c.total / rows
          const mark = marks.project(g.name + "-share" + k, rect(start, y, count * pitch, rows * rowHeight))
          return <g key={c.name}>
            <Label x={k ? left + columns * pitch : left} y={y - 14} align={k ? "end" : "start"}
              fill={ink} fontSize="15" fontWeight="650">{k ? "Port" : "Sea"} {percent(c.total, g.total)}%</Label>
            {draw(g, mark, { light: !k, text: describe(mark) + " · " + c.success + " on time" })}
            <g pointerEvents="none" aria-hidden="true" fill={k ? paper : color} stroke={k ? paper : color}>
              {Array.from({ length: c.total }, (_, i) => {
                const x = start + (i % count) * pitch + 2, top = y + Math.floor(i / count) * rowHeight + 2
                return <path key={i} data-trip={i < c.success ? "on-time" : "late"}
                  d={`M${x} ${top + 1}h14l-3 5h-9Z`}
                  fill={i < c.success ? undefined : "none"} strokeWidth="1.1" />
              })}
            </g>
          </g>
        })}
      </g>
    })}
    <g stroke={ink} strokeWidth="1.2">
      <path d="M104 280h17l-3 6h-12Z" fill={ink} />
      <path d="M263 280h17l-3 6h-12Z" fill="none" />
    </g>
    <Label x={129} y={283} fill={ink} fontSize="15">On time</Label>
    <Label x={288} y={283} fill={ink} fontSize="15">Late</Label>
  </g>
}

function RatePanel({ view, draw, compact }) {
  const paired = view === "paired-bars"
  const late = view === "exception-bars"
  const title = paired ? "On time by route" : late ? "Late arrivals" : "On time overall"
  const height = compact ? 26 : 36
  const start = paired ? 66 : 43
  const step = compact ? 36 : 58
  const left = 83, range = paired ? 178 : 380
  const compare = paired ? groups[0].cells.map((c, k) => rate(c) - rate(groups[1].cells[k])) :
    [late ? groups[0].exceptions - groups[1].exceptions : rate(groups[0]) - rate(groups[1])]
  const leader = compare[0] > 0 ? groups[0] : groups[1]
  return <g>
    <Label x={6} y={18} fontWeight="750" fill={ink}>
      {compact ? (paired ? "2. " : "1. ") : ""}{title}
    </Label>
    {compare.every(v => v === compare[0]) && <Label x={468} y={18} align="end" fontSize="15" fontWeight="700" fill={colors[leader.name]}>
      {leader.name} +{Math.abs(compare[0])} {late ? "trips" : "pts"}{paired ? " on both" : ""}
    </Label>}
    {groups.map((g, j) => {
      const y = start + j * step, cy = y + height / 2
      const color = colors[g.name]
      return <g key={g.name}>
        <Shape group={g.name} color={color} shape={{ ...point(13, cy), r: 5 }} />
        <Label x={26} y={cy} fill={color} fontWeight="700">{g.name}</Label>
        {(paired ? g.cells : [g]).map((cell, k) => {
          const x = left + k * 202
          const width = range * (late ? cell.exceptions / 50 : cell.success / cell.total)
          const suffix = paired ? "-rate" + k : late ? "-late" : "-overall"
          return <g key={cell.name}>
            {paired && !j && <Label x={x + range / 2} y={47} align="middle" fill={ink} fontSize="16" fontWeight="600">{cell.name}</Label>}
            <path d={`M${x} ${cy}h${range}`} stroke="#d8e4df" strokeWidth="3" />
            {draw(g, marks.project(g.name + suffix, rect(x, y, width, height)))}
            <g pointerEvents="none">
              {Array.from({ length: late ? 6 : 11 }, (_, i) => {
                const offset = i * range / (late ? 5 : 10)
                return <path key={i} d={`M${x + offset} ${cy - 3}v6`} stroke={offset < width ? "#ffffff85" : "#90a7a8"} />
              })}
              <rect x={x + width - 62} y={y + 1} width="60" height={height - 2} fill={color} />
              <Label x={x + width - 6} y={cy} align="end" fill="white" fontWeight="700" fontSize={compact ? 16 : 18}>
                {late ? cell.exceptions : rate(cell) + "%"}
              </Label>
            </g>
          </g>
        })}
      </g>
    })}
    {!compact && [0, ...(paired ? [1] : [])].map(k => <g key={k}>
      <Label x={left + k * 202} y={start + 117} fill={ink} fontSize="15">0</Label>
      <Label x={left + k * 202 + range} y={start + 117} align="end" fill={ink} fontSize="15">{late ? "50 trips" : "100%"}</Label>
    </g>)}
  </g>
}

function Plot({ views, draw, share }) {
  if (views[0] === "mix-lines") return <Lines draw={draw} share={share} />
  const compact = views.length > 1
  return <svg className="fry-rates" viewBox={`0 0 480 ${compact ? 562 : 215}`} role="group" aria-label="Ferry comparisons">
    {views.map((view, i) => <g key={view} transform={`translate(0 ${[0, 118, 257][i]})`}>
      {i > 0 && <path d="M5 0H475" stroke="#bcd1cf" />}
      {view === "share-stacks" ? <Manifest draw={draw} /> : <RatePanel view={view} draw={draw} compact={compact} />}
    </g>)}
  </svg>
}

const x = value => 58 + value * 3.64
const y = value => 278 - (value - 50) * 4.6

function Lines({ draw, share }) {
  return <svg viewBox="0 0 480 378" role="group" aria-label="On-time rate by share of port trips">
    <Label x={9} y={15} fill={ink} fontWeight="700">On time ↑</Label>
    <Label x={472} y={15} align="end" fill={ink}>Rings · same mix</Label>
    {[50, 60, 70, 80, 90, 100].map(value =>
      <path key={value} d={`M58 ${y(value)}H422`} stroke="#ced8d4" />)}
    <Label x={48} y={y(100)} align="end" fill={ink}>100%</Label>
    <path d={`M${x(share)} 40 V298`} stroke={ink} strokeDasharray="4 5" strokeWidth="2" />
    {groups.map((g, j) => {
      const px = x(port(g)), py = y(rate(g))
      const guide = marks.project(g.name + "-share1", segment(px, py, px, 301), "annotation")
      return <g key={g.name}>
        {draw(g, guide, { thin: true })}
        <Label x={px} y={314} fill={colors[g.name]} align="middle" fontWeight="700">{port(g)}%</Label>
        <Label x={px + (j ? 8 : -8)} y={py + (j ? 30 : -30)} fill={colors[g.name]} align={j ? "start" : "end"} className="fry-direct">
          {g.name} {rate(g)}%
        </Label>
      </g>
    })}
    {groups.map(g => {
      const [lo, hi] = g.cells.map(rate)
      return <g key={g.name}>
        {draw(g, { id: g.name + "-line", shape: segment(x(0), y(lo), x(100), y(hi)), role: "model" },
          { text: g.name + " · " + lo + "% at sea to " + hi + "% in port · fixed route rates" })}
        {[lo, hi].map((r, k) => <g key={k}>
          {draw(g, marks.project(g.name + "-rate" + k, point(x(k*100), y(r))))}
          <Label x={k ? 438 : 42} y={y(r)} align={k ? "start" : "end"} fill={colors[g.name]}>{r}%</Label>
        </g>)}
        {draw(g, marks.project(g.name + "-overall", point(x(port(g)), y(rate(g))), "annotation"))}
      </g>
    })}
    <g pointerEvents="none">
      {groups.map(g => <circle key={g.name} cx={x(share)} cy={y(atMix(g, share))} r="16"
        fill="none" stroke={ink} strokeWidth="2.5" />)}
    </g>
    <path d="M58 300H422" stroke={ink} />
    <Label x={58} y={343} fill={ink} align="middle">All sea</Label>
    <Label x={422} y={343} fill={ink} align="middle">All port</Label>
    <Label x={240} y={357} fill={ink} align="middle" fontWeight="700">Share in port →</Label>
  </svg>
}

export default function FerryChart({ views, selected, pick, share }) {
  const panel = useRef(null)
  const [inspecting, inspect] = useState(null)
  const tip = useRef(null)
  useEffect(() => {
    const plot = panel.current
    const owner = createTooltip(plot, { idPrefix: "ferry-", onDismiss: () => inspect(null), plain: "background:#112f42;color:white;padding:7px 10px;border-radius:5px;font:500 14px/1.4 system-ui;z-index:2;" })
    tip.current = owner
    plot.append(owner.element)
    const observer = new ResizeObserver(() => { owner.hide(); inspect(null) })
    observer.observe(plot)
    return () => { observer.disconnect(); owner.dispose(); tip.current = null }
  }, [])
  const mode = views.join()
  useEffect(() => { tip.current?.hide(); inspect(null) }, [mode, share])
  function draw(g, mark, { text = describe(mark), light, thin } = {}) {
    const chosen = selected === g.name
    const line = mark.shape.kind === "line"
    // A rate and its denominator can have different subjects but share the
    // original trip sets. Follow that membership across all three views.
    const linked = mark.members?.some(id => inspecting?.includes(id))
    function hide() { tip.current?.hide(); inspect(null) }
    function show(event) {
      inspect(mark.members ?? null)
      const el = event.currentTarget
      const box = el.querySelector("[data-ink]").getBoundingClientRect()
      const pointer = event.type.startsWith("pointer")
      const anchor = line ? new DOMRect((pointer ? event.clientX : box.left + box.width/2) - 5,
        (pointer ? event.clientY : box.top + box.height/2) - 5, 10, 10) : box
      tip.current?.show(text, anchor, undefined, el, mark.id)
    }
    function choose() { pick(chosen ? null : g.name) }
    function key(e) {
      if (e.key === "Escape") hide()
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault()
        choose()
      }
    }
    const color = light ? (g.name === "Gull" ? "#9fded3" : "#ffc0a6") : colors[g.name]
    const shape = { group: g.name, shape: mark.shape }
    return <g key={mark.id} data-reading={mark.id} data-role={mark.role} role="button"
      tabIndex={0} aria-pressed={chosen} aria-label={text}
      data-linked={linked || undefined}
      onPointerEnter={show} onPointerLeave={hide}
      onFocus={show} onBlur={hide} onClick={choose} onKeyDown={key}>
      {line && <Shape {...shape} color="transparent" strokeWidth="17" />}
      {(chosen || linked) && <Shape {...shape} color={ink} stroke={ink} strokeWidth={line ? 9 : 6} />}
      <Shape {...shape} data-ink="" color={color} strokeWidth={thin ? 2.5 : line ? 5 : 2}
        strokeDasharray={thin ? "5 4" : undefined} {...(!line && { stroke: paper })} />
    </g>
  }
  return <div className="fry-plot" ref={panel}>
    <Plot views={views} draw={draw} share={share} />
  </div>
}
