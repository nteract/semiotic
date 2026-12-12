import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { best, charts, colors, edges, gap, goals, names, points, scores, tasks } from "./choice.js"

// Keep the solver's two layers and their order. Separate the ports within
// each node so even the weakest link has its own number and hit target.
function port(id, other, layer, opposite, from) {
  const connected = opposite.filter(c => from ? scores[c][id] : scores[id][c])
  return row(layer, id) + (connected.indexOf(other) - (connected.length - 1) / 2) * 21
}
const row = (layer, id) => 61 + layer.indexOf(id) * 81
const paths = {
  line: "M1 21 L8 9 L14 14 L23 3",
  "connected-scatterplot": "M3 20 L15 13 L7 7 L21 3",
  histogram: "M2 21 V15 H8 V5 H15 V10 H22 V21 Z M8 15 V21 M15 10 V21"
}
function Glyph({ chart, x }) {
  return <g transform={`translate(${x} -12)`} fill="none" stroke="currentColor" strokeWidth="2">
    {paths[chart] && <path d={paths[chart]} />}
    {chart.includes("scatter") && [[3, 20], [15, 13], [7, 7], [21, 3]].map(([cx, cy]) =>
      <circle key={cx} cx={cx} cy={cy} r="2.5" fill="currentColor" stroke="none" />
    )}
  </g>
}

export default function ChoiceNetwork({ decision }) {
  const { possibleTasks, bestNow } = decision
  const box = useRef(null)
  const tooltip = useRef(null)
  const tipId = useId()
  const [width, setWidth] = useState(590)
  const [active, setActive] = useState(null)
  const compact = width < 482
  const narrow = width < 385
  const start = narrow ? 77 : compact ? 102 : 132
  const end = width - (narrow ? 95 : compact ? 131 : 177)

  useLayoutEffect(() => {
    let frame
    const resize = new ResizeObserver(([entry]) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        setWidth(Math.max(270, Math.floor(entry.contentRect.width)))
        setActive(null)
      })
    })
    resize.observe(box.current)
    return () => { cancelAnimationFrame(frame); resize.disconnect() }
  }, [])
  useEffect(() => {
    const hide = () => setActive(null)
    const escape = e => { if (e.key === "Escape") hide() }
    window.addEventListener("scroll", hide, true)
    window.addEventListener("keydown", escape)
    window.addEventListener("resize", hide)
    return () => {
      window.removeEventListener("scroll", hide, true)
      window.removeEventListener("keydown", escape)
      window.removeEventListener("resize", hide)
    }
  }, [])
  useLayoutEffect(() => setActive(null), [decision])
  useLayoutEffect(() => {
    if (!active) return
    const tip = tooltip.current
    const { x, above, below } = active
    const left = Math.min(window.innerWidth - tip.offsetWidth - 8, Math.max(8, x - tip.offsetWidth / 2))
    const top = below + tip.offsetHeight > window.innerHeight ? above - tip.offsetHeight : below
    tip.style.left = left + "px"
    tip.style.top = Math.max(5, top) + "px"
  }, [active])

  function inspect(id, label, detail, source, target) {
    function show(e) {
      const rect = e.currentTarget.getBoundingClientRect()
      const keyboard = e.type === "focus"
      setActive({
        id, label, detail, source, target,
        x: keyboard ? rect.left + rect.width / 2 : e.clientX,
        above: rect.top - 7, below: rect.bottom + 7
      })
    }
    const hide = () => setActive(current => current?.id === id ? null : current)
    return {
      "data-mark": id, role: "img", tabIndex: 0, "aria-label": label + ". " + detail,
      "aria-describedby": active?.id === id ? tipId : undefined,
      onPointerEnter: show, onPointerLeave: hide, onFocus: show, onBlur: hide, onClick: show
    }
  }
  function lit(source, target) {
    if (!active) return possibleTasks.includes(source)
    return (!active.source || active.source === source) && (!active.target || active.target === target)
  }

  return <div className="choice-network" ref={box}>
    <svg viewBox={`0 0 ${width} 349`} role="group" aria-label="How four charts serve four goals">
      <text x="4" y="14" className="choice-column">GOALS</text>
      <text x={end + 6} y="14" className="choice-column">CHARTS</text>
      {edges.map(({ source, target, score }) => {
        const a = port(source, target, tasks, charts, true)
        const b = port(target, source, charts, tasks, false)
        const distance = (end - start) * 0.5
        const d = `M ${start} ${a} C ${start + distance} ${a}, ${end - distance} ${b}, ${end} ${b}`
        const key = source + "/" + target
        const info = score + " of 5 · " + (gap(target, source) ? points(gap(target, source)) + " behind the leader." : "Best for this goal.")
        return <g key={key} opacity={lit(source, target) ? 1 : 0.18}
          {...inspect(key, names[source] + " → " + names[target], info, source, target)}>
          <path d={d} stroke="#201f33" fill="none" strokeWidth={score * 2.2 + 4} />
          <path d={d} stroke={colors[source]} fill="none" strokeWidth={score * 2.2} />
          <path d={d} stroke="transparent" fill="none" strokeWidth="18" />
          <circle cx={start + 6} cy={a} r="9.5" fill={colors[source]} />
          <text x={start + 6} y={a + 4} fontSize="11.5" textAnchor="middle" fontWeight="760" fill="#181925">{score}</text>
        </g>
      })}
      {tasks.map(task => {
        const y = row(tasks, task)
        const lines = narrow ? {
          correlation: ["Relation", "to heat"], "outlier-detection": ["Unusual", "days"]
        }[task] ?? [task === "distribution" ? "Ranges" : names[task]] :
          compact && task === "outlier-detection" ? ["Unusual", "days"] : [names[task]]
        const winner = charts.find(c => scores[c][task] === best(task))
        const live = possibleTasks.includes(task)
        return <g key={task} transform={`translate(0 ${y})`} opacity={live || active?.source === task ? 1 : 0.46}
          {...inspect(task, goals[task], (live ? "" : "Ruled out. ") + names[winner] + " leads with " + points(best(task)) + ".", task)}>
          <rect width={start - 6} y="-32" height="64" fill="transparent" />
          <rect x="3" width="4" rx="2" height="38" y="-19" fill={colors[task]} />
          {lines.map((s, i) => <text key={s} x={narrow ? 11 : 14}
            fontSize={narrow ? 12 : compact ? 13 : 14} y={5 + (i - (lines.length - 1) / 2) * 15}
            fill="#fff" fontWeight="600" textDecoration={live ? "none" : "line-through"}>{s}</text>)}
        </g>
      })}
      {charts.map(chart => {
        const y = row(charts, chart)
        const current = bestNow === chart
        const worst = Math.max(...possibleTasks.map(t => gap(chart, t)))
        const lines = chart === "connected-scatterplot" || (narrow && chart === "line")
          ? names[chart].split(" ") : [names[chart]]
        return <g key={chart} transform={`translate(${end} ${y})`}
          color={current ? "#201f33" : "#fbfaff"}
          {...inspect(chart, names[chart], (current ? "Recommended. " : "") + "Worst remaining gap · " + points(worst) + ".", undefined, chart)}>
          <rect x="0" y="-31" width={width - end - 3} height="62" rx="10"
            fill={current ? "#fff" : "#323147"} stroke={current ? "#fff" : "#696881"} />
          {!narrow && <Glyph chart={chart} x={compact ? 7 : 14} />}
          {lines.map((s, i) => <text key={s} x={narrow ? 7 : compact ? 36 : 50}
            fontSize={narrow ? 12 : compact ? 12.5 : 14} fontWeight="600" fill="currentColor"
            y={5 + (i - (lines.length - 1) / 2) * 16}>{s}</text>)}
        </g>
      })}
    </svg>
    {active && createPortal(<div className="choice-tip" ref={tooltip} id={tipId} role="tooltip">
      <strong>{active.label}</strong>{active.detail}
    </div>, document.body)}
  </div>
}
