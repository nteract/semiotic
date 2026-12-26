import React, { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { createTooltip, type Tooltip } from "@semiotic-experiment/host-core/core/tooltip.js"
import { columnChart, columnSeries, type SummaryKind } from "@semiotic-experiment/host-core/core/column-chart.js"

export type DataColumn<Row> = {
  label: string
  value(row: Row): string | number | null
  render?(row: Row): ReactNode
  summary?: SummaryKind | false
  sortable?: boolean
}

export type DataTableProps<Row> = {
  caption: string
  data: readonly Row[]
  rowKey(row: Row): string | number
  columns: readonly DataColumn<Row>[]
  className?: string
  style?: CSSProperties & Partial<Record<`--semiotic-table-${"text" | "background" | "accent"}`, string>>
  disclosure?: string
  tooltip?(row: Row): string
  selection?: {
    label(row: Row): string
    pressed(row: Row): boolean | "mixed"
    activate(row: Row): void
  }
}

function Summary<Row>({ column, data }: { column: DataColumn<Row>, data: readonly Row[] }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    columnChart(host.current!, column.label, column.summary === false ? undefined :
      columnSeries(data.map(row => column.value(row)), column.summary))
  }, [column, data])
  return <div ref={host} />
}

export function DataTable<Row>({ caption, data, rowKey, columns, className, style, disclosure, tooltip, selection }: DataTableProps<Row>) {
  const [sort, setSort] = useState<{ label: string, direction: 1 | -1 }>()
  const panel = useRef<HTMLDivElement>(null)
  const tip = useRef<Tooltip | null>(null)
  const interactive = !!tooltip
  useEffect(() => {
    const plot = panel.current
    if (!plot || !interactive) return
    const owner = createTooltip(plot, { idPrefix: "table-", plain: "background:Canvas;color:CanvasText;padding:6px 10px;border:1px solid;border-radius:4px;font:14px/1.4 system-ui;z-index:2;" })
    tip.current = owner
    plot.append(owner.element)
    const observer = new ResizeObserver(owner.hide)
    observer.observe(plot)
    return () => { observer.disconnect(); owner.dispose(); tip.current = null }
  }, [interactive, !!disclosure])
  useEffect(() => { tip.current?.hide() }, [data, sort])
  const selected = columns.find(c => c.label === sort?.label && c.sortable !== false)
  const rows = selected && sort ? [...data].sort((a, b) => {
    const x = selected.value(a), y = selected.value(b)
    if (x === null || y === null) return Number(x === null) - Number(y === null)
    return sort.direction * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)))
  }) : data
  const table = <table className={className} data-semiotic-table="data" style={{
    color: "var(--semiotic-table-text,inherit)", background: "var(--semiotic-table-background,transparent)", ...style
  }}>
    <caption>{caption}</caption>
    <thead><tr>{columns.map(c => {
      const direction = c === selected ? sort?.direction : undefined
      return <th key={c.label} scope="col" aria-sort={direction ? direction === 1 ? "ascending" : "descending" : undefined}>
        {c.sortable === false ? c.label : <button type="button" data-sort={c.label}
          style={{ color: "inherit", font: "inherit", background: "transparent", border: 0, cursor: "pointer", padding: 0 }}
          onClick={() => setSort(direction === -1 ? undefined : { label: c.label, direction: direction ? -1 : 1 })}>
          {c.label} <span aria-hidden="true">{direction ? direction === 1 ? "↑" : "↓" : "↕"}</span>
        </button>}
        {c.summary !== false && <Summary column={c} data={data} />}
      </th>
    })}</tr></thead>
    <tbody>{rows.map(row => {
      const pressed = selection?.pressed(row)
      function inspect(e: React.SyntheticEvent<HTMLTableRowElement>) {
        const tr = e.currentTarget
        if (tooltip) tip.current?.show(tooltip(row), tr.getBoundingClientRect(), undefined, tr.querySelector("button") ?? tr)
      }
      function dismiss(e: React.SyntheticEvent<HTMLTableRowElement>) {
        if (e.currentTarget.hasAttribute("aria-describedby") || e.currentTarget.querySelector("button[aria-describedby]")) tip.current?.hide()
      }
      return <tr key={rowKey(row)} data-selected={pressed || undefined}
        onPointerEnter={inspect} onPointerLeave={dismiss}
        onFocus={inspect} onBlur={dismiss}>
        {columns.map((c, i) => {
          const Cell = i ? "td" : "th"
          const content = c.render ? c.render(row) : c.value(row)
          return <Cell key={c.label} scope={i ? undefined : "row"}>
            {i === 0 && selection ? <button type="button" aria-label={selection.label(row)} aria-pressed={pressed}
              onClick={() => selection.activate(row)}>{content}</button> : content}
          </Cell>
        })}
      </tr>
    })}</tbody>
  </table>
  const content = tooltip ? <div ref={panel} style={{ position: "relative" }}>{table}</div> : table
  return disclosure ? <details data-semiotic-disclosure="" style={style}>
    <summary style={{ color: "var(--semiotic-table-text,inherit)", background: "var(--semiotic-table-background,transparent)" }}>{disclosure}</summary>
    {content}
  </details> : content
}

export function TableBar({ value, max, label = value }: { value: number, max: number, label?: ReactNode }) {
  const fraction = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  return <span data-table-bar="" style={{ display: "flex", alignItems: "center", gap: ".5em", fontVariantNumeric: "tabular-nums" }}>
    <svg aria-hidden="true" viewBox="0 0 100 12" preserveAspectRatio="none" style={{ minWidth: 36, width: "100%", height: "1em" }}>
      <rect data-bar="" width={fraction * 100} height={12} fill="var(--semiotic-table-accent,currentColor)" />
    </svg>{label}
  </span>
}

export function Membership({ sets, members }: { sets: readonly string[], members: readonly string[] }) {
  const indices = sets.flatMap((s, i) => members.includes(s) ? [i] : [])
  const center = (i: number) => i * 36 + 18
  return <svg role="img" aria-label={members.join(", ") || "None"} viewBox={"0 0 " + sets.length * 36 + " 24"}
    style={{ width: "100%", display: "block" }}>
    {indices.length > 1 && <line x1={center(indices[0])} x2={center(indices.at(-1)!)} y1="12" y2="12" stroke="currentColor" strokeWidth={2} />}
    {sets.map((s, i) => <circle key={s} cx={center(i)} cy={12} r={5} stroke="currentColor"
      fill={members.includes(s) ? "currentColor" : "var(--semiotic-table-background,Canvas)"} />)}
  </svg>
}
