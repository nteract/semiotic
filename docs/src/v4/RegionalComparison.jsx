import React, { useLayoutEffect, useRef, useState } from "react"
import { linkCharts, loadStaticRenderer, mountChart } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { ChangeReading } from "./ChangeReading.jsx"
import { colors, money, regionalReadings } from "./regionalOrders.js"
import { readRegionalEvidence } from "./regionalEvidence.js"

const identity = id => id ? { scope: "regions", id } : null

// The charts own their roving focus, tables and tooltips. Only publish user
// selections. A mark disappearing during an update must not clear the pin.
function mountComparison(bars, trend, legend, links, first, details, onChange, onError, resume) {
  let linked
  let connecting
  let style = {}
  let order = null
  let active = true
  let updating = true
  let syncing = false
  let data = first
  const region = id => data.days.get(id)?.series ?? id
  function options() {
    let selected = null
    let hovered = null
    return {
      renderer: "svg", animation: false,
      tooltip: ({ id, text }) => data.tips.get(id) ?? text,
      onChange(state) {
        const next = state.selected?.id ?? null
        const preview = state.hovered?.id ?? null
        const patch = {}
        if (next !== selected) patch.pin = identity(region(next))
        if (preview !== hovered) patch.hover = identity(region(preview))
        selected = next
        hovered = preview
        if (active && !updating && !syncing) links.update(patch)
      },
    }
  }
  const fit = request => ({ ...request, fitWidth: true })
  const bar = mountChart(bars, fit(data.bar), options())
  const line = mountChart(trend, fit(data.line), options())
  function paintPin() {
    const id = links.snapshot()?.id
    linked?.pin(id ? { view: "Regions", id } : order ? { view: "Orders", id: order } : null)
  }
  function sync(pin) {
    if (updating) return
    syncing = true
    try {
      const id = pin?.id
      const selected = data.days.get(line.state().selected?.id)
      const day = selected && selected.series === id ? selected
        : data.line.rows.filter(row => row.series === id).sort((a, b) => b.x - a.x)[0]
      bar.select(day ? id : null)
      line.select(day?.id ?? null)
      paintPin()
    } finally {
      syncing = false
    }
  }
  const stop = links.subscribe(sync)
  function suspend() {
    updating = true
    linked?.suspend()
  }
  return {
    suspend,
    reading() { return linked?.reading() },
    clearLocks() { linked?.clearLegends() },
    checkpoint() { return linked.checkpoint() },
    previewOrder(id) { linked?.preview(id ? { view: "Orders", id } : null) },
    traceOrder(value) {
      order = value
      paintPin()
    },
    setStyles(next) {
      style = next
      linked?.setStyles(next)
    },
    async present(next, view) {
      // Escape or pointer motion can dismiss a preview while the mark still
      // owns focus. The same reading can also have focus in its data table.
      const element = bars.ownerDocument.activeElement
      const chart = bars.contains(element) ? bar : trend.contains(element) ? line : null
      const surface = chart?.highlightSurface()
      const focused = surface?.markId(element) ?? surface?.tableFocus?.read(element)
      const lost = focused && !next.tips.has(focused) ? data.tips.get(focused)?.split("\n")[0] : null
      suspend()
      data = next
      await Promise.all([bar.update(fit(next.bar)), line.update(fit(next.line))])
      if (!active || data !== next) return
      if (!connecting) {
        connecting = linkCharts("orders", {
          Regions: { chart: bar,
            legend: { container: legend, title: "Regional totals", series: row => row.id,
              entries: Object.entries(colors).map(([label, fill]) => ({ label, fill })) } },
          Days: { chart: line, members: row => data.members.get(row.id) },
          Orders: { chart: details.chart },
          Cells: { chart: details.heatmap },
          Boxes: { chart: details.box },
        }, { selection: false, onChange, onError, resume })
      }
      if (!linked) {
        let group
        try { group = await connecting } catch (error) {
          connecting = null
          throw error
        }
        if (!active) return group.dispose()
        linked = group
        linked.setStyles(style)
        if (data !== next) return
      }
      await linked.refresh()
      if (!active || data !== next) return
      updating = false
      sync(links.snapshot())
      links.update({ hover: identity(region(bar.state().hovered?.id ?? line.state().hovered?.id)) })
      const evidence = await readRegionalEvidence(linked, view)
      return { removed: lost, evidence }
    },
    dispose() {
      active = false
      stop()
      linked?.dispose()
      line.dispose()
      bar.dispose()
    },
  }
}

function lead([a, b]) {
  if (!a) return "No regional totals."
  if (!b) return a.category + " totals " + money(a.value) + "."
  if (a.value === b.value) return "The regions are tied."
  return (a.value > b.value ? a : b).category + " leads by " + money(Math.abs(a.value - b.value)) + "."
}

function TotalsEvidence({ evidence }) {
  return (
    <details className="v4-totals-evidence" hidden={!evidence?.groups.length}>
      <summary>Check the totals{evidence && " · " + evidence.count + (evidence.count === 1 ? " order" : " orders")}</summary>
      {evidence?.groups.map(({ category, value, days }) => (
        <table key={category}>
          <caption>{category} · {money(value)}</caption>
          <thead><tr><th scope="col">Day</th><th scope="col">Orders</th><th scope="col">Total</th></tr></thead>
          <tbody>{days.map(({ day, inputs, value }) => (
            <tr key={day}><th scope="row"><span aria-hidden="true">Day </span>{day}</th>
              <td>{inputs.map(({ sourceId, value }, i) => (
                <React.Fragment key={sourceId}>{i > 0 && ", "}<span>{sourceId} {money(value)}</span></React.Fragment>
              ))}</td>
              <td>{money(value)}</td>
            </tr>
          ))}</tbody>
        </table>
      ))}
      {evidence?.omitted.map(id => <p key={id}>{id} has no amount and stays out of the totals.</p>)}
    </details>
  )
}

export function DateBrush({ view, show, disabled }) {
  const { fromDay, throughDay, dayCounts, region } = view
  const count = day => dayCounts[day - 1] + (dayCounts[day - 1] === 1 ? " order" : " orders")
  const dayLabel = day => "Day " + day + ", " + count(day)
  const start = useRef(null)
  function change(min, max) {
    if (min === fromDay && max === throughDay) return
    show({ dates: min === 1 && max === 5 ? null : { day: { min, max } } })
  }
  function dayAt(event) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    return Math.max(1, Math.min(5, Math.floor(5 * (event.clientX - left) / width) + 1))
  }
  function drag(event) {
    if (start.current === null || !event.isPrimary || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    // A vertical scroll can cancel a touch gesture after movement has begun.
    if (event.pointerType === "touch" && event.type !== "pointerup") return
    const day = dayAt(event)
    change(Math.min(start.current, day), Math.max(start.current, day))
  }
  return (
    <div className="v4-interval" role="group" aria-label="Order dates">
      <div className="v4-day-counts">Orders with amounts · {region || "Both regions"} · all days</div>
      <div className="v4-day-strip" role="img"
        aria-label={(region || "Both regions") + ", orders with amounts. " + dayCounts.map((_, i) => dayLabel(i + 1)).join(". ")}
        onPointerDown={event => {
          if (disabled || !event.isPrimary || event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          start.current = dayAt(event)
          drag(event)
        }}
        onPointerMove={drag} onPointerUp={drag} onPointerCancel={() => { start.current = null }}
        onLostPointerCapture={() => { start.current = null }}>
        {[1, 2, 3, 4, 5].map(day => (
          <span key={day} data-included={fromDay <= day && day <= throughDay}>Day {day}
            <strong>{dayCounts[day - 1]}</strong>
          </span>
        ))}
      </div>
      <label>From day {fromDay}
        <input type="range" min="1" max={throughDay} value={fromDay} aria-label="From day" disabled={disabled}
          aria-valuetext={dayLabel(fromDay)}
          onChange={event => change(Number(event.target.value), throughDay)} />
      </label>
      <label>Through day {throughDay}
        <input type="range" min={fromDay} max="5" value={throughDay} aria-label="Through day" disabled={disabled}
          aria-valuetext={dayLabel(throughDay)}
          onChange={event => change(fromDay, Number(event.target.value))} />
      </label>
      <button type="button" disabled={disabled} onClick={() => change(1, 5)}>Reset dates</button>
    </div>
  )
}

const alternate = {
  shared: { stroke: "#005bad", strokeWidth: 4 },
  "part-of": { stroke: "#852259", strokeWidth: 4, dash: [9, 4] },
  overlap: { stroke: "#343535", strokeWidth: 4, dash: [2, 4] },
}

export default function RegionalComparison({ view, links, state, details, owner, detailError, restored, bookmark, save, reopen, children }) {
  const bars = useRef(null)
  const trend = useRef(null)
  const legend = useRef(null)
  const status = useRef(null)
  const [presented, setPresented] = useState(null)
  const [highlight, setHighlight] = useState(null)
  const reopened = useRef(!!restored)
  const [custom, setCustom] = useState(restored?.custom ?? false)
  const [tables, setTables] = useState(restored?.tables ?? false)
  const [order, setOrder] = useState(restored?.order ?? null)
  const removed = presented?.removed
  const [error, setError] = useState("")
  const { trace, points, fromDay, throughDay, region } = view
  const { groups } = trace
  const pinned = state.pin?.id
  const preview = state.hover?.id
  const group = groups.find(group => group.category === pinned)
  const [includeOrders, setIncludeOrders] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState("")
  const pending = trace !== presented?.trace || !!detailError
  const evidence = !pending && !error ? presented.evidence : null
  function traceOrder(id) {
    links.select(null)
    setOrder(order === id ? null : id)
    owner.current?.previewOrder(null)
  }
  function bookmarkView() {
    try {
      // Save the ledger edition and filters separately from the record pin.
      // Keep this in the page only. No orders are sent to browser storage.
      const { pin, clauses, resolution } = state
      save({ selection: { pin, clauses, resolution }, highlights: owner.current.checkpoint(),
        order, custom, tables, corrected: view.corrected, revision: trace.revision })
      setSaveError("")
    } catch (reason) { setSaveError(reason.message) }
  }
  async function saveTotals() {
    if (pending || saving) return
    setSaving(true)
    setSaveError("")
    try {
      const reading = owner.current.reading()
      const render = await loadStaticRenderer()
      if (!reading?.isCurrent()) throw Error("The comparison changed. Save the current totals again.")
      const { request } = presented
      const rows = includeOrders ? request.rows : request.rows.map(({ id, category, value }) => ({ id, category, value }))
      const { svg } = render({ ...request, rows })
      const download = document.createElement("a")
      download.download = `regional-totals-days-${fromDay}-${throughDay}-r${trace.revision}.svg`
      download.href = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
      download.click()
    } catch (reason) {
      setSaveError(reason.message)
    } finally {
      setSaving(false)
    }
  }
  useLayoutEffect(() => () => {
    owner.current?.dispose()
    owner.current = null
  }, [links, details, owner])
  useLayoutEffect(() => {
    if (!details) return
    let active = true
    async function present() {
      const next = regionalReadings(view.barRows, view.points)
      setSaveError("")
      owner.current ??= mountComparison(bars.current, trend.current, legend.current, links, next, details,
        state => setHighlight(state.highlight), reason => setError(reason.message), restored?.highlights)
      const result = await owner.current.present(next, view)
      if (active) {
        setError("")
        setPresented({ trace: view.trace, request: next.bar, ...result })
      }
    }
    present().catch(reason => { if (active) setError(reason.message) })
    return () => { active = false }
  }, [view, links, details, restored, owner])
  // Move focus after React has committed the new wording to the live region.
  useLayoutEffect(() => {
    if (pending) return
    if ((removed || reopened.current) && document.activeElement === document.body) status.current.focus()
    reopened.current = false
  }, [pending, removed])
  useLayoutEffect(() => {
    owner.current?.traceOrder(pinned ? null : order)
    if (pinned) setOrder(null)
  }, [order, pinned, details, owner])
  useLayoutEffect(() => {
    owner.current?.setStyles(custom ? alternate : {})
  }, [custom, details, owner])

  return (
    <section className="v4-regional" aria-label="Regional comparison">
      <div ref={status} tabIndex={-1} role="status" aria-atomic="true" className="v4-lead">
        <strong>{evidence ? lead(evidence.groups) : error || detailError ? "Totals unavailable." : "Updating totals and trend…"}</strong>
        <span>Days {fromDay}–{throughDay} · {region || "Both regions"} · Revision {trace.revision}</span>
        {evidence && <span>{!pinned ? order ? "Tracing " + order : "No region pinned."
          : "Pinned " + pinned + (group ? " · " + money(group.value) : " is outside this filter.")}</span>}
        {!pending && removed && <span>The filter removed the focused reading ({removed}).</span>}
      </div>
      <TotalsEvidence evidence={evidence} />
      <div className="v4-quickstart-controls">
        <div className="v4-region-legend" ref={legend} />
        <button type="button" onClick={() => owner.current?.clearLocks()}>Clear locks</button>
        {pinned && <button type="button" onClick={() => links.select(null)}>Unpin {pinned}</button>}
        <label><input type="checkbox" disabled={saving} checked={includeOrders} onChange={event => setIncludeOrders(event.target.checked)} /> Include order IDs and amounts in SVG</label>
        <button type="button" disabled={pending || saving || !groups.length || !!error} onClick={saveTotals}>
          Save totals as SVG
        </button>
        <span className="v4-preview">{preview && "Previewing " + preview}</span>
      </div>
      <div className="v4-quickstart-controls">
        <button type="button" disabled={pending || !groups.length || !!error} onClick={bookmarkView}>Bookmark comparison</button>
        <button type="button" disabled={!bookmark || saving} onClick={() => reopen(trace.revision + 1)}>Reopen bookmark</button>
        <span role="status">{bookmark
          ? "Saved revision " + bookmark.revision + " · " + (bookmark.corrected ? "corrected" : "original") + " ledger. Kept until you leave this page."
          : "Keep this ledger, its filters, pin and legend locks for this visit."}</span>
      </div>
      {saveError && <p role="alert">Could not save. {saveError}</p>}
      <div className="v4-link-guide" data-custom={custom}>
        <div className="v4-link-key">
          <span>Shared</span><span>Part of</span><span>Overlap</span>
          <label><input type="checkbox" checked={custom} onChange={event => setCustom(event.target.checked)} /> Alternate styles</label>
          <label><input type="checkbox" checked={tables} onChange={event => setTables(event.target.checked)} /> Show totals and orders tables</label>
        </div>
        <div className="v4-link-reading" role="status" aria-atomic="true">
          {highlight ? <>
            <strong>{highlight.locks.length
              ? "Locked " + highlight.locks.map(lock => lock.id).join(" + ") +
                (highlight.kind === "preview" && !highlight.locks.some(lock => highlight.source.legend && lock.id === highlight.source.id)
                  ? " · previewing " + (highlight.source.legend ? highlight.source.id : highlight.source.view) : "") +
                " · " + highlight.members.length + (highlight.members.length === 1 ? " order" : " orders")
              : highlight.source.view === "Regions"
              ? highlight.source.id + " · " + highlight.members.length + (highlight.members.length === 1 ? " order" : " orders")
              : highlight.source.view + " · " + highlight.members.join(", ")}</strong>
            <div>{["shared", "part-of", "overlap"].map((relation, i) => {
              const count = highlight.matches.filter(mark => (highlight.source.legend || mark.view !== highlight.source.view) && mark.relation === relation).length
              return <span key={relation}>{i > 0 && " · "}{count} {["shared", "part of", "overlap"][i]}</span>
            })}</div>
          </> : order ? order + " is outside this filter." : "Hover or focus a mark to follow its orders across charts."}
        </div>
        <div className="v4-link-explanation">
          Hover a legend entry to preview its orders. Click or press Enter to lock one or both regions.
          Choose an entry again to unlock it. Escape clears the legend.
          Shared marks represent exactly the same orders. Part of means one group fits inside the other.
          Overlapping groups share some orders and each has others.
        </div>
        {(!!groups.length || order) && <div className="v4-order-links" role="group" aria-label="Trace an order">
          {order && !points.some(row => row.id === order && row.amount !== null) &&
            <button type="button" onClick={() => setOrder(null)}>Clear {order} trace</button>}
          {points.filter(row => row.amount !== null).map(({ id, amount }) => {
            const match = highlight?.matches.find(mark => mark.view === "Orders" && mark.id === id)
            return <button key={id} type="button" aria-pressed={id === order} disabled={pending}
              data-relation={match?.relation} aria-description={match && (match.relation === "shared" ? "Shared order" : "Part of the highlighted group")}
              onPointerEnter={() => owner.current?.previewOrder(id)} onPointerLeave={() => owner.current?.previewOrder(null)}
              onFocus={() => owner.current?.previewOrder(id)} onBlur={() => owner.current?.previewOrder(null)}
              onKeyDown={event => { if (event.key === "Escape") owner.current?.previewOrder(null) }}
              onClick={() => traceOrder(id)}>
              {id} {money(amount)}
            </button>
          })}
        </div>}
      </div>
      {error && <p role="alert">Regional charts unavailable. {error}</p>}
      <div className="v4-linked-plots" hidden={!groups.length || !!error} aria-busy={pending} data-tables={tables}>
        <section aria-label="Ranked regions" className="v4-quickstart-plot" ref={bars} />
        <section aria-label="Daily trend" className="v4-quickstart-plot" ref={trend} />
        {children}
      </div>
      {!pending && !error && view.change && <ChangeReading view={view} traceOrder={traceOrder} order={order} />}
    </section>
  )
}
