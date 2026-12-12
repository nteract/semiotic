import React, { useEffect, useRef, useState } from "react"
import { createTooltip } from "../../../../experiments/semiotic-4/packages/static-host/dist/core/tooltip.js"
import { labels, routes, stacks } from "../../../../experiments/semiotic-4/examples/book-returns.mjs"

const hill = "#10736c"
const river = "#be562b"
const top = 40
const unit = 2.4
const ink = "#242947"

// Lay the same four cells against two differently ordered edges.
function edge(order, value) {
  let y = top
  return Object.fromEntries(order.map(id => {
    const start = y
    y += unit * value(id)
    return [id, start]
  }))
}
function ribbon(y, z, h) {
  return `M112 ${y} C256 ${y} 244 ${z} 388 ${z} v${h} C244 ${z+h} 256 ${y+h} 112 ${y+h}Z`
}

export default function BookFlow({ marks, flows, selected, select, note }) {
  const plot = useRef(null)
  const tip = useRef(null)
  const [over, hover] = useState(null)
  const active = over || selected
  const value = id => marks.get(id).value
  const start = edge(routes, value)
  const end = edge(["hh", "rh", "hr", "rr"], value)
  const left = top + unit * value("outH")
  const right = top + unit * value("inH")
  const clear = () => { tip.current?.hide(); hover(null) }
  useEffect(() => {
    const tooltip = createTooltip(plot.current, {
      idPrefix: "book-flow-", onDismiss: () => hover(null),
      plain: "background:#242947;color:white;padding:7px 10px;border-radius:5px;font:600 14px/1.4 system-ui;"
    })
    tip.current = tooltip
    plot.current.appendChild(tooltip.element)
    const observer = new ResizeObserver(clear)
    observer.observe(plot.current)
    return () => { observer.disconnect(); tooltip.dispose(); tip.current = null }
  }, [])
  useEffect(() => { clear() }, [marks, flows, note])

  function interactive(id) {
    const amount = value(id)
    const text = labels[id] + " · " + amount + (amount === 1 ? " book" : " books")
    const related = !active || marks.get(id).members.some(k => marks.get(active).members.includes(k))
    function show(e) {
      const box = e.currentTarget.getBoundingClientRect()
      tip.current?.show(text, e.type === "focus" ? box :
        { left: e.clientX, top: e.clientY, bottom: e.clientY, width: 0 }, undefined, e.currentTarget)
      hover(id)
    }
    return {
      "data-mark": id, role: "button", tabIndex: 0, "aria-label": text, "aria-pressed": selected === id,
      opacity: related ? 1 : .25,
      stroke: active === id ? ink : "#fffaf0", strokeWidth: active === id ? 3 : 1.5,
      onPointerEnter: show, onPointerMove: e => { if (tip.current?.visible) show(e) },
      onFocus: show, onPointerLeave: clear, onBlur: clear,
      onClick: () => select(id),
      onKeyDown: e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(id) }
      }
    }
  }
  return <div className="stk-plot" ref={plot}>
    <svg viewBox="0 0 500 305" role="group" aria-label={flows ? "Book routes by borrowing and return branch" : "Books borrowed and returned by branch"}>
      <g fontSize="16" fontWeight="700" fill={ink} textAnchor="middle">
        <text x="96" y="24">Borrowed</text>
        <text x="404" y="24">Returned</text>
      </g>
      {flows ? routes.map(id => value(id) > 0 && <path key={id} {...interactive(id)}
        d={ribbon(start[id], end[id], unit * value(id))}
        fill={id[0] === "h" ? hill : river} fillOpacity={active === id ? .95 : .66} />)
        : <g fill={ink} textAnchor="middle">
          <path d={`M112 ${left}H250V${right}H388`} fill="none" stroke={ink} strokeDasharray="4 4" />
          <path d={`M244 ${left}h12m-6 0V${right}m-6 0h12`} fill="none" stroke={ink} strokeWidth="2" />
          <text x="250" y="95" fontSize="38" fontFamily="Georgia, serif">{value("net")}</text>
          <text x="250" y="119" fontSize="16">short at Hill</text>
          <text x="250" y="222" fontSize="19" fontWeight="700">How many books</text>
          <text x="250" y="245" fontSize="19" fontWeight="700">changed branches?</text>
        </g>}
      {stacks.map((id, i) => {
        const y = i % 2 ? i === 1 ? left : right : top
        const color = i % 2 ? river : hill
        const height = unit * value(id)
        return <g key={id}>
          <rect {...interactive(id)} x={i < 2 ? 80 : 388} y={y} width="32" height={height} fill={color} />
          <g fill={ink} textAnchor="middle" transform={`translate(${i < 2 ? 40 : 460} ${y + height / 2})`} pointerEvents="none">
            <text y="-6" fontSize="16">{i % 2 ? "River" : "Hill"}</text>
            <text y="19" fontSize="23" fontWeight="700">{value(id)}</text>
          </g>
        </g>
      })}
    </svg>
    {note && <div className="stk-stamp">Recorded · {labels[note]} <strong>{value(note)}</strong></div>}
  </div>
}
