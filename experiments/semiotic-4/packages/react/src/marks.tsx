import React, { createContext, useContext, useEffect, useRef, useState, type ReactNode, type SVGProps } from "react"
import { createTooltip, type Tooltip } from "@semiotic-experiment/host-core/core/tooltip.js"

type Reading = { id: string; role?: string; members?: readonly (string | number)[] }
type Inspection = {
  active: Reading | null
  hide(): void
  show(mark: Reading, text: string, element: SVGGElement, pointer?: { x: number, y: number }): void
}
const Context = createContext<Inspection | null>(null)

export function MarkChart({ className, title, width, height, mode, children, tooltipColor = "#112f42" }: {
  className?: string; title: string; width: number; height: number; mode?: string
  children: ReactNode; tooltipColor?: string
}) {
  const panel = useRef<HTMLDivElement>(null)
  const [active, inspect] = useState<Reading | null>(null)
  const tip = useRef<Tooltip | null>(null)
  function hide() { tip.current?.hide(); inspect(null) }
  useEffect(() => {
    const plot = panel.current!
    const owner = createTooltip(plot, { idPrefix: "mark-", onDismiss: hide,
      plain: "background:" + tooltipColor + ";color:white;padding:7px 10px;border-radius:5px;font:500 14px/1.4 system-ui;z-index:2;" })
    tip.current = owner
    plot.append(owner.element)
    const observer = new ResizeObserver(hide)
    observer.observe(plot)
    return () => { observer.disconnect(); owner.dispose(); tip.current = null }
  }, [tooltipColor])
  useEffect(hide, [mode])
  const show: Inspection["show"] = (mark, text, element, pointer) => {
    inspect(mark)
    const box = (element.querySelector("[data-ink]") ?? element).getBoundingClientRect()
    tip.current?.show(text, pointer ? { left: pointer.x - 5, top: pointer.y - 5, bottom: pointer.y + 5, width: 10 } : box,
      undefined, element, mark.id)
  }
  return <div className={className} ref={panel} style={{ position: "relative" }} data-semiotic-chart="marks">
    <Context.Provider value={{ active, hide, show }}>
      <svg data-mode={mode} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={title}>{children}</svg>
    </Context.Provider>
  </div>
}

export function Mark({ mark, text, name = text, selected, onSelect, children, pointerAnchor }: {
  mark: Reading; text: string; name?: string; selected?: boolean; onSelect?(): void; pointerAnchor?: boolean
  children: ReactNode | ((linked: boolean) => ReactNode)
}) {
  const inspection = useContext(Context)
  if (!inspection) throw Error("Mark needs a MarkChart")
  const { active, hide, show } = inspection
  const linked = !!mark.members?.some(id => active?.members?.includes(id))
  // Scrolling to a keyboard target can deliver the previous mark's
  // pointerleave after the new mark has already claimed the tooltip.
  const dismiss = (event: React.SyntheticEvent<SVGGElement>) => {
    if (event.currentTarget.hasAttribute("aria-describedby")) hide()
  }
  return <g data-reading={mark.id} data-role={mark.role} data-linked={linked || undefined}
    role={onSelect ? "button" : "img"} tabIndex={0} aria-label={name} aria-pressed={onSelect ? selected : undefined}
    onPointerEnter={e => show(mark, text, e.currentTarget, pointerAnchor ? { x: e.clientX, y: e.clientY } : undefined)}
    onPointerLeave={dismiss} onFocus={e => show(mark, text, e.currentTarget)} onBlur={dismiss}
    onClick={e => { onSelect?.(); show(mark, text, e.currentTarget) }}
    onKeyDown={e => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault()
        onSelect?.()
        show(mark, text, e.currentTarget)
        return
      }
      if (!["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(e.key)) return
      e.preventDefault()
      const direction = ["ArrowUp", "ArrowLeft"].includes(e.key) ? -1 : 1
      const all = Array.from(e.currentTarget.ownerSVGElement!.querySelectorAll<SVGGElement>("[data-reading]"))
      all[(all.indexOf(e.currentTarget) + direction + all.length) % all.length].focus()
    }}>
    {typeof children === "function" ? children(linked) : children}
  </g>
}

export function MarkLabel({ align = "start", ...props }: SVGProps<SVGTextElement> & { align?: SVGProps<SVGTextElement>["textAnchor"] }) {
  return <text textAnchor={align} dominantBaseline="central" {...props} />
}

type Shape = { kind: "line"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "rect"; x: number; y: number; width: number; height: number }
  | { kind: "circle"; cx: number; cy: number; r: number }

export function MarkShape({ shape, diamond, color, ...rest }: Omit<SVGProps<SVGElement>, "ref"> & {
  shape: Shape; diamond?: boolean; color: string
}) {
  if (shape.kind === "circle" && diamond) {
    const { cx, cy, r } = shape
    return <rect x={cx-r} y={cy-r} width={r*2} height={r*2} transform={`rotate(45 ${cx} ${cy})`} fill={color} {...rest} />
  }
  const { kind, ...dimensions } = shape
  return React.createElement(kind, { ...dimensions, [kind === "line" ? "stroke" : "fill"]: color, ...rest })
}

type Unit = { path: string; width: number; height: number; strokeWidth?: number }
function Icon({ icon, filled, ...props }: { icon: Unit; filled: boolean } & SVGProps<SVGPathElement>) {
  return <path d={icon.path} stroke="currentColor" strokeWidth={icon.strokeWidth ?? 1} fill={filled ? "currentColor" : "none"} {...props} />
}

/** Each unit occupies the same slot. Quantities change the count, never the area. */
export function IconGrid({ icon, total, filled = total, columns, x = 0, y = 0, color, states }: {
  icon: Unit; total: number; filled?: number; columns: number; x?: number; y?: number; color?: string
  states?: [string, string]
}) {
  if (![total, filled, columns].every(Number.isSafeInteger) || filled < 0 || filled > total || columns < 1)
    throw RangeError("Expected whole icons, a positive column count and a filled count within the total")
  return <g pointerEvents="none" aria-hidden="true" color={color} transform={`translate(${x} ${y})`}>
    {Array.from({ length: total }, (_, i) => <Icon key={i} icon={icon} filled={i < filled}
      data-unit={states?.[i < filled ? 0 : 1] ?? (i < filled ? "filled" : "empty")}
      transform={`translate(${(i % columns) * icon.width} ${Math.floor(i / columns) * icon.height})`} />)}
  </g>
}

export function IconKey({ icon, x, y, label, filled = true }: {
  icon: Unit; x: number; y: number; label: string; filled?: boolean
}) {
  return <g transform={`translate(${x} ${y})`} data-icon-key="">
    <Icon icon={icon} filled={filled} />
    <MarkLabel x={icon.width + 5} y={icon.height / 2} fill="currentColor">{label}</MarkLabel>
  </g>
}
