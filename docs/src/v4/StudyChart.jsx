import React, { useEffect, useRef, useState } from "react"
import { mountArea, mountPlot, mountSankey, mountStackedBar } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import { linkCharts } from "../../../experiments/semiotic-4/packages/layout-feed/linked.mjs"
import { settledView } from "../../../experiments/semiotic-4/packages/layout-feed/settled-view.mjs"
import { crucibleView } from "../../../experiments/semiotic-4/packages/layout-feed/physics-replay.mjs"

function panels(task) {
  const { flow, values, end, cues, title, source, arm } = task
  const common = { animation: false, plot: { width: 416, height: 208 } }
  if (flow) {
    const origins = [...new Set(flow.map(r => r.source))]
    const destinations = [...new Set(flow.map(r => r.target))]
    const nodes = [...origins, ...destinations].map(id => ({ id, layer: Number(destinations.includes(id)) }))
    const sankey = [mountSankey, { ...common, title: "Crates by route", nodes, edges: flow,
      nodeLabels: true, edgeColorBy: "gradient" }]
    if (!arm || arm === "direct") return [sankey]
    const barTraces = []
    const rows = destinations.map(category => ({ id: category, values: origins.map(series => {
      const { id: sourceId, value } = flow.find(r => r.source === series && r.target === category)
      barTraces.push({ category, series, inputs: [{ sourceId, value }], unit: "crates", aggregate: "sum", revision: 1 })
      return value
    }) }))
    return [[mountStackedBar, { ...common, title: "Crates by destination", data: { series: origins, rows, barTraces } }], sankey]
  }
  if (values) {
    const rows = values.map((value, i) => ({ id: "Day " + (i + 1), x: i + 1, values: [value] }))
    const styleRules = !cues ? [] : [
      { when: { axis: "x", eq: end + 1 }, style: { dataState: "pending" } },
      { when: { axis: "x", gt: end + 1 }, style: { dataState: "projected" } }
    ]
    return [[mountArea, { ...common, title, data: { series: ["Count"], rows }, styleRules,
      axes: { x: { label: "Day", ticks: rows.map(r => r.x) } } }]]
  }
  if (!source) return []
  const view = source.chart === "CrucibleChart" ? crucibleView(source) : settledView(source)
  return [[mountPlot, { ...common, ...view.request }, view]]
}

export default function StudyChart({ task, onReady, paused, played }) {
  const root = useRef(null)
  const [error, fail] = useState("")
  const [movie, play] = useState(null)
  useEffect(() => {
    let active = true
    const handles = []
    const host = document.createElement("div")
    host.className = "study-panels"
    root.current.append(host)
    async function open() {
      const specs = panels(task)
      for (const [mount, request] of specs) {
        const slot = document.createElement("div")
        host.append(slot)
        const chart = await mount(slot, request)
        if (!active) return chart.dispose()
        handles.push(chart)
        await chart.ready
        if (!active) return
        if (!(await chart.semanticScene()).table.rows.length) throw Error("Missing study marks")
        if (!active) return
      }
      if (task.arm === "linked") {
        const links = await linkCharts("crates", { totals: { chart: handles[0] }, routes: { chart: handles[1] } })
        if (!active) return links.dispose()
        handles.push(links)
      }
      if (task.playback) {
        const view = specs[0][2]
        handles[0].reset(view.frame(0))
        play({ chart: handles[0], view, elapsed: 0 })
      }
      onReady(performance.now())
    }
    open().catch(reason => { if (active) fail(reason.message) })
    return () => {
      active = false
      handles.reverse().forEach(handle => handle.dispose())
      host.remove()
    }
  }, [task, onReady])

  useEffect(() => {
    if (!movie || paused) return
    const { view, chart } = movie
    const length = view.stages?.length ?? view.request.data.length
    let previous = performance.now(), frame
    function tick(now) {
      movie.elapsed += Math.max(0, now - previous)
      previous = now
      try {
        // Six seconds of arrivals followed by two seconds at rest.
        chart.reset(view.frame(Math.min(1, movie.elapsed % 8000 / 6000) * length))
        played.current = Math.round(movie.elapsed)
        frame = requestAnimationFrame(tick)
      } catch (reason) {
        fail(reason.message)
      }
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [movie, paused, played])
  return <>
    {error && <p role="alert" style={{ visibility: "visible" }}>{error}</p>}
    <div ref={root} />
    {task.paper && <table><caption>Crates by route</caption>
      <thead><tr><th>From</th><th>To</th><th>Crates</th></tr></thead>
      <tbody>{task.paper.map(r => <tr key={r.id}><td>{r.source}</td><td>{r.target}</td><td>{r.value}</td></tr>)}</tbody>
    </table>}
    {task.values && <>
      <p>Days 1–{task.end} are final. Day {task.end + 1} is pending. Later days are projections.</p>
      {task.cues && <p className="study-note"><strong>Day 4</strong> · Orders nearly doubled from the previous day. Patterns mark unfinished counts and projections.</p>}
    </>}
  </>
}
