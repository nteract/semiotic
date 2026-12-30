import React, { useLayoutEffect, useRef, useState } from "react"
import { Link } from "./routing.jsx"
import { createLinkedDashboard, mountChart } from "../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import "./small-multiples.css"

const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const depots = [
  ["East", [42, 53, 64, 51, 45, 68, 62]],
  ["North", [61, 77, 72, 81, 69, 18, 12]],
  ["South", [58, 61, 65, 64, 60, 96, 88]],
  ["West", [31, 47, 54, 40, 59, 62, 58]],
]
const rules = [
  { when: { field: "category", eq: "Sat" }, style: { dataState: "pending" } },
  { when: { field: "category", eq: "Sun" }, style: { dataState: "projected" } },
]
function panel(id, values, dates, fullWidth = false) {
  const rows = dates.map((day, i) => ({ id: day, category: day, value: values[i] }))
  const total = rows.reduce((sum, row) => sum + row.value, 0)
  return { id, label: id + " · " + total.toLocaleString("en-US") + " orders", total, rows, fullWidth }
}

function draw(slot, item) {
  const chart = mountChart(slot, {
    version: 4, chart: "bar", rows: item.rows, fitWidth: true,
    plot: { width: item.fullWidth ? 1100 : 460, height: 120 },
    title: { text: item.id + " orders by day", draw: false }, legend: false,
    axes: { x: { label: "Day" }, y: { label: "Orders", extent: [0, item.fullWidth ? 400 : 100] } },
    theme: { version: 1, colors: { primary: item.fullWidth ? "#805229" : "#126a72" } },
    styleRules: rules,
  }, {
    renderer: "svg", animation: false,
    tooltip: ({ id }) => {
      const day = item.rows.find(row => row.id === id)
      const state = id === "Sat" ? " pending" : id === "Sun" ? " projected" : ""
      return item.id + " · " + id + " · " + day.value + state + " orders"
    },
  })
  // Each record in this comparison is a day shared by all depots.
  return { chart, members: "id" }
}

const initial = { counted: false, ranked: false, beside: false, below: false }
export default function SmallMultiples({ overview }) {
  const root = useRef(null)
  const status = useRef(null)
  const change = useRef(null)
  const [pinnedDay, setPinnedDay] = useState(null)
  const [filters, setFilters] = useState(initial)
  const [busy, setBusy] = useState(true)
  const [report, setReport] = useState("Loading the depots…")
  const [tables, setTables] = useState(false)
  const [detail, setDetail] = useState("")

  useLayoutEffect(() => {
    const dashboard = createLinkedDashboard(root.current, {
      maxMountedCharts: (depots.length + Number(overview)) * 2,
      focusFallback: status.current,
    })
    let group
    let active = true
    let pending = false
    let current = initial
    async function show(next) {
      if (pending) return
      pending = true
      setBusy(true)
      try {
        const dates = next.counted ? days.slice(0, 5) : days
        const items = depots.map(([id, values]) => panel(id, values, dates))
        if (next.ranked) items.sort((a, b) => b.total - a.total)
        const leader = items.reduce((a, b) => a.total > b.total ? a : b)
        const totals = dates.map((_, i) => items.reduce((sum, p) => sum + p.rows[i].value, 0))
        const panels = overview ? [panel("All depots", totals, dates, true), ...items] : items
        const saved = group?.links.checkpoint()
        const pinned = saved?.pin?.source.id
        const removed = pinned && !dates.includes(pinned)
        const focused = document.activeElement
        const view = focused.closest("[data-panel]")?.dataset.panel
        const surface = group?.views[view]?.chart.highlightSurface()
        const day = surface?.markId(focused) ?? surface?.tableFocus?.read(focused)
        group = await dashboard.replaceGrid("depot-days", panels, draw, {
          minWidth: 330, gap: 12,
          context: next.beside ? { panel: "All depots", width: 310, side: "end",
            narrow: next.below ? "below" : "above" } : undefined,
          resume: removed ? undefined : saved,
          onChange({ highlight }) {
            const index = dates.indexOf(highlight?.source.id)
            setDetail(index < 0 ? "" : dates[index] + " · " +
              items.map(p => p.id + " " + p.rows[index].value).join(" · "))
          },
        })
        if (!active) return
        // A linked checkpoint restores the cross-highlight. Restore the
        // local selection too, so pressing Enter again can unpin it.
        if (pinned && !removed) group.views[saved.pin.source.view].chart.select(pinned)
        setPinnedDay(removed ? null : pinned ?? null)
        for (const { chart } of Object.values(group.views)) {
          let last = chart.state().selected?.id
          chart.subscribe(({ selected }) => {
            if (!active || last === selected?.id) return
            last = selected?.id
            if (last) {
              for (const view of Object.values(group.views)) {
                if (view.chart !== chart) view.chart.select(null)
              }
            }
            setPinnedDay(last ?? null)
          })
        }
        current = next
        setFilters(next)
        const message = [dates[0] + "–" + dates.at(-1) + ".",
          leader.id + " leads with " + leader.total + " orders."]
        if (removed) message.push(pinned + " left the comparison. Pin cleared.")
        if (day && !dates.includes(day) && status.current === document.activeElement)
          message.push("Focus moved here because " + day + " is hidden.")
        setReport(message.join(" "))
      } catch (error) {
        if (active) setReport("Could not load this comparison. " + error.message)
      } finally {
        pending = false
        if (active) setBusy(false)
      }
    }
    change.current = key => {
      if (pending) return
      if (key === "clear") {
        if (!group) return
        for (const view of Object.values(group.views)) view.chart.select(null)
      } else show({ ...current, [key]: !current[key] })
    }
    show(initial)
    return () => {
      active = false
      change.current = null
      dashboard.dispose()
    }
  }, [overview])

  function shortcut(event) {
    if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.repeat) return
    if (event.code !== "KeyR" && event.code !== "KeyC") return
    event.preventDefault()
    change.current(event.code === "KeyR" ? "ranked" : "counted")
  }
  return (
    <section className="v4-depots" aria-labelledby="depot-title" onKeyDown={shortcut}>
      <h2 id="depot-title">Which depot leads this week?</h2>
      <p>Saturday’s count is pending. Sunday is projected. Compare the full week with the five counted days.
        Each depot uses the same 0–100 scale.{overview && " All depots sums the four depots on a 0–400 scale."}</p>
      <div className="depot-controls">
        {overview && <button aria-pressed={filters.beside} aria-disabled={busy}
          onClick={() => change.current("beside")}>Overview beside grid</button>}
        {filters.beside && <button aria-pressed={filters.below} aria-disabled={busy}
          onClick={() => change.current("below")}>Overview below on phones</button>}
        <button aria-pressed={filters.counted} aria-disabled={busy} aria-keyshortcuts="Alt+C"
          onClick={() => change.current("counted")}>Counted days only</button>
        <button aria-pressed={filters.ranked} aria-disabled={busy} aria-keyshortcuts="Alt+R"
          onClick={() => change.current("ranked")}>Rank by total</button>
        <button aria-disabled={busy || !pinnedDay} onClick={() => change.current("clear")}>Clear pin</button>
        <label><input type="checkbox" checked={tables} onChange={event => setTables(event.target.checked)} /> Show data tables</label>
      </div>
      <p ref={status} role="status" tabIndex={-1}>{report}</p>
      <p className="depot-detail">
        {pinnedDay && <strong>Pinned {pinnedDay}. </strong>}
        {detail || "Hover or focus a bar to compare that day. Click or press Enter to pin it."}
      </p>
      <div className="depot-grid" data-tables={tables} ref={root} aria-busy={busy} />
      <p>With focus on a bar, press <kbd>Alt + R</kbd> to reorder or <kbd>Alt + C</kbd> to change the dates.{" "}
        <Link to={overview ? "/features/small-multiples" : "/features/composition"}>
          {overview ? "Compare depots alone" : "Add a full-width overview"}
        </Link>
      </p>
    </section>
  )
}
