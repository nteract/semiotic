import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createTooltip, type Tooltip } from "@semiotic-experiment/host-core/core/tooltip.js"

type Node = {
  id: string; label: string; detail: string; lines?: string[]; compact?: string[]; narrow?: string[]
}
type Edge = { source: string; target: string; score: number; label: string; detail: string }
export type BipartiteProps = {
  title: string; headings: [string, string]; className?: string; tooltipClass?: string
  sources: (Node & { color: string; excluded?: boolean })[]
  targets: (Node & { icon?: ReactNode })[]
  edges: Edge[]; selected?: string; onPreview?(id: string | null): void
}
type Active = { id: string; source?: string; target?: string }

function lines(node: Node, width: number) {
  return (width < 385 && node.narrow) || (width < 482 && node.compact) || node.lines || [node.label]
}

/** Retain the supplied layer order. Each link gets its own numbered port. */
export function Bipartite({ sources, targets, edges, title, headings, className, tooltipClass, selected, onPreview }: BipartiteProps) {
  const box = useRef<HTMLDivElement>(null)
  const tooltip = useRef<Tooltip | null>(null)
  const [width, setWidth] = useState(590)
  const [active, setActive] = useState<Active | null>(null)
  const compact = width < 482, narrow = width < 385
  const start = narrow ? 77 : compact ? 102 : 132
  const end = width - (narrow ? 95 : compact ? 131 : 177)
  const preview = active && !active.source ? active.target : null
  useEffect(() => { onPreview?.(preview ?? null) }, [preview, onPreview])
  useLayoutEffect(() => {
    const plot = box.current!
    const hide = () => { tooltip.current?.hide(); setActive(null) }
    const owner = createTooltip(plot, { idPrefix: "bipartite-", plain: "background:white;color:#201f33;padding:8px;z-index:2;", onDismiss: hide })
    owner.element.className = tooltipClass ?? ""
    tooltip.current = owner
    plot.append(owner.element)
    const resize = new ResizeObserver(([entry]) => {
      setWidth(Math.max(270, Math.floor(entry.contentRect.width)))
      hide()
    })
    resize.observe(plot)
    const scrolled = () => {
      const focused = plot.ownerDocument.activeElement
      if (focused && plot.contains(focused) && focused.hasAttribute("aria-describedby")) {
        owner.reposition(focused.getBoundingClientRect())
      } else hide()
    }
    window.addEventListener("scroll", scrolled, true)
    window.addEventListener("resize", hide)
    return () => {
      window.removeEventListener("scroll", scrolled, true)
      window.removeEventListener("resize", hide)
      resize.disconnect()
      owner.dispose()
      tooltip.current = null
    }
  }, [tooltipClass, selected])

  function inspect(id: string, node: Node | Edge, source?: string, target?: string) {
    const text = node.label + ". " + node.detail
    function show(e: React.SyntheticEvent<SVGGElement>) {
      setActive({ id, source, target })
      const element = e.currentTarget
      tooltip.current?.show(text, element.getBoundingClientRect(), undefined, element, id)
    }
    function hide(event: React.SyntheticEvent<SVGGElement>) {
      if (!event.currentTarget.hasAttribute("aria-describedby")) return
      tooltip.current?.hide()
      setActive(null)
    }
    return { "data-mark": id, role: "img", tabIndex: 0, "aria-label": text,
      onPointerEnter: show, onPointerLeave: hide, onFocus: show, onBlur: hide, onClick: show }
  }

  const bySource = new Map(sources.map(node => [node.id, node]))
  const count = Math.max(sources.length, targets.length, 1)
  const degrees = new Map<string, number>()
  for (const edge of edges) {
    if (!Number.isFinite(edge.score) || edge.score <= 0) throw RangeError("Expected positive finite link scores")
    for (const key of ["source/" + edge.source, "target/" + edge.target]) degrees.set(key, (degrees.get(key) ?? 0) + 1)
  }
  const size = Math.max(76, 12 + 21 * Math.max(0, ...degrees.values()))
  const height = count * size + 25
  function row(layer: Node[], index: number) {
    return 20 + (index + .5) * count * size / layer.length
  }
  function port(layer: Node[], opposite: Node[], id: string, other: string, from: boolean) {
    const index = layer.findIndex(node => node.id === id)
    const links = opposite.filter(node => edges.some(e => from ? e.source === id && e.target === node.id : e.target === id && e.source === node.id))
    const at = links.findIndex(node => node.id === other)
    if (index < 0 || at < 0) throw TypeError("Unknown bipartite endpoint")
    return row(layer, index) + (at - (links.length - 1) / 2) * 21
  }
  const maximum = edges.reduce((n, edge) => Math.max(n, edge.score), 1)
  return <div className={className} ref={box} data-semiotic-chart="bipartite" style={{ position: "relative" }}>
    <svg viewBox={`0 0 ${width} ${height}`} role="group" aria-label={title} style={{ display: "block", width: "100%", background: "#201f33" }}>
      {headings.map((text, i) => <text key={i} x={i ? end + 6 : 4} y={14} fontSize={11} fontWeight={650} letterSpacing="0.14em" fill="#c7c3da">{text}</text>)}
      {edges.map(edge => {
        const { source, target, score } = edge
        const a = port(sources, targets, source, target, true)
        const b = port(targets, sources, target, source, false)
        const mid = (end + start) / 2
        const d = `M ${start} ${a} C ${mid} ${a}, ${mid} ${b}, ${end} ${b}`
        const key = source + "/" + target
        const node = bySource.get(source)!
        const lit = !active ? !node.excluded : (!active.source || active.source === source) && (!active.target || active.target === target)
        return <g key={key} opacity={lit ? 1 : 0.18} {...inspect(key, edge, source, target)}>
          <path d={d} stroke="#201f33" fill="none" strokeWidth={score / maximum * 11 + 4} />
          <path d={d} stroke={node.color} fill="none" strokeWidth={score / maximum * 11} />
          <path d={d} stroke="transparent" fill="none" strokeWidth="18" />
          <circle cx={start + 6} cy={a} r="9.5" fill={node.color} />
          <text x={start + 6} y={a + 4} fontSize="11.5" textAnchor="middle" fontWeight="760" fill="#181925">{score}</text>
        </g>
      })}
      {sources.map((node, index) => {
        const labels = lines(node, width)
        return <g key={node.id} transform={`translate(0 ${row(sources, index)})`} opacity={!node.excluded || active?.source === node.id ? 1 : .46}
          {...inspect(node.id, node, node.id)}>
          <rect width={start - 6} y="-32" height="64" fill="transparent" />
          <rect x="3" width="4" rx="2" height="38" y="-19" fill={node.color} />
          {labels.map((s, i) => <text key={s} x={narrow ? 11 : 14}
            fontSize={narrow ? 12 : compact ? 13 : 14} y={5 + (i - (labels.length - 1) / 2) * 15}
            fill="#fff" fontWeight="600" textDecoration={node.excluded ? "line-through" : "none"}>{s}</text>)}
        </g>
      })}
      {targets.map((node, index) => {
        const current = selected === node.id
        const override = preview === node.id && !current
        const labels = lines(node, width)
        return <g key={node.id} transform={`translate(${end} ${row(targets, index)})`}
          color={current || override ? "#201f33" : "#fbfaff"} data-preview={override || undefined}
          {...inspect(node.id, node, undefined, node.id)}>
          <rect x="0" y="-31" width={width - end - 3} height="62" rx="10"
            fill={override ? "#83e1cf" : current ? "#fff" : "#323147"} stroke={current || override ? "#fff" : "#696881"}
            strokeDasharray={override ? "5 3" : undefined} strokeWidth={override ? 3 : 1} />
          {!narrow && <g transform={`translate(${compact ? 7 : 14} -12)`}>{node.icon}</g>}
          {labels.map((s, i) => <text key={s} x={narrow || !node.icon ? 7 : compact ? 36 : 50}
            fontSize={narrow ? 12 : compact ? 12.5 : 14} fontWeight="600" fill="currentColor"
            y={5 + (i - (labels.length - 1) / 2) * 16}>{s}</text>)}
        </g>
      })}
    </svg>
  </div>
}
