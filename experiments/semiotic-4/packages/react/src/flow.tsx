import React, { useEffect, useRef, useState, type ReactNode } from "react"
import { createTooltip, type Tooltip } from "@semiotic-experiment/host-core/core/tooltip.js"

type Node = { id: string; label: string; color: string }
type Flow = { id: string; source: string; target: string; value: number }

export function StackDifference({ x1, x2, y1, y2, children }: {
  x1: number; x2: number; y1: number; y2: number; children?: ReactNode
}) {
  const middle = (x1 + x2) / 2
  return <g data-stack-difference="" textAnchor="middle">
    <path d={`M${x1} ${y1}H${middle}V${y2}H${x2}`} fill="none" stroke="currentColor" strokeDasharray="4 4" />
    <path d={`M${middle - 6} ${y1}h12m-6 0V${y2}m-6 0h12`} fill="none" stroke="currentColor" strokeWidth="2" />
    {children}
  </g>
}

export type StackFlowProps = {
  title: string; className?: string; sources: Node[]; targets: Node[]; links: Flow[]
  headings: [string, string]; selected?: string; onSelect?(id: string): void
  describe(id: string, value: number): string
  compare?: { source: string; target: string; label(delta: number): ReactNode }
  children?: ReactNode; ink?: string; paper?: string
}

function stack(nodes: Node[], links: Flow[], key: "source" | "target", scale: number) {
  let top = 40, cumulative = 0
  const ports = new Map<string, number>()
  const bars = nodes.map(node => {
    const y = top
    let value = 0
    const members = new Set<string>()
    for (const link of links) {
      if (link[key] !== node.id) continue
      ports.set(link.id, y + value * scale)
      value += link.value
      members.add(link.id)
    }
    cumulative += value
    top = 40 + cumulative * scale
    return { ...node, cumulative, y, value, bottom: top, members }
  })
  return { bars, ports }
}

/** Both margins and every port use the same amounts and scale. */
export function StackFlow({ title, className, sources, targets, links, headings, selected, onSelect, describe,
  compare, children, ink = "#242947", paper = "#fffaf0" }: StackFlowProps) {
  const plot = useRef<HTMLDivElement>(null)
  const tip = useRef<Tooltip | null>(null)
  const [over, hover] = useState<string | null>(null)
  const active = over ?? selected
  const clear = () => { tip.current?.hide(); hover(null) }
  useEffect(() => {
    const tooltip = createTooltip(plot.current!, {
      idPrefix: "stack-flow-", onDismiss: clear,
      plain: "background:" + ink + ";color:white;padding:7px 10px;border-radius:5px;font:600 14px/1.4 system-ui;"
    })
    tip.current = tooltip
    plot.current!.appendChild(tooltip.element)
    const observer = new ResizeObserver(clear)
    observer.observe(plot.current!)
    return () => { observer.disconnect(); tooltip.dispose(); tip.current = null }
  }, [ink])
  useEffect(clear, [links, compare])

  const ids = [...sources, ...targets, ...links].map(d => d.id)
  if (new Set(ids).size !== ids.length || links.some(link => !Number.isFinite(link.value) || link.value < 0 ||
    !sources.some(s => s.id === link.source) || !targets.some(t => t.id === link.target)))
    throw TypeError("StackFlow needs distinct IDs, known endpoints and finite nonnegative amounts")
  const total = links.reduce((sum, d) => sum + d.value, 0)
  const scale = total ? 240 / total : 0
  const left = stack(sources, links, "source", scale)
  const right = stack(targets, links, "target", scale)
  const bars = left.bars.concat(right.bars)
  const members = bars.find(d => d.id === active)?.members ?? new Set([active])
  function interactive(id: string, amount: number, keys: Set<string>) {
    const text = describe(id, amount)
    const related = !active || Array.from(keys).some(k => members.has(k))
    function show(e: React.FocusEvent<SVGElement> | React.PointerEvent<SVGElement>) {
      const box = e.currentTarget.getBoundingClientRect()
      tip.current?.show(text, "clientX" in e ?
        { left: e.clientX, top: e.clientY, bottom: e.clientY, width: 0 } : box, undefined, e.currentTarget)
      hover(id)
    }
    function dismiss(e: React.SyntheticEvent<SVGElement>) {
      if (e.currentTarget.hasAttribute("aria-describedby")) clear()
    }
    return {
      "data-mark": id, role: onSelect ? "button" : "img", tabIndex: 0, "aria-label": text, "aria-pressed": onSelect ? selected === id : undefined,
      opacity: related ? 1 : .25, stroke: active === id ? ink : paper, strokeWidth: active === id ? 3 : 1.5,
      onPointerEnter: show, onPointerMove: (e: React.PointerEvent<SVGElement>) => { if (tip.current?.visible) show(e) },
      onFocus: show, onPointerLeave: dismiss, onBlur: dismiss, onClick: () => onSelect?.(id),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect?.(id) }
      }
    }
  }
  const a = left.bars.find(d => d.id === compare?.source)
  const b = right.bars.find(d => d.id === compare?.target)
  if (compare && (!a || !b)) throw TypeError("Unknown stack boundary")
  return <div className={className} ref={plot} style={{ position: "relative" }} data-semiotic-chart="stack-flow">
    <svg viewBox="0 0 500 305" role="group" aria-label={title} color={ink} fill={ink}>
      <g fontSize="16" fontWeight="700" textAnchor="middle">
        <text x="96" y="24">{headings[0]}</text>
        <text x="404" y="24">{headings[1]}</text>
      </g>
      {compare && a && b ? <StackDifference x1={112} x2={388} y1={a.bottom} y2={b.bottom}>
        {compare.label(a.cumulative - b.cumulative)}
      </StackDifference> : links.map(({ id, source, value }) => {
        if (!value) return null
        const y = left.ports.get(id)!, z = right.ports.get(id)!, h = scale * value
        return <path key={id} {...interactive(id, value, new Set([id]))}
          d={`M112 ${y} C256 ${y} 244 ${z} 388 ${z} v${h} C244 ${z+h} 256 ${y+h} 112 ${y+h}Z`}
          fill={sources.find(s => s.id === source)!.color} fillOpacity={active === id ? .95 : .66} />
      })}
      {bars.map(({ id, y, color, value, label, members }, i) => {
        const first = i < sources.length
        const height = scale * value
        return <g key={id}>
          <rect {...interactive(id, value, members)} x={first ? 80 : 388} y={y} width="32" height={height} fill={color} />
          <g textAnchor="middle" transform={`translate(${first ? 40 : 460} ${y + height / 2})`} pointerEvents="none">
            <text y="-6" fontSize="16">{label}</text>
            <text y="19" fontSize="23" fontWeight="700">{value}</text>
          </g>
        </g>
      })}
    </svg>
    {children}
  </div>
}
