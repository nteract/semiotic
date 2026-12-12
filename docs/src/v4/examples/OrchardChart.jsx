import React, { useEffect, useRef } from "react"
import { annotateMark, arrowPath } from "../../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { createTooltip } from "../../../../experiments/semiotic-4/packages/static-host/dist/core/tooltip.js"
import { Fruit } from "../OrchardArt.jsx"
import {
  caption, families, fruitOf, leaves, monday, palette, signed, zero
} from "./orchard.js"

function Label({ x, y, children, align = "start", ...other }) {
  return <text x={x} y={y} textAnchor={align} dominantBaseline="central" {...other}>{children}</text>
}

function Axes({ mode }) {
  if (mode === "nest") return null
  if (mode === "stack" || mode === "arrows") return <>
    {mode === "arrows" && <>
      <path d={`M${zero} 35V389`} stroke="#716953" strokeDasharray="5 5" strokeWidth="2" />
      <Label x={zero} y={16} align="middle" className="orch-small">No change</Label>
    </>}
    {mode === "stack" && <>
      <Label x={516} y={15} align="middle" className="orch-small">vs last week</Label>
      <path d="M515 43V389" stroke="#a59e8b" strokeDasharray="4 5" strokeWidth="1.5" />
    </>}
    {families.map((f, i) => {
      const y = 82 + i * 91
      return <g key={f.id}>
        <Fruit id={f.id} x={43} y={mode === "arrows" ? y : y - 44} size={31} />
        <Label x={64} y={mode === "arrows" ? y : y - 44} fontWeight="650">
          {f.label}{mode === "stack" && " · " + monday.get(f.id).value}
        </Label>
      </g>
    })}
  </>
  return <>
    {[0, 4, 8, 12, 16].map(n => <g key={n}>
      <Label x={143 + n * 24} y={14} align="middle" className="orch-small">{n}</Label>
      <path d={`M${143 + n * 24} 30V391`} stroke="#d8d4c2" strokeDasharray={n ? "3 5" : undefined} />
    </g>)}
    <Label x={543} y={14} className="orch-small">crates</Label>
  </>
}

function Block({ mark, mode, selected }) {
  const { x, y: top, width, height } = mark.shape
  const v = leaves.get(mark.id)
  const color = palette[v.family.id][v.i]
  const inside = mode === "nest" || mode === "stack"
  const y = inside ? top : 0
  const middle = x + width / 2
  const baseline = y + height / 2
  return <g key={inside ? "block" : "bar"} className={inside ? undefined : "orch-bar"}
    style={inside ? undefined : { transform: "translateY(" + top + "px)" }}>
    <rect data-ink="" x={x} y={y} width={width} height={height}
      fill={color} rx={inside ? 0 : 4} stroke={inside ? "#fffcf2" : "none"} strokeWidth="2.5" />
    {inside ? <>
      <Label x={middle} y={baseline - 10} align="middle" className="orch-name"
        fontSize={Math.min(21, (width - 13) / (mark.label.length * 0.59))}>{mark.label}{" "}</Label>
      <Label x={middle} y={baseline + 12} align="middle" className="orch-name">{mark.value}</Label>
    </> : <>
      <Fruit id={v.family.id} x={21} y={baseline} size={29} />
      <Label x={124} y={baseline} align="end">{mark.label}{" "}</Label>
      <Label x={x + width + 11} y={baseline} fontWeight="680">{mark.value}</Label>
    </>}
    {selected && <rect x={x + 3} y={y + 3} width={width - 6} height={height - 6}
      pointerEvents="none" fill="none" stroke="#fff7d0" strokeWidth="4" />}
  </g>
}

function Column({ mark }) {
  const subject = mark.role === "annotation" ? annotateMark(mark, "").shapes[0] : mark.shape
  const line = subject.kind === "line"
  const { x1, x2, y1, y2 } = subject
  const d = line ? `M${x1} ${y1} L${x2} ${y2}` : arrowPath(subject)
  return <>
    <path data-ink="" d={d} fill="none" strokeLinecap="round" strokeLinejoin="round"
      stroke={line ? "#443351" : palette[fruitOf(mark).id][0]} strokeWidth={line ? 2.5 : 5} />
    <path d={d} fill="none" stroke="transparent" strokeWidth={25} strokeLinecap="round" />
    {line
      ? <Label x={x2 + 6} y={y2 - 14} align="end" fontWeight="650">Largest gain</Label>
      : <Label x={x2 + Math.sign(mark.value) * 12} y={y2} fontWeight="690"
          align={mark.value > 0 ? "start" : "end"}>{signed(mark.value)}</Label>}
  </>
}

export default function OrchardChart({ mode, marks, title, selected, pick }) {
  const panel = useRef(null)
  const tip = useRef(null)
  useEffect(() => {
    const plot = panel.current
    const owner = createTooltip(plot, { idPrefix: "fruit-", plain: "background:#212f26;color:white;padding:7px 10px;border-radius:5px;font:500 14px/1.4 system-ui;z-index:2;" })
    tip.current = owner
    plot.append(owner.element)
    const observer = new ResizeObserver(owner.hide)
    observer.observe(plot)
    return () => { observer.disconnect(); owner.dispose(); tip.current = null }
  }, [])
  useEffect(() => { tip.current?.hide() }, [marks, mode])
  function subject(mark) {
    const isGuide = mark.kind === "reference"
    const text = (isGuide ? "Largest gain · " : "") + caption(mark)
    const name = mark.kind === "reading"
      ? mark.label + " " + mark.value + " crates · " + fruitOf(mark).label
      : text
    const key = isGuide ? mark.subjects[0] : mark.id
    function show(event) {
      const group = event.currentTarget
      const box = group.querySelector("[data-ink]").getBoundingClientRect()
      tip.current?.show(text, box, undefined, group, mark.id)
    }
    const choose = e => { pick(key); show(e) }
    function keyboard(e) {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault()
        choose(e)
        return
      }
      const direction = { ArrowUp: -1, ArrowDown: 1, ArrowRight: 1, ArrowLeft: -1 }[e.key]
      if (direction) {
        e.preventDefault()
        const all = [...panel.current.querySelectorAll("[data-reading]")]
        const next = (all.indexOf(e.currentTarget) + direction + all.length) % all.length
        all[next].focus()
      }
    }
    return <g key={mark.id} data-reading={mark.id} data-role={mark.role}
      tabIndex={0} role="button" aria-label={name} aria-pressed={selected === key}
      onPointerEnter={show} onPointerLeave={() => tip.current?.hide()}
      onFocus={show} onBlur={() => tip.current?.hide()} onClick={choose} onKeyDown={keyboard}>
      {mark.kind === "reading" ? <Block mark={mark} mode={mode} selected={selected === key} /> : <Column mark={mark} />}
    </g>
  }

  return <div className="orch-chart" ref={panel}>
    <svg data-mode={mode} viewBox="0 0 600 400" role="group" aria-label={title}>
      <Axes mode={mode} />
      {marks.filter(m => m.kind !== "sum").map(subject)}
      {mode === "nest" && marks.filter(m => m.kind === "sum" && m.id !== "market").map(m => {
        const { x, y, width, height } = m.shape
        return <g key={m.id} pointerEvents="none">
          <rect x={x} y={y} width={width} height={height} stroke="#fffaf0" strokeWidth="7" fill="none" />
          <rect x={x + 7} y={y + 7} width="151" height="30" rx="4" fill="#fffaf0" />
          <Fruit id={m.id} x={x + 23} y={y + 23} size={25} />
          <Label x={x + 38} y={y + 22} fontSize="18" fontWeight="650">{m.label} · {m.value}</Label>
        </g>
      })}
    </svg>
  </div>
}
