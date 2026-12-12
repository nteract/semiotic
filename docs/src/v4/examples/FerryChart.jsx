import React, { useEffect, useRef } from "react"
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

function Plot({ views, draw, share }) {
  if (views[0] === "mix-lines") return <Lines draw={draw} share={share} />
  const compact = views.length > 1
  const height = compact ? 415 : 230
  return <svg viewBox={`0 0 480 ${height}`} role="group" aria-label="Ferry comparisons">
    {views.map((view, i) => <g key={view} transform={`translate(0 ${compact ? i * 132 + (i === 2 ? 22 : 0) : 14})`}>
      {i > 0 && <path d="M5 0H475" stroke="#c6d6d4" />}
      <Label x={8} y={21} fontWeight="700" fill={ink}>
        {compact && i + 1 + ". "}
        {{ "overall-bars": "On time overall", "paired-bars": "On time by route",
          "exception-bars": "Late arrivals", "share-stacks": "Share of each line’s trips" }[view]}
      </Label>
      {groups.map((g, j) => {
        const y = (compact ? (view === "paired-bars" ? 70 : 48) : 68) + j * (compact ? 36 : 66)
        const h = compact ? 26 : 41
        const color = colors[g.name]
        const paired = view === "paired-bars"
        const shares = view === "share-stacks"
        const late = view === "exception-bars"
        const left = 84
        const range = 382
        const x = left + range * g.cells[0].total / g.total
        function bar(suffix, x, width, value, label) {
          const shape = rect(x, y, width * value, h)
          return <g key={suffix}>
            <rect x={x} y={y} width={width} height={h} fill="#e9eeea" />
            {draw(g, marks.project(g.name + suffix, shape))}
            <Label x={x+shape.width-6} y={y+h/2} align="end" fill="white" fontWeight="650">{label}</Label>
          </g>
        }
        return <g key={g.name}>
          <Shape group={g.name} color={color} shape={{ ...point(14, y+h/2), r: 5 }} />
          <Label x={27} y={y+h/2} fill={color} fontWeight="700">{g.name}</Label>
          {paired ? g.cells.map((c, k) => {
            const start = left + k * 198
            return <g key={c.name}>
              {!j && <Label x={start+92} y={compact ? 49 : 47} align="middle" fill={ink}>{c.name}</Label>}
              {bar("-rate" + k, start, 184, c.success/c.total, rate(c) + "%")}
            </g>
          }) : shares ? <>
            {g.cells.map((c, k) => {
              const start = k ? x : left
              const width = k ? left + range - x : x - left
              return <g key={c.name}>
                {draw(g, marks.project(g.name + "-share" + k, rect(start, y, width, h)), { light: !k })}
                <Label x={start+width/2} y={y+h/2} align="middle" fill={k ? "white" : ink} fontWeight="650">
                  {width > 115 ? c.name + " " : ""}{percent(c.total, g.total)}%
                </Label>
              </g>
            })}
          </> : late
            ? bar("-late", left, range, g.exceptions/50, g.exceptions + " late")
            : bar("-overall", left, range, g.success/g.total, rate(g) + "%")}
        </g>
      })}
      {view === "share-stacks" && <Label x={463} y={21} align="end" fill={ink}>Sea → Port</Label>}
      {!compact && <>
        <Label x={84} y={197} fill={ink}>0</Label>
        <Label x={466} y={197} align="end" fill={ink}>{view === "exception-bars" ? "50 trips" : "100%"}</Label>
      </>}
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
  const tip = useRef(null)
  useEffect(() => {
    const plot = panel.current
    const owner = createTooltip(plot, { idPrefix: "ferry-", plain: "background:#112f42;color:white;padding:7px 10px;border-radius:5px;font:500 14px/1.4 system-ui;z-index:2;" })
    tip.current = owner
    plot.append(owner.element)
    const observer = new ResizeObserver(owner.hide)
    observer.observe(plot)
    return () => { observer.disconnect(); owner.dispose(); tip.current = null }
  }, [])
  const mode = views.join()
  useEffect(() => { tip.current?.hide() }, [mode, share])
  function draw(g, mark, { text = describe(mark), light, thin } = {}) {
    const chosen = selected === g.name
    const line = mark.shape.kind === "line"
    function show(event) {
      const el = event.currentTarget
      const box = el.querySelector("[data-ink]").getBoundingClientRect()
      const pointer = event.type.startsWith("pointer")
      const anchor = line ? new DOMRect((pointer ? event.clientX : box.left + box.width/2) - 5,
        (pointer ? event.clientY : box.top + box.height/2) - 5, 10, 10) : box
      tip.current?.show(text, anchor, undefined, el, mark.id)
    }
    function choose() { pick(chosen ? null : g.name) }
    function key(e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault()
        choose()
      }
    }
    const color = light ? (g.name === "Gull" ? "#9fded3" : "#ffc0a6") : colors[g.name]
    const shape = { group: g.name, shape: mark.shape }
    return <g key={mark.id} data-reading={mark.id} data-role={mark.role} role="button"
      tabIndex={0} aria-pressed={chosen} aria-label={text}
      onPointerEnter={show} onPointerLeave={() => tip.current?.hide()}
      onFocus={show} onBlur={() => tip.current?.hide()} onClick={choose} onKeyDown={key}>
      {line && <Shape {...shape} color="transparent" strokeWidth="17" />}
      {chosen && <Shape {...shape} color={ink} stroke={ink} strokeWidth={line ? 9 : 6} />}
      <Shape {...shape} data-ink="" color={color} strokeWidth={thin ? 2.5 : line ? 5 : 2}
        strokeDasharray={thin ? "5 4" : undefined} {...(!line && { stroke: paper })} />
    </g>
  }
  return <div className="fry-plot" ref={panel}>
    <Plot views={views} draw={draw} share={share} />
  </div>
}
